import { toHex, type Bytes } from '../protocol/bytes';
import { localControl } from '../protocol/channel';
import { IDENTITY_REQUEST, parseIdentity, type IdentityMatch } from '../protocol/identity';
import {
  INIT_AREAS, INIT_COMPLETE, PARAMS, areaBit, buildParamWrite, decodeParam, paramDef,
  type ParamName, type ParamValue,
} from '../protocol/params';
import { buildRq1, parseRoland } from '../protocol/sysex';
import { TransportError, type Transport, type TransportErrorCode } from '../transport/types';
import { Listeners } from '../util/listeners';
import { abortable, delay } from '../util/time';
import { LiveState } from './liveState';
import { SendQueue } from './sendQueue';

export type SessionStatus =
  | 'disconnected'
  | 'connecting'
  | 'identifying'
  | 'initializing'
  | 'ready'
  | 'degraded'
  | 'reconnecting';

export type SessionErrorCode = TransportErrorCode | 'no-answer' | 'not-roland' | 'init-incomplete' | 'link-lost';

export interface SessionSnapshot {
  status: SessionStatus;
  /** Why the last connection attempt failed. Plain language, safe to show. */
  error: { code: SessionErrorCode; message: string } | null;
  identity: Bytes | null;
  /** The device is a Roland but not the expected FP-30: waiting for acceptIdentity() or disconnect(). */
  needsIdentityConfirmation: boolean;
  /** Counts up while reconnecting, 0 otherwise. */
  reconnectAttempt: number;
}

export interface TrafficEvent {
  direction: 'in' | 'out';
  bytes: Bytes;
  time: number;
}

export interface SessionOptions {
  sendGapMs: number;
  /** While true, a reconnect does not hand the keys back to the piano first. */
  isExpandedActive: () => boolean;
}

const IDENTITY_TRIES = 10;
const INIT_ROUNDS = 10;
const RETRY_MS = 1000;
const IDLE_MS = 5000;
const PROBE_TIMEOUT_MS = 1000;
const FINAL_PROBE_TIMEOUT_MS = 2000;
const MISSES_UNTIL_DEGRADED = 2;
const RECONNECT_DELAYS_MS = [250, 1000, 2000, 3000];
const FLUSH_TIMEOUT_MS = 300;
/** Push notifications carry at most 3 bytes; anything longer answers an area read. */
const MIN_AREA_REPLY = 4;

class SessionFailure extends Error {
  constructor(readonly code: SessionErrorCode, message: string) {
    super(message);
  }
}

interface Waiter {
  test: (msg: Bytes) => boolean;
  resolve: (msg: Bytes) => void;
}

/**
 * Owns the connection to one piano: handshake, live state, watchdog and
 * automatic reconnect. Public methods never throw.
 */
export class PianoSession {
  readonly state = new LiveState();
  readonly queue: SendQueue;

  private readonly changes = new Listeners<SessionSnapshot>();
  private readonly messages = new Listeners<Bytes>();
  private readonly traffic = new Listeners<TrafficEvent>();
  private readonly reports = new Listeners<{ address: number; data: Bytes }>();
  readonly onChange = this.changes.add;
  /** Every message from the piano, after the live state has been updated. */
  readonly onMessage = this.messages.add;
  /** A setting the piano announced by itself, such as a tone chosen with its own buttons. Never an answer to a read. */
  readonly onReport = this.reports.add;
  readonly onTraffic = this.traffic.add;

  private snap: SessionSnapshot = {
    status: 'disconnected', error: null, identity: null, needsIdentityConfirmation: false, reconnectAttempt: 0,
  };
  private readonly options: SessionOptions;
  private readonly waiters = new Set<Waiter>();
  /** Lives from connect() to disconnect(), across reconnects. */
  private lifetime: AbortController | null = null;
  /** Lives for one link: aborted when that link drops. */
  private link: AbortController | null = null;
  private areasSeen = 0;
  private lastHeard = 0;
  private acceptedIdentities = new Set<string>();
  private confirmIdentity: (() => void) | null = null;

