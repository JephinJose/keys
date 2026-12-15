import type { Bytes } from '../protocol/bytes';
import { CC, controlChange } from '../protocol/channel';
import { Listeners } from '../util/listeners';
import type { PianoSession } from './session';

/** One event: ms from the start, then the MIDI bytes. */
type Event = [number, ...number[]];
export interface Recording { id: string; at: number; ms: number; events: Event[] }

const KEY = 'keys.recordings';

/** Records what is played on the piano, and plays it back to the piano. */
export class Recorder {
  private readonly changes = new Listeners<void>();
  readonly onChange = this.changes.add;
  recordings: Recording[] = [];
  /** When the recording in progress started, or null. */
  startedAt: number | null = null;
  playing: string | null = null;
  error = '';
  private events: Event[] = [];
  private timers: ReturnType<typeof setTimeout>[] = [];
  private channels = new Set<number>();

  constructor(private readonly session: () => PianoSession) {
    try { this.recordings = JSON.parse(localStorage.getItem(KEY) ?? '[]') as Recording[]; } catch { /* none yet */ }
  }

  /** Every message from the piano passes here. Only notes, pedals and the like are kept. */
  take(bytes: Bytes): void {
    if (this.startedAt === null || bytes[0] < 0x80 || bytes[0] >= 0xf0) return;
    this.events.push([Date.now() - this.startedAt, ...bytes]);
  }

  start(): void {
    this.stopPlaying();
    this.events = [];
    this.startedAt = Date.now();
    this.changes.emit();
  }

  stop(): void {
    if (this.startedAt === null) return;
    const ms = Date.now() - this.startedAt;
    this.startedAt = null;
    if (this.events.length) this.save([{ id: crypto.randomUUID(), at: Date.now(), ms, events: this.events }, ...this.recordings]);
    this.events = [];
    this.changes.emit();
  }

  play(rec: Recording): boolean {
    const { queue, transport } = this.session();
    if (transport.state !== 'connected' || this.startedAt !== null) return false;
    this.stopPlaying();
    this.playing = rec.id;
    for (const [t, ...bytes] of rec.events) {
      this.channels.add((bytes[0] & 0x0f) + 1);
      this.timers.push(setTimeout(() => void queue.send(Uint8Array.from(bytes)), t));
    }
    this.timers.push(setTimeout(() => this.stopPlaying(), rec.ms + 50));
    this.changes.emit();
    return true;
  }

  /** Stops playback and lets go of every note and pedal it may have left down. */
  stopPlaying(): void {
    if (!this.playing) return;
    this.timers.forEach(clearTimeout);
    this.timers = [];
    const { queue, transport } = this.session();
    if (transport.state === 'connected') {
      for (const ch of this.channels) {
        void queue.send(controlChange(ch, CC.sustain, 0));
        void queue.send(controlChange(ch, CC.allNotesOff, 0));
      }
    }
    this.channels.clear();
    this.playing = null;
    this.changes.emit();
  }

  remove(id: string): void {
    if (this.playing === id) this.stopPlaying();
    this.save(this.recordings.filter((r) => r.id !== id));
  }

  private save(list: Recording[]): void {
    try {
      localStorage.setItem(KEY, JSON.stringify(list));
      this.recordings = list;
      this.error = '';
    } catch {
      this.error = 'No room left to keep this recording. Delete an older one.';
    }
    this.changes.emit();
  }
}
