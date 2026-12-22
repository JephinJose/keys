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

/** With this name a WAV keeps its place on the stick, whatever else is on it. */
export const stickName = (index: number): string => `R068_${String(index + 1).padStart(3, '0')}.wav`;

/**
 * Plays the WAV files on a USB stick in the piano, by number.
 *
 * Known from a real FP-30: a switch starts and stops the song, and the piano says whether one plays.
 * Next and Previous choose a song, but only while none plays: on a playing song they just stop it.
 * The piano never says which song is chosen, so this counts along, and `here` puts the count right.
 * Until the player holds play and presses C♯7, the switch plays the recording in the piano's own memory, and Keys
 * knows no way to press that for them. So after the piano has been away, nothing plays before the player confirms.
 * The songs go round in a loop with silent helper files in it, so this never steps past either end.
 */
export class SongPlayer {
  /** By place on the stick. An empty title is allowed. */
  titles: string[] = [];
  /** The chosen song, or null when nobody knows. */
  at: number | null = null;
  /** The player confirmed the song, and the piano has not been away since. */
  sure = false;
  playing = false;
  /** When the song started, on the clock of Date.now. */
  since: number | null = null;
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
      if (Number.isInteger(raw.at) && raw.at >= 0 && raw.at < this.titles.length) this.at = raw.at;
    } catch { /* unreadable: start with an empty list */ }
  }

  name(index: number): string {
    return this.titles[index] || `Song ${index + 1}`;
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

  /** Only the last one: the others are tied to their file's number. */
  removeLast(): void {
    this.titles = this.titles.slice(0, -1);
    if (this.at !== null && this.at >= this.titles.length) this.at = null;
    this.save();
  }

  // --- playing ----------------------------------------------------------------

  /** Chooses a song and starts it from silence. */
  play(index: number): Promise<void> {
    return this.command(async (session, current) => {
      if (!(await this.goTo(session, index, current))) return;
      await this.switchTo(session, true);
    });
  }

  /** Starts whatever is chosen on the piano, known or not. */
  start(): Promise<void> {
    return this.command((session) => this.switchTo(session, true));
  }

  stop(): Promise<void> {
    return this.command((session) => this.switchTo(session, false));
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
      this.changes.emit();
      await delay(STEP_MS);
    }
    return current();
  }

  /** The piano only offers a switch, so look before pressing it. */
  private async switchTo(session: PianoSession, on: boolean): Promise<void> {
    if ((await this.look(session)) === on) return;
    await this.send(session, 'songToggle');
    const sent = Date.now();
    while (Date.now() - sent < SWITCH_MS) {
      await delay(LOOK_MS);
      if ((await this.look(session)) !== on) continue;
      if (on) this.since = sent;
      return;
    }
    throw new Error(on ? 'The song did not start. It must be a WAV of 44.1 kHz and 16-bit, on a stick in the piano.' : 'The song did not stop. Press play on the piano.');
  }

  private async look(session: PianoSession): Promise<boolean> {
    const playing = await session.readParam('recorderPlay');
    if (playing === null) throw new Error('The piano did not say whether a song plays. Try again.');
    this.heard(playing === 1);
    return playing === 1;
  }

  private heard(playing: boolean): void {
    if (playing === this.playing) return;
    this.playing = playing;
    this.since = playing ? Date.now() : null;
    this.changes.emit();
  }

  private async send(session: PianoSession, name: Extract<ParamName, 'songToggle' | 'songNext' | 'songPrevious'>): Promise<void> {
    if (!(await session.queue.send(buildParamWrite(name, 0)))) throw new Error('The piano went away.');
  }

  private save(): void {
    this.store.set(KEY, JSON.stringify({ titles: this.titles, at: this.at }));
    this.changes.emit();
  }
}