  constructor(readonly transport: Transport, options: Partial<SessionOptions> = {}) {
    this.options = { sendGapMs: 30, isExpandedActive: () => false, ...options };
    this.queue = new SendQueue((bytes) => transport.send(bytes), {
      gapMs: this.options.sendGapMs,
      onSent: (bytes) => this.traffic.emit({ direction: 'out', bytes, time: performance.now() }),
      // A lost link shows in the status; only other failures are worth a warning.
      onError: (error) => { if (!(error instanceof TransportError)) console.warn('Send failed', error); },
    });
    transport.onMessage((bytes) => this.receive(bytes));
    transport.onStateChange((state) => {
      if (state === 'disconnected') this.link?.abort(new SessionFailure('link-lost', 'The connection was lost.'));
    });
  }

  get snapshot(): SessionSnapshot {
    return this.snap;
  }

  /** Call from a tap handler so the browser may show its chooser. Resolves true when Ready. */
  async connect({ interactive = true } = {}): Promise<boolean> {
    if (this.lifetime) return this.snap.status === 'ready';
    const lifetime = (this.lifetime = new AbortController());
    this.update({ status: 'connecting', error: null });
    try {
      await this.establish(lifetime.signal, interactive);
    } catch (error) {
      if (this.lifetime !== lifetime) return false; // disconnect() already cleaned up
      await this.dropLink();
      if (this.lifetime !== lifetime) return false;
      this.lifetime = null;
      this.update({ status: 'disconnected', error: describe(error), needsIdentityConfirmation: false });
      return false;
    }
    void this.supervise(lifetime.signal);
    return true;
  }

  /** Hands the keys back to the piano, then closes the link. */
  async disconnect(): Promise<void> {
    const { lifetime } = this;
    if (!lifetime) return;
    this.lifetime = null;
    if (this.transport.state === 'connected') {
      await Promise.race([this.queue.send(localControl(true)), delay(FLUSH_TIMEOUT_MS)]);
    }
    lifetime.abort(new SessionFailure('cancelled', 'Disconnected.'));
    // connect() may have been called again while we were flushing.
    if (this.lifetime) return;
    await this.dropLink();
    if (this.lifetime) return;
    this.state.clear();
    this.update({
      status: 'disconnected', error: null, identity: null, needsIdentityConfirmation: false, reconnectAttempt: 0,
    });
  }

  /** The user chose to continue with a Roland that is not exactly the expected FP-30. */
  acceptIdentity(): void {
    this.confirmIdentity?.();
  }

  /** Send a question and wait for the first message that answers it. Resolves null on timeout. */
  ask(question: Bytes, isAnswer: (msg: Bytes) => boolean, timeoutMs = PROBE_TIMEOUT_MS): Promise<Bytes | null> {
    const answer = this.waitFor(isAnswer, timeoutMs);
    void this.queue.send(question);
    return answer;
  }

  /** Ask the piano for data. Resolves null if it does not answer in time. */
  async read(address: number, size: number, timeoutMs = PROBE_TIMEOUT_MS): Promise<Bytes | null> {
    // Area reads may come back shorter than asked for; single settings never do. The
    // first setting of an area shares its address, so the length tells them apart.
    const fits = (length: number) => (size < MIN_AREA_REPLY ? length === size : length >= MIN_AREA_REPLY);
    const msg = await this.ask(buildRq1(address, size), (bytes) => {
      const m = parseRoland(bytes);
      return m?.type === 'dt1' && m.address === address && fits(m.data.length);
    }, timeoutMs);
    const parsed = msg && parseRoland(msg);
    return parsed?.type === 'dt1' ? parsed.data : null;
  }

  async readParam<N extends ParamName>(name: N): Promise<ParamValue<N> | null> {
    const { address, length } = paramDef(name);
    const data = await this.read(address, length);
    return data && decodeParam(name, data);
  }

