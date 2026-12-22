import { buildParamWrite, type ParamName } from '../protocol/params';
import { Listeners } from '../util/listeners';
import type { KeyValueStore } from '../util/storage';
import { delay } from '../util/time';
import type { PianoSession } from './session';

const KEY = 'keys.songs';
export const MAX_SONGS = 99;
/** Between two steps through the songs. Reliable on a real FP-30; a step the piano misses would put the count off. */
const STEP_MS = 400;
/** How long the piano may take to say that a song started or stopped. */
const SWITCH_MS = 2500;
const LOOK_MS = 150;
/** As a held button on the piano repeats. The piano took ten in a row at this pace. */
const REPEAT_MS = 100;

/** With this name a WAV keeps its place on the stick, whatever else is on it. */
export const stickName = (index: number): string => `R068_${String(index + 1).padStart(3, '0')}.wav`;

/**
 * Plays the WAV files on a USB stick in the piano, by number.
 *
 * Known from a real FP-30: a switch plays and pauses the song, and the piano says whether one plays.
 * Next and Previous choose a song, but only while none plays: on a playing song they just pause it.
 * Rewind and Forward move within the song, playing or paused, and Reset goes back to its start.
 * The piano never says where in the song it is, so after a move the time is not known.
 * The piano never says which song is chosen, so this counts along, and `here` puts the count right.
 * Until the player holds play and presses C♯7, the switch plays the recording in the piano's own memory, and Keys
 * knows no way to press that for them. So after the piano has been away, nothing plays before the player confirms.
 * The songs go round in a loop with silent helper files in it, so this never steps past either end.
 */
export class SongPlayer {
  /** By place on the stick. An empty title is allowed. */
  titles: string[] = [];
  /** In ms, by place. The piano does not say, so only for songs whose file went through Keys. */
  private lengths: (number | null)[] = [];
  /** The chosen song, or null when nobody knows. */
  at: number | null = null;
  /** The player confirmed the song, and the piano has not been away since. */
  sure = false;
  playing = false;
  /** When it last began to play, on the clock of Date.now. */
  since: number | null = null;
  /** What had played before that, in ms: more than 0 while paused. */
  private played = 0;
  /** Moved within the song by an unknown stretch: `elapsed` is wrong until it starts over. */
  moved = false;
  /** Being wound on (1) or back (-1) right now. */
  winding: 1 | -1 | 0 = 0;
  /** The newest command only winds, so another press may take over. */
  onlyWinds = false;
  busy = false;
  error: string | null = null;

  private readonly changes = new Listeners<void>();
  readonly onChange = this.changes.add;
  /** The newest command. An older one that still runs stops at its next step. */
  private latest = 0;
  private running: Promise<void> = Promise.resolve();

  constructor(private readonly session: () => PianoSession, private readonly store: KeyValueStore) {
    try {
      const raw = JSON.parse(store.get(KEY) ?? '{}');
      if (Array.isArray(raw.titles)) this.titles = raw.titles.slice(0, MAX_SONGS).map((t: unknown) => (typeof t === 'string' ? t : ''));
      if (Array.isArray(raw.lengths)) this.lengths = this.titles.map((_, i) => (raw.lengths[i] > 0 ? Number(raw.lengths[i]) : null));
      if (Number.isInteger(raw.at) && raw.at >= 0 && raw.at < this.titles.length) this.at = raw.at;
    } catch { /* unreadable: start with an empty list */ }
  }

  /** How far into the song, in ms. The piano does not say, so this is Keys' own count. */
  elapsed(now = Date.now()): number {
    return this.played + (this.since === null ? 0 : Math.max(0, now - this.since));
  }

  get paused(): boolean {
    return !this.playing && (this.played > 0 || this.moved);
  }

  name(index: number): string {
    return this.titles[index] || `Song ${index + 1}`;
  }

  /** How long the song is, in ms, or null when Keys never had its file. */
  lengthOf(index: number): number | null {
    return this.lengths[index] ?? null;
  }

  // --- the list ---------------------------------------------------------------

  add(): void {
    if (this.titles.length < MAX_SONGS) this.titles = [...this.titles, ''];
    this.save();
  }

  rename(index: number, title: string): void {
    this.titles = this.titles.map((t, i) => (i === index ? title.trim() : t));
    this.save();
  }

  /** From the file that goes on the stick at this place. */
  setLength(index: number, ms: number): void {
    this.lengths = this.titles.map((_, i) => (i === index ? Math.round(ms) : this.lengthOf(i)));
    this.save();
  }

  /** Only the last one: the others are tied to their file's number. */
  removeLast(): void {
    this.titles = this.titles.slice(0, -1);
    this.lengths = this.lengths.slice(0, this.titles.length);
    if (this.at !== null && this.at >= this.titles.length) this.at = null;
    this.save();
  }

  // --- playing ----------------------------------------------------------------

  /** Chooses a song and plays it. One that was paused goes on where it was. */
  play(index: number): Promise<void> {
    return this.command(async (session, current) => {
      if (!(await this.goTo(session, index, current))) return;
      await this.switchTo(session, true);
    });
  }

  /** Plays whatever is chosen on the piano, known or not. */
  start(): Promise<void> {
    return this.command((session) => this.switchTo(session, true));
  }

  pause(): Promise<void> {
    return this.command((session) => this.switchTo(session, false));
  }

  /** Back to the start, silent. */
  stop(): Promise<void> {
    return this.command(async (session) => {
      await this.switchTo(session, false);
      await this.send(session, 'songReset');
      this.fromStart();
    });
  }

