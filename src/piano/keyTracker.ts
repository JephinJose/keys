import type { Bytes } from '../protocol/bytes';
import { CC } from '../protocol/channel';
import { Listeners } from '../util/listeners';
import type { PianoSession } from './session';

/** Below this a resting pedal may jitter. */
const PEDAL_DOWN = 16;

/** What the player's hands and feet are doing right now. */
export class KeyTracker {
  private readonly lifted = new Listeners<void>();
  private readonly changes = new Listeners<void>();
  /** A key went down or came up. Listeners must be quick: this runs while notes are passed on. */
  readonly onChange = this.changes.add;
  readonly held = new Set<number>();
  /** Last value of each pedal controller. */
  readonly pedals = new Map<number, number>();

  constructor(session: PianoSession) {
    session.onMessage((msg) => this.track(msg));
    session.onChange((s) => {
      // Key releases were missed while the link was down.
      if (s.status === 'reconnecting' || s.status === 'disconnected') this.reset();
    });
  }

  pedalDown(cc: number): boolean {
    return (this.pedals.get(cc) ?? 0) >= PEDAL_DOWN;
  }

  get handsUp(): boolean {
    return this.held.size === 0 && (this.pedals.get(CC.sustain) ?? 0) < PEDAL_DOWN && (this.pedals.get(CC.sostenuto) ?? 0) < PEDAL_DOWN;
  }

  /** Resolves when nothing is held any more, at the latest after `maxMs`. */
  waitHandsUp(maxMs: number, signal: AbortSignal): Promise<void> {
    if (this.handsUp || signal.aborted) return Promise.resolve();
    return new Promise((resolve) => {
      const done = () => {
        clearTimeout(timer);
        stop();
        signal.removeEventListener('abort', done);
        resolve();
      };
      const timer = setTimeout(done, maxMs);
      const stop = this.lifted.add(done);
      signal.addEventListener('abort', done);
    });
  }

  private reset(): void {
    this.held.clear();
    this.pedals.clear();
    this.lifted.emit();
    this.changes.emit();
  }

  /** Also fed what the app plays to the piano, so the keyboard on screen shows it. */
  track(msg: Bytes): void {
    const kind = msg[0] & 0xf0;
    if (kind === 0x90 && msg[2] > 0) this.held.add(msg[1]);
    else if (kind === 0x80 || kind === 0x90) this.held.delete(msg[1]);
    else if (kind === 0xb0 && msg[1] === 123) {
      this.held.clear();
      this.changes.emit();
    } else if (kind === 0xb0) {
      const was = this.pedalDown(msg[1]);
      this.pedals.set(msg[1], msg[2]);
      if (was !== this.pedalDown(msg[1])) this.changes.emit();
    } else return;
    if (this.handsUp) this.lifted.emit();
    if (kind !== 0xb0) this.changes.emit();
  }
}