  /**
   * Write a setting, then read it back. Resolves to the value the piano reports,
   * which may differ from the one asked for, or null if it did not answer.
   */
  async writeParam<N extends ParamName>(
    name: N,
    value: ParamValue<N>,
    options: { lab?: boolean } = {},
  ): Promise<ParamValue<N> | null> {
    try {
      if (!(await this.queue.send(buildParamWrite(name, value, options)))) return null;
      return paramDef(name).access === 'w' ? null : await this.readParam(name);
    } catch (error) {
      console.error(`Could not write ${name}`, error);
      return null;
    }
  }

  /** The piano only offers a toggle, so look before switching. */
  async setMetronome(on: boolean): Promise<boolean | null> {
    const now = await this.readParam('metronomeOn');
    if (now === null || (now === 1) === on) return now === null ? null : on;
    await this.queue.send(buildParamWrite('metronomeToggle', 0));
    const after = await this.readParam('metronomeOn');
    return after === null ? null : after === 1;
  }

  // --- connection -----------------------------------------------------------

  private async establish(lifetime: AbortSignal, interactive: boolean): Promise<void> {
    // Until connect() settles, its own error says more than "the link dropped".
    await abortable(this.transport.connect({ interactive }), lifetime);
    const link = (this.link = new AbortController());
    const signal = AbortSignal.any([lifetime, link.signal]);
    if (this.transport.state !== 'connected') throw new SessionFailure('link-lost', 'The connection was lost.');

    // A crash or a lost link may have left the piano silent. Fix that before anything else.
    if (!this.options.isExpandedActive()) void this.queue.send(localControl(true));

    this.update({ status: 'identifying' });
    await this.identify(signal);
    this.update({ status: 'initializing' });
    await this.initialize(signal);
    this.update({ status: 'ready', error: null, reconnectAttempt: 0 });
  }

  private async identify(signal: AbortSignal): Promise<void> {
    let reply: Bytes | null = null;
    for (let i = 0; i < IDENTITY_TRIES && !reply; i++) {
      const answer = this.waitFor((msg) => parseIdentity(msg) !== null, RETRY_MS, signal);
      void this.queue.send(IDENTITY_REQUEST);
      reply = await answer;
    }
    if (!reply) {
      throw new SessionFailure('no-answer', "The piano isn't answering. Close Roland's app completely and try again.");
    }
    const match = parseIdentity(reply) as IdentityMatch;
    this.update({ identity: reply });
    if (match === 'other') throw new SessionFailure('not-roland', 'This device is not a Roland piano.');

    const key = toHex(reply);
    if (match === 'roland' && !this.acceptedIdentities.has(key)) {
      const confirmed = new Promise<void>((resolve) => (this.confirmIdentity = resolve));
      this.update({ needsIdentityConfirmation: true });
      try {
        await abortable(confirmed, signal);
      } finally {
        this.confirmIdentity = null;
        this.update({ needsIdentityConfirmation: false });
      }
      this.acceptedIdentities.add(key);
    }
  }

  private async initialize(signal: AbortSignal): Promise<void> {
    this.areasSeen = 0;
    for (let round = 0; round < INIT_ROUNDS; round++) {
      // Repeated each round: either message may be the one that got lost.
      void this.queue.send(buildParamWrite('remoteControl', 1));
      void this.queue.send(buildParamWrite('pushNotifications', 1));
      const complete = this.waitFor(() => this.areasSeen === INIT_COMPLETE, RETRY_MS, signal);
      for (const area of INIT_AREAS) {
        if (!(this.areasSeen & areaBit(area.address))) void this.queue.send(buildRq1(area.address, area.size));
      }
      if (await complete) return;
    }
    throw new SessionFailure('init-incomplete', 'The piano stopped answering while connecting. Try again.');
  }

