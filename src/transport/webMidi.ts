import type { Bytes } from '../protocol/bytes';
import { MidiStreamParser } from '../protocol/midiStream';
import { Listeners } from '../util/listeners';
import { localStore, type KeyValueStore } from '../util/storage';
import { BaseTransport } from './base';
import { TransportError } from './types';

const PORT_KEY = 'keys.midiPort';

/** Best first. "Roland" and "digital piano" cover drivers that don't report the model. */
const NAME_PATTERNS = [/fp-?\s?30/i, /roland/i, /digital piano/i];

interface PortPair {
  name: string;
  input: MIDIInput;
  output: MIDIOutput;
}

type RequestAccess = (options: MIDIOptions) => Promise<MIDIAccess>;

const browserRequest = (): RequestAccess | null =>
  typeof navigator !== 'undefined' && typeof navigator.requestMIDIAccess === 'function'
    ? (options) => navigator.requestMIDIAccess(options)
    : null;

/** MIDIWeb Browser on iOS, and Chrome. */
export class WebMidiTransport extends BaseTransport {
  readonly kind = 'web-midi';
  private access: MIDIAccess | null = null;
  private pair: PortPair | null = null;
  private readonly portChanges = new Listeners<string[]>();
  /** Fires with the current port names whenever a device appears or goes away. */
  readonly onPortsChange = this.portChanges.add;
  private readonly parser = new MidiStreamParser(this.receive);

  constructor(
    private readonly request: RequestAccess | null = browserRequest(),
    private readonly store: KeyValueStore = localStore,
  ) {
    super();
  }

  static get supported(): boolean {
    return browserRequest() !== null;
  }

  get name(): string | null {
    return this.pair?.name ?? null;
  }

  /** Names of every port that can both send and receive, for a manual picker. */
  portNames(): string[] {
    return this.pairs().map((p) => p.name);
  }

  get sysexEnabled(): boolean | null {
    return this.access?.sysexEnabled ?? null;
  }

  /** True when connect() would find the piano without asking. */
  get pianoVisible(): boolean {
    return this.pick() !== null;
  }

  /** Use this port from the next connect on. */
  choosePort(name: string): void {
    this.store.set(PORT_KEY, name);
  }

  async connect(): Promise<void> {
    if (this.state === 'connected') return;
    this.setState('connecting');
    try {
      await this.openAccess();
      const pair = this.pick();
      if (!pair) throw new TransportError('not-found', 'The piano is not in the list of MIDI devices.');
      // A disconnect() while we waited wins.
      if (this.state !== 'connecting') throw new TransportError('cancelled', 'Connection cancelled.');
      this.pair = pair;
      this.parser.reset();
      pair.input.onmidimessage = (event) => {
        if (event.data) this.parser.push(event.data);
      };
      this.store.set(PORT_KEY, pair.name);
      this.setState('connected');
    } catch (error) {
      this.setState('disconnected');
      throw error instanceof TransportError
        ? error
        : new TransportError('link-failed', 'Could not open the MIDI connection.', { cause: error });
    }
  }

  async disconnect(): Promise<void> {
    this.release();
  }

  send(bytes: Bytes): void {
    if (!this.pair) throw new TransportError('link-failed', 'Not connected.');
    this.pair.output.send(bytes);
  }

  private async openAccess(): Promise<MIDIAccess> {
    if (this.access) return this.access;
    if (!this.request) throw new TransportError('unsupported', 'This browser has no MIDI support.');
    let access: MIDIAccess;
    try {
      access = await this.request({ sysex: true });
    } catch (error) {
      throw new TransportError('permission-denied', 'MIDI access was refused.', { cause: error });
    }
    // Only an explicit false is a refusal; an embedded browser may omit the property.
    if (access.sysexEnabled === false) {
      throw new TransportError('sysex-unavailable', 'This browser blocks the messages that control the piano.');
    }
    access.onstatechange = () => {
      this.checkPorts();
      this.portChanges.emit(this.portNames());
    };
    return (this.access = access);
  }

  private pairs(): PortPair[] {
    if (!this.access) return [];
    const outputs: MIDIOutput[] = [];
    this.access.outputs.forEach((o) => o.state !== 'disconnected' && outputs.push(o));
    const pairs: PortPair[] = [];
    this.access.inputs.forEach((input) => {
      if (input.state === 'disconnected') return;
      const output = outputs.find((o) => o.name === input.name);
      if (output) pairs.push({ name: input.name ?? 'Unnamed device', input, output });
    });
    return pairs;
  }

  private pick(): PortPair | null {
    const pairs = this.pairs();
    const remembered = this.store.get(PORT_KEY);
    const match = pairs.find((p) => p.name === remembered);
    if (match) return match;
    for (const pattern of NAME_PATTERNS) {
      const found = pairs.find((p) => pattern.test(p.name));
      if (found) return found;
    }
    return null;
  }

  private checkPorts(): void {
    const { pair } = this;
    if (!pair || this.state !== 'connected') return;
    const present = this.pairs().some((p) => p.input.id === pair.input.id && p.output.id === pair.output.id);
    if (!present) this.release();
  }

  private release(): void {
    if (this.pair) this.pair.input.onmidimessage = null;
    this.pair = null;
    this.setState('disconnected');
  }
}
