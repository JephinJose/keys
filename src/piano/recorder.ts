import type { ExpandedSetup } from '../presets/expanded';
import { newId, type PresetValues } from '../presets/preset';
import type { Bytes } from '../protocol/bytes';
import { CC, controlChange } from '../protocol/channel';
import { Listeners } from '../util/listeners';
import type { Speaker } from './phoneSpeaker';
import type { PianoSession } from './session';

/** One event: ms from the start, then the MIDI bytes. */
type Event = [number, ...number[]];
/** `folder` is set for the takes of a set. */
/** `cloud`: a copy is saved in Blend. `expires`: a copy downloaded from Blend, removed from this browser at that time. */
export interface Recording { id: string; name?: string; folder?: string; at: number; ms: number; events: Event[]; cloud?: boolean; expires?: number; setup?: RecSetup }
/** The piano's settings, and the app's own sounds if they were playing, when a take started. `preset`: the preset that was up. */
export interface RecSetup { values: PresetValues; expanded: ExpandedSetup | null; preset?: string }
/** How the app reads and sets what is sounding. `through` plays a message on the app's own sounds; false if none are on. */
export interface SetupHooks { capture(): RecSetup | null; apply(setup: RecSetup): Promise<boolean>; restore(before: RecSetup): void; through(bytes: Bytes): boolean }
/** How long a take downloaded from the cloud stays in this browser. */
export const DOWNLOAD_TTL_MS = 3 * 24 * 60 * 60 * 1000;

const KEY = 'keys.recordings';
/** In a set, this long without a key ends the take. */
export const SET_PAUSE_MS = 30_000;