  /** Runs from the first Ready until disconnect(): watch the link, rebuild it when it fails. */
  private async supervise(lifetime: AbortSignal): Promise<void> {
    while (!lifetime.aborted) {
      try {
        await this.watch(AbortSignal.any([lifetime, this.link!.signal]));
      } catch {
        // Link lost, not answering, or disconnect().
      }
      for (let attempt = 1; !lifetime.aborted; attempt++) {
        await this.dropLink();
        if (lifetime.aborted) return;
        this.update({ status: 'reconnecting', reconnectAttempt: attempt });
        try {
          await delay(RECONNECT_DELAYS_MS[Math.min(attempt, RECONNECT_DELAYS_MS.length) - 1], lifetime);
          await this.establish(lifetime, false);
          break;
        } catch (error) {
          if (!lifetime.aborted) this.update({ error: describe(error) });
        }
      }
    }
  }

  /** Returns when the piano has stopped answering; rejects when the link drops. */
  private async watch(signal: AbortSignal): Promise<void> {
    let misses = 0;
    while (misses < MISSES_UNTIL_DEGRADED) {
      const idleFor = performance.now() - this.lastHeard;
      if (misses === 0 && idleFor < IDLE_MS) {
        await delay(IDLE_MS - idleFor, signal);
        continue;
      }
      if (await this.probe(PROBE_TIMEOUT_MS, signal)) misses = 0;
      else misses++;
      if (misses === MISSES_UNTIL_DEGRADED) {
        this.update({ status: 'degraded' });
        if (await this.probe(FINAL_PROBE_TIMEOUT_MS, signal)) {
          misses = 0;
          this.update({ status: 'ready' });
        }
      }
    }
  }

  /**
   * The cheapest question there is: one byte. Transpose, because the piano does not
   * announce it when its own buttons set it back to 0.
   */
  private async probe(timeoutMs: number, signal: AbortSignal): Promise<boolean> {
    const { address, length } = PARAMS.transpose;
    return (await abortable(this.read(address, length, timeoutMs), signal)) !== null;
  }

  private async dropLink(): Promise<void> {
    this.link = null;
    this.queue.clear();
    try {
      await this.transport.disconnect();
    } catch (error) {
      console.warn('Closing the link failed', error);
    }
  }

  // --- incoming -------------------------------------------------------------

  private receive(bytes: Bytes): void {
    // Active sensing and clock prove nothing about whether the piano still answers.
    if (bytes[0] < 0xf8) this.lastHeard = performance.now();
    this.traffic.emit({ direction: 'in', bytes, time: performance.now() });
    const msg = bytes[0] === 0xf0 ? parseRoland(bytes) : null;
    if (msg?.type === 'dt1') {
      if ((msg.address & 0x7f) === 0 && msg.data.length >= MIN_AREA_REPLY) this.areasSeen |= areaBit(msg.address);
      this.state.apply(msg.address, msg.data);
    }
    let answered = false;
    for (const waiter of [...this.waiters]) {
      if (!waiter.test(bytes)) continue;
      answered = true;
      waiter.resolve(bytes);
    }
    if (msg?.type === 'dt1' && !answered) this.reports.emit({ address: msg.address, data: msg.data });
    this.messages.emit(bytes);
  }

  private waitFor(test: Waiter['test'], timeoutMs: number, signal?: AbortSignal): Promise<Bytes | null> {
    return new Promise((resolve, reject) => {
      if (signal?.aborted) return reject(signal.reason);
      const settle = (act: () => void) => {
        this.waiters.delete(waiter);
        clearTimeout(timer);
        signal?.removeEventListener('abort', onAbort);
        act();
      };
      const onAbort = () => settle(() => reject(signal!.reason));
      const waiter: Waiter = { test, resolve: (msg) => settle(() => resolve(msg)) };
      const timer = setTimeout(() => settle(() => resolve(null)), timeoutMs);
      this.waiters.add(waiter);
      signal?.addEventListener('abort', onAbort, { once: true });
    });
  }

  private update(patch: Partial<SessionSnapshot>): void {
    this.snap = { ...this.snap, ...patch };
    this.changes.emit(this.snap);
  }
}

function describe(error: unknown): { code: SessionErrorCode; message: string } {
  if (error instanceof SessionFailure || error instanceof TransportError) {
    return { code: error.code, message: error.message };
  }
  console.error('Unexpected connection error', error);
  return { code: 'link-failed', message: 'Something went wrong while connecting. Try again.' };
}