  /** Winds the song on or back until `release`: at least one press, then repeats as from a held button. */
  wind(by: 1 | -1): Promise<void> {
    const name = by === 1 ? 'songForward' : 'songRewind';
    if (this.busy && !this.onlyWinds) return Promise.resolve(); // a song is being chosen or started
    this.winding = by;
    const job = this.command(async (session, current) => {
      await this.send(session, name);
      this.moved = true;
      this.changes.emit();
      for (;;) {
        await delay(REPEAT_MS);
        if (this.winding !== by || !current()) return;
        await this.send(session, name, 1);
      }
    });
    this.onlyWinds = true;
    return job.finally(() => {
      if (!this.busy && this.winding) this.release(); // the piano went away
    });
  }

  release(): void {
    this.winding = 0;
    this.changes.emit();
  }

  /** One song on or back. A playing song makes way for the other; without one, it is only chosen. */
  step(by: 1 | -1): Promise<void> {
    const index = this.at === null ? -1 : this.at + by;
    if (index < 0 || index >= this.titles.length) return Promise.resolve();
    return this.command(async (session, current) => {
      const wasPlaying = await this.look(session);
      if ((await this.goTo(session, index, current)) && wasPlaying) await this.switchTo(session, true);
    });
  }

  /** The player says which song it is. */
  here(index: number): void {
    this.at = index;
    this.sure = true;
    this.error = null;
    this.save();
  }

  /** The piano was away but not switched off, so it still has the same song. */
  stayedOn(): void {
    if (this.at !== null) this.here(this.at);
  }

  /** Nobody knows where the piano is, and it is silent: try the next place on the stick. */
  hunt(): Promise<void> {
    return this.command(async (session, current) => {
      this.at = null;
      await this.switchTo(session, false);
      if (!current()) return;
      await this.send(session, 'songNext');
      await delay(STEP_MS);
      // A helper file may not count as playing. The player hears that, and tries the next one.
      if (current()) await this.switchTo(session, true).catch(() => {});
    });
  }

  /** Songs end, and the piano has its own play button: ask it now and then. */
  async check(): Promise<void> {
    const session = this.session();
    if (this.busy || session.snapshot.status !== 'ready') return;
    const command = this.latest;
    const playing = await session.readParam('recorderPlay');
    if (playing !== null && command === this.latest && session === this.session()) this.heard(playing === 1);
  }

  /** It may have been switched off, or got another stick. */
  linkLost(): void {
    this.sure = false;
    this.changes.emit();
  }

  // --- inside -----------------------------------------------------------------

  /** One command at a time. A newer one waits until the older one has let go, so the switch is never pressed twice. */
  private command(job: (session: PianoSession, current: () => boolean) => Promise<void>): Promise<void> {
    const mine = ++this.latest;
    this.onlyWinds = false;
    const current = () => mine === this.latest;
    this.busy = true;
    this.error = null;
    this.changes.emit();
    this.running = this.running.then(async () => {
      if (!current()) return;
      try {
        const session = this.session();
        if (session.snapshot.status !== 'ready') throw new Error('The piano is not connected.');
        await job(session, current);
      } catch (e) {
        if (current()) this.error = e instanceof Error ? e.message : 'Something went wrong.';
      }
      if (!current()) return;
      this.busy = false;
      this.save();
    });
    return this.running;
  }

  /** Steps to a song with the piano silent. False when a newer command took over. */
  private async goTo(session: PianoSession, index: number, current: () => boolean): Promise<boolean> {
    if (this.at === null || !this.sure) throw new Error('Tell Keys which song is on first.');
    await this.switchTo(session, false);
    while (this.at !== null && this.at !== index) {
      if (!current()) return false;
      const by = index > this.at ? 1 : -1;
      await this.send(session, by === 1 ? 'songNext' : 'songPrevious');
      this.at += by;
      this.fromStart();
      await delay(STEP_MS);
    }
    return current();
  }

  /** The piano only offers a switch, so look before pressing it. */
  private async switchTo(session: PianoSession, on: boolean): Promise<void> {
    if ((await this.look(session)) === on) return;
    await this.send(session, 'songToggle');
    const sent = Date.now();
    const played = this.elapsed(sent);
    const moved = this.moved;
    while (Date.now() - sent < SWITCH_MS) {
      await delay(LOOK_MS);
      if ((await this.ask(session)) === on) return this.heard(on, played, sent, moved);
    }
    throw new Error(on ? 'The song did not start. It must be a WAV of 44.1 kHz and 16-bit, on a stick in the piano.' : 'The song did not pause. Press play on the piano.');
  }

  private async ask(session: PianoSession): Promise<boolean> {
    const playing = await session.readParam('recorderPlay');
    if (playing === null) throw new Error('The piano did not say whether a song plays. Try again.');
    return playing === 1;
  }

  private async look(session: PianoSession): Promise<boolean> {
    const playing = await this.ask(session);
    this.heard(playing);
    return playing;
  }

  /** A change Keys did not make: most likely the song ended, so the next one counts from 0. */
  private heard(playing: boolean, played = 0, since = Date.now(), moved = false): void {
    if (playing === this.playing) return;
    this.playing = playing;
    this.played = played;
    this.moved = moved;
    this.since = playing ? since : null;
    this.changes.emit();
  }

  /** Another song, or this one from its start. */
  private fromStart(): void {
    this.played = 0;
    this.moved = false;
    this.changes.emit();
  }

  private async send(session: PianoSession, name: Extract<ParamName, `song${string}`>, value: 0 | 1 = 0): Promise<void> {
    if (!(await session.queue.send(buildParamWrite(name, value)))) throw new Error('The piano went away.');
  }

  private save(): void {
    this.store.set(KEY, JSON.stringify({ titles: this.titles, lengths: this.lengths, at: this.at }));
    this.changes.emit();
  }
}
