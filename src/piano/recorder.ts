import type { Bytes } from '../protocol/bytes';
import { CC, controlChange } from '../protocol/channel';
import { Listeners } from '../util/listeners';
import type { PianoSession } from './session';

/** One event: ms from the start, then the MIDI bytes. */
type Event = [number, ...number[]];
/** `folder` is set for the takes of a set. */
/** `cloud`: a copy is saved in Blend. `expires`: a copy downloaded from Blend, removed from this browser at that time. */
export interface Recording { id: string; name?: string; folder?: string; at: number; ms: number; events: Event[]; cloud?: boolean; expires?: number }
/** How long a take downloaded from the cloud stays in this browser. */
export const DOWNLOAD_TTL_MS = 3 * 24 * 60 * 60 * 1000;

const KEY = 'keys.recordings';
/** In a set, this long without a key ends the take. */
export const SET_PAUSE_MS = 30_000;

const isKey = (b: Bytes) => (b[0] & 0xf0) === 0x80 || (b[0] & 0xf0) === 0x90;
const clock = (at: number) => new Date(at).toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit' });

/** Records what is played on the piano, and plays it back to the piano. */
export class Recorder {
  private readonly changes = new Listeners<void>();
  readonly onChange = this.changes.add;
  recordings: Recording[] = [];
  /** When the take in progress started, or null. */
  startedAt: number | null = null;
  /** The folder of the set being recorded, or null. Between takes it stays set and waits for the keys. */
  set: string | null = null;
  playing: string | null = null;
  error = '';
  private events: Event[] = [];
  private lastKey = 0;
  private pause: ReturnType<typeof setTimeout> | undefined;
  private timers: ReturnType<typeof setTimeout>[] = [];
  private channels = new Set<number>();

  constructor(private readonly session: () => PianoSession, private readonly shown: (bytes: Bytes) => void) {
    try { this.recordings = JSON.parse(localStorage.getItem(KEY) ?? '[]') as Recording[]; } catch { /* none yet */ }
    const now = Date.now();
    if (this.recordings.some((r) => r.expires && r.expires <= now)) this.save(this.recordings.filter((r) => !r.expires || r.expires > now));
  }

  /** Takes recorded here that Blend does not have yet. */
  get unsynced(): Recording[] {
    return this.recordings.filter((r) => !r.cloud);
  }

  /** Marks takes Blend confirmed it has. */
  markSynced(ids: Iterable<string>): void {
    const set = new Set(ids);
    if (this.recordings.some((r) => set.has(r.id) && !r.cloud)) this.save(this.recordings.map((r) => (set.has(r.id) ? { ...r, cloud: true } : r)));
  }

  /** Removes from this browser the takes that are safe in the cloud. */
  removeSynced(): void {
    if (this.playing && this.recordings.some((r) => r.id === this.playing && r.cloud)) this.stopPlaying();
    this.save(this.recordings.filter((r) => !r.cloud));
  }

  /** Keeps a take downloaded from the cloud for DOWNLOAD_TTL_MS. */
  addDownloaded(rec: Recording): void {
    const copy = { ...rec, cloud: true, expires: Date.now() + DOWNLOAD_TTL_MS };
    this.save([copy, ...this.recordings.filter((r) => r.id !== rec.id)]);
  }

  get busy(): boolean {
    return this.startedAt !== null || this.set !== null;
  }

  get folders(): string[] {
    return [...new Set(this.recordings.flatMap((r) => (r.folder ? [r.folder] : [])))];
  }

  /** Every message from the piano passes here. Only notes, pedals and the like are kept. */
  take(bytes: Bytes): void {
    if (bytes[0] < 0x80 || bytes[0] >= 0xf0) return;
    if (this.set && this.startedAt === null && (bytes[0] & 0xf0) === 0x90 && bytes[2] > 0) this.begin();
    if (this.startedAt === null) return;
    const t = Date.now() - this.startedAt;
    this.events.push([t, ...bytes]);
    if (this.set && isKey(bytes)) {
      this.lastKey = t;
      clearTimeout(this.pause);
      this.pause = setTimeout(() => this.end(), SET_PAUSE_MS);
    }
  }

  start(): void {
    this.stopPlaying();
    this.begin();
  }

  /** A set: a folder named for today, a take each time the piano is played. */
  startSet(): void {
    this.stopPlaying();
    const day = new Date().toLocaleDateString(undefined, { dateStyle: 'medium' });
    let name = day;
    for (let n = 2; this.folders.includes(name); n++) name = `${day} (${n})`;
    this.set = name;
    this.changes.emit();
  }

  stop(): void {
    this.end();
    this.set = null;
    this.changes.emit();
  }

  private begin(): void {
    this.events = [];
    this.lastKey = 0;
    this.startedAt = Date.now();
    this.changes.emit();
  }

  /** Saves the take in progress. A take of a set ends shortly after its last key, not 30 s later. */
  private end(): void {
    clearTimeout(this.pause);
    if (this.startedAt === null) return;
    const at = this.startedAt;
    const kept = this.set ? this.events.filter(([t]) => t <= this.lastKey + 1000) : this.events;
    // The take starts at the first note: the quiet before it is left out. A pedal already down comes along, at 0.
    const first = kept.find(([, status, , velocity]) => (status & 0xf0) === 0x90 && velocity > 0)?.[0] ?? 0;
    const events = kept.map(([t, ...bytes]): Event => [Math.max(0, t - first), ...bytes]);
    const ms = (this.set ? this.lastKey + 1000 : Date.now() - at) - first;
    this.startedAt = null;
    this.events = [];
    if (events.length) {
      const folder = this.set ?? undefined;
      const name = folder ? `Take ${this.recordings.filter((r) => r.folder === folder).length + 1} · ${clock(at)}` : undefined;
      this.save([{ id: crypto.randomUUID(), name, folder, at, ms, events }, ...this.recordings]);
    }
    this.changes.emit();
  }

  play(rec: Recording): boolean {
    const { queue, transport } = this.session();
    if (transport.state !== 'connected' || this.busy) return false;
    this.stopPlaying();
    this.playing = rec.id;
    for (const [t, ...bytes] of rec.events) {
      this.channels.add((bytes[0] & 0x0f) + 1);
      this.timers.push(setTimeout(() => {
        const msg = Uint8Array.from(bytes);
        void queue.send(msg);
        this.shown(msg);
      }, t));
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
    for (const ch of this.channels) {
      for (const msg of [controlChange(ch, CC.sustain, 0), controlChange(ch, CC.allNotesOff, 0)]) {
        if (transport.state === 'connected') void queue.send(msg);
        this.shown(msg);
      }
    }
    this.channels.clear();
    this.playing = null;
    this.changes.emit();
  }

  rename(id: string, name: string): void {
    this.save(this.recordings.map((r) => (r.id === id ? { ...r, name: name.trim() || undefined, cloud: r.expires ? r.cloud : undefined } : r)));
  }

  remove(id: string): void {
    if (this.playing === id) this.stopPlaying();
    this.save(this.recordings.filter((r) => r.id !== id));
  }

  removeFolder(folder: string): void {
    if (this.recordings.some((r) => r.folder === folder && r.id === this.playing)) this.stopPlaying();
    this.save(this.recordings.filter((r) => r.folder !== folder));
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
