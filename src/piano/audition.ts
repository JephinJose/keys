import type { GsSound } from '../data/sounds';
import type { Bytes } from '../protocol/bytes';
import { CC, controlChange, noteOff, selectSound } from '../protocol/channel';
import { Listeners } from '../util/listeners';
import type { KeysGuard } from './keysGuard';
import type { PianoSession } from './session';

const CHANNEL = 1;
const PEDALS: number[] = [CC.sustain, CC.sostenuto, CC.soft];

/** Plays one GS sound from the piano's own keys by sending its notes back to it. */
export class Audition {
  private readonly changes = new Listeners<GsSound | null>();
  readonly onChange = this.changes.add;
  private sound: GsSound | null = null;
  private readonly held = new Set<number>();
  /** The link was gone when we stopped, so notes may still be sounding in the piano. */
  private owesSilence = false;

  constructor(private readonly session: PianoSession, private readonly guard: KeysGuard) {
    session.onMessage((bytes) => this.forward(bytes));
    session.onChange((s) => {
      if (s.status === 'ready' && this.owesSilence) this.silence();
    });
  }

  get current(): GsSound | null {
    return this.sound;
  }

  /** Start, or switch sounds while playing. */
  play(sound: GsSound): boolean {
    if (!this.sound && !this.guard.take(() => this.ended())) return false;
    for (const msg of selectSound(CHANNEL, sound)) void this.session.queue.send(msg);
    this.sound = sound;
    this.changes.emit(sound);
    return true;
  }

  stop(): void {
    if (this.sound) this.guard.release();
  }

  private ended(): void {
    this.sound = null;
    if (this.session.transport.state === 'connected') this.silence();
    else this.owesSilence = true;
    this.changes.emit(null);
  }

  private silence(): void {
    this.owesSilence = false;
    const { queue } = this.session;
    for (const note of this.held) void queue.send(noteOff(CHANNEL, note));
    this.held.clear();
    for (const pedal of PEDALS) void queue.send(controlChange(CHANNEL, pedal, 0));
    void queue.send(controlChange(CHANNEL, CC.allNotesOff, 0));
  }

  private forward(bytes: Bytes): void {
    if (!this.sound) return;
    const kind = bytes[0] & 0xf0;
    if (kind === 0x90 && bytes[2] > 0) this.held.add(bytes[1]);
    else if (kind === 0x80 || kind === 0x90) this.held.delete(bytes[1]);
    else if (kind !== 0xb0 || !PEDALS.includes(bytes[1])) return;
    const copy = bytes.slice();
    copy[0] = kind | (CHANNEL - 1);
    void this.session.queue.send(copy);
  }
}