/** A take as it must look to be played: anything else in storage or from the cloud is left out. */
export const isRecording = (r: unknown): r is Recording => {
  if (typeof r !== 'object' || r === null) return false;
  const { id, at, ms, events } = r as Partial<Recording>;
  return typeof id === 'string' && Number.isFinite(at) && Number.isFinite(ms) && Array.isArray(events) &&
    events.every((e) => Array.isArray(e) && e.length >= 2 && e.every(Number.isFinite));
};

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
  private quiet: ReturnType<typeof setTimeout> | undefined;
  private timers: ReturnType<typeof setTimeout>[] = [];
  private channels = new Set<number>();
  /** The take being played, and where its clock stands. */
  private track: Recording | null = null;
  private offset = 0;
  private clockStart = 0;
  paused = false;
  /** Note-offs and pedal-ups for what the take is holding down right now. */
  private held = new Map<string, Uint8Array>();
  private pedalsDown = new Map<string, Uint8Array>();
  /** What was sounding when the take in progress started. */
  private setup: RecSetup | null = null;
  /** What to go back to after playing a take that changed the settings. */
  private before: RecSetup | null = null;
  /** Channels that may still sound: playback let go of them while the link was down. */
  private owed = new Set<number>();
  /** The take plays on this device, because no piano was connected when Play was tapped. */
  here = false;

  constructor(
    private readonly session: () => PianoSession,
    private readonly shown: (bytes: Bytes) => void,
    private readonly hooks?: SetupHooks,
    /** Plays takes on this device when no piano is connected. */
    private readonly speaker?: Speaker,
  ) {
    try {
      const stored: unknown = JSON.parse(localStorage.getItem(KEY) ?? '[]');
      if (Array.isArray(stored)) this.recordings = stored.filter(isRecording);
    } catch { /* none yet, or unreadable */ }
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
      clearTimeout(this.quiet);
      this.quiet = setTimeout(() => this.end(), SET_PAUSE_MS);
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
    this.setup = this.hooks?.capture() ?? null;
    this.startedAt = Date.now();
    this.changes.emit();
  }

  /** Saves the take in progress. A take of a set ends shortly after its last key, not 30 s later. */
  private end(): void {
    clearTimeout(this.quiet);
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
      this.save([{ id: newId(), name, folder, at, ms, events, ...(this.setup && { setup: this.setup }) }, ...this.recordings]);
    }
    this.changes.emit();
  }

  /**
   * Sets the piano up as it was when the take was recorded, plays it, then puts the settings back.
   * Without a piano it plays on this device. Call from a tap: sound may only start after one.
   */
  async play(rec: Recording): Promise<boolean> {
    if (this.busy) return false;
    this.stopPlaying();
    const here = this.session().transport.state !== 'connected';
    if (here && !this.speaker?.start()) {
      this.error = 'This device cannot play sound. Connect the piano to hear it.';
      this.changes.emit();
      return false;
    }
    this.here = here;
    this.playing = rec.id;
    this.track = rec;
    this.offset = 0;
    this.paused = false;
    this.clockStart = performance.now();
    this.changes.emit();
    if (rec.setup && this.hooks && !here) {
      this.before = this.hooks.capture();
      if (!(await this.hooks.apply(rec.setup))) this.error = 'Could not set the sound it was recorded with. Playing with the current one.';
      if (this.playing !== rec.id) return false; // stopped while setting up
      if (this.paused) {
        // The link went down while setting up: wait at the start for Play.
        this.offset = 0;
        this.changes.emit();
        return true;
      }
    }
    this.schedule();
    this.changes.emit();
    return true;
  }

  /** Where playback is, in ms from the start of the take. */
  get position(): number {
    if (!this.track) return 0;
    return this.paused ? this.offset : Math.min(this.track.ms, performance.now() - this.clockStart);
  }

  pause(): void {
    if (!this.track || this.paused) return;
    this.offset = this.position;
    this.halt();
    this.paused = true;
    this.changes.emit();
  }

  resume(): void {
    if (!this.track || !this.paused) return;
    if (this.here) this.speaker?.start(); // the browser may have stopped the sound meanwhile
    this.paused = false;
    if (this.offset >= this.track.ms) this.offset = 0;
    this.schedule();
    this.changes.emit();
  }

  /** Moves the playhead. Playing goes on from there; paused stays paused. */
  seek(ms: number): void {
    if (!this.track) return;
    this.offset = Math.max(0, Math.min(this.track.ms, ms));
    if (!this.paused) { this.halt(); this.schedule(); }
    this.changes.emit();
  }

  /** Plays the current take from `offset`. Pedals already down at that point are pressed first. */
  private schedule(): void {
    const rec = this.track;
    if (!rec) return;
    const from = this.offset;
    this.clockStart = performance.now() - from;
    const pedals = new Map<string, number[]>();
    let i = 0;
    for (; i < rec.events.length && rec.events[i][0] < from; i++) {
      const [, ...bytes] = rec.events[i];
      if ((bytes[0] & 0xf0) === 0xb0) pedals.set(`${bytes[0]}:${bytes[1]}`, bytes);
    }
    for (const bytes of pedals.values()) this.send(Uint8Array.from(bytes));
    for (; i < rec.events.length; i++) {
      const [t, ...bytes] = rec.events[i];
      this.timers.push(setTimeout(() => this.send(Uint8Array.from(bytes)), t - from));
    }
    this.timers.push(setTimeout(() => {
      // At the end it stays on the last frame, like a player: play again starts over.
      this.offset = rec.ms;
      this.halt();
      this.paused = true;
      this.changes.emit();
    }, rec.ms - from + 50));
  }

  /** One message of the take, to the app's own sounds if they are on, else to the piano. Keeps count of what is held. */
  private send(msg: Uint8Array): void {
    const kind = msg[0] & 0xf0;
    const ch = msg[0] & 0x0f;
    this.channels.add(ch + 1);
    if (kind === 0x90 && msg[2] > 0) this.held.set(`${ch}:${msg[1]}`, Uint8Array.of(0x80 | ch, msg[1], 0));
    else if (kind === 0x80 || kind === 0x90) this.held.delete(`${ch}:${msg[1]}`);
    else if (kind === 0xb0 && msg[2] >= 64) this.pedalsDown.set(`${ch}:${msg[1]}`, Uint8Array.of(0xb0 | ch, msg[1], 0));
    else if (kind === 0xb0) this.pedalsDown.delete(`${ch}:${msg[1]}`);
    if (this.here) this.speaker?.play(msg);
    else if (!this.hooks?.through(msg)) void this.session().queue.send(msg);
    this.shown(msg);
  }

  /** Stops the clock and lets go of every key and pedal the take is holding. */
  private halt(): void {
    this.timers.forEach(clearTimeout);
    this.timers = [];
    const ups = [...this.held.values(), ...this.pedalsDown.values()];
    this.held.clear();
    this.pedalsDown.clear();
    if (this.here || this.session().transport.state === 'connected') for (const msg of ups) this.send(msg);
    else for (const ch of this.channels) this.owed.add(ch);
  }

  /** The link dropped: nothing played now would arrive, so wait where it is. Not a take playing on this device. */
  linkLost(): void {
    if (!this.here) this.pause();
  }

  /** The link is back: silence what playback may have left sounding while it was down. */
  linkBack(): void {
    if (this.owed.size === 0) return;
    const { queue } = this.session();
    for (const ch of this.owed) {
      for (const msg of [controlChange(ch, CC.sustain, 0), controlChange(ch, CC.allNotesOff, 0)]) void queue.send(msg);
    }
    this.owed.clear();
  }

  /** Stops playback and lets go of every note and pedal it may have left down. */
  stopPlaying(): void {
    if (!this.playing) return;
    this.halt();
    const { queue, transport } = this.session();
    if (this.here) this.speaker?.silence();
    for (const ch of this.channels) {
      if (this.here) {
        this.shown(controlChange(ch, CC.allNotesOff, 0));
        continue;
      }
      if (transport.state !== 'connected') this.owed.add(ch);
      for (const msg of [controlChange(ch, CC.sustain, 0), controlChange(ch, CC.allNotesOff, 0)]) {
        if (transport.state === 'connected') void queue.send(msg);
        this.shown(msg);
      }
    }
    this.channels.clear();
    this.playing = null;
    this.here = false;
    this.track = null;
    this.paused = false;
    this.offset = 0;
    const before = this.before;
    this.before = null;
    if (before && this.hooks) this.hooks.restore(before);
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
