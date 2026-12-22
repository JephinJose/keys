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
/** A seek stays this far from the end, so that the song does not stop. */
const END_MS = 1000;
/** Shorter songs hold too few jumps to measure one. */
export const MEASURE_MS = 30_000;
/** Winding from start to end may take this long. After that the piano did not stop at the end. */
const WIND_LIMIT_MS = 60_000;

/** With this name a WAV keeps its place on the stick, whatever else is on it. */
export const stickName = (index: number): string => `R068_${String(index + 1).padStart(3, '0')}.wav`;

/**
 * Plays the WAV files on a USB stick in the piano, by number.
 *
 * Known from a real FP-30: a switch plays and pauses the song, and the piano says whether one plays.
 * Next and Previous choose a song, but only while none plays: on a playing song they just pause it.
 * Rewind and Forward move within the song, playing or paused, and Reset goes back to its start.
 * The piano never says where in the song it is, and cannot be sent to a place. But it says when a song stops, so in a song
 * of known length `measure` finds how far one press goes. Until then the time is not known after a move; from then on
 * Keys counts the presses, and `seek` goes to a place by pressing as often as it takes.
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
  /** How far one press moves a song on this piano, in ms. Null until measured. */
  jump: { on: number; back: number } | null = null;
  measuring = false;
  /** What the last measuring saw, for the Lab report. */
  readonly measured: string[] = [];
  /** The place a seek is on its way to. */
  heading: number | null = null;
  /** A seek silenced the song, so the seek that takes over has to start it again. */
  private resume = false;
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
      if (raw.jump?.on > 0 && raw.jump.back > 0) this.jump = { on: Number(raw.jump.on), back: Number(raw.jump.back) };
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
      await this.toStart(session);
    });
  }

  /** Goes to a place in the song, as near as whole jumps get. A playing song plays on from there. */
  seek(to: number): Promise<void> {
    if (this.busy && this.heading === null && !this.onlyWinds) {
      // Just started, paused or stopped: that comes first, and then this, unless it became another song.
      const { latest, at } = this;
      return this.running.then(() => (latest === this.latest && at === this.at ? this.seek(to) : undefined));
    }
    const resume = this.resume;
    const job = this.command(async (session, current) => {
      this.resume = (await this.look(session)) || resume;
      await this.travel(session, current, to);
    });
    this.heading = to;
    this.resume = resume;
    this.changes.emit();
    return job;
  }

  /** Finds how far one press goes, then seeks. Needs a song of known length, and is heard: it skips through the song. */
  measure(to: number): Promise<void> {
    const job = this.command(async (session, current) => {
      const total = this.at === null ? null : this.lengthOf(this.at);
      if (total === null || total < MEASURE_MS) throw new Error('This song is too short to measure with. Choose one of at least half a minute.');
      const play = await this.look(session);
      this.jump = null;
      try {
        const jump = await this.findJump(session, current, total);
        if (!jump) return;
        await this.toStart(session);
        this.jump = jump;
        this.save();
      } catch (e) {
        if (current()) await this.toStart(session).catch(() => {});
        throw e;
      }
      if (!current()) return;
      this.measuring = false;
      this.resume = play;
      await this.travel(session, current, to);
    });
    this.heading = to;
    this.measuring = true;
    this.changes.emit();
    return job;
  }

  /** The jumps were measured wrong, or this is another piano. */
  forgetJump(): void {
    this.jump = null;
    this.save();
  }

  /** Winds the song on or back until `release`: at least one press, then repeats as from a held button. */
  wind(by: 1 | -1): Promise<void> {
    if (this.busy && !this.onlyWinds) return Promise.resolve(); // a song is being chosen or started
    this.winding = by;
    const job = this.command(async (session, current) => {
      await this.press(session, by, false);
      for (;;) {
        await delay(REPEAT_MS);
        if (this.winding !== by || !current()) return;
        await this.press(session, by, true);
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
    this.measuring = false;
    this.heading = null;
    this.resume = false;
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
      this.measuring = false;
      this.heading = null;
      this.resume = false;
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

  /** Silent, and back at the start of the same song. */
  private async toStart(session: PianoSession): Promise<void> {
    await this.switchTo(session, false);
    await this.send(session, 'songReset');
    this.fromStart();
  }

  /** One jump on or back. */
  private async press(session: PianoSession, by: 1 | -1, repeat: boolean): Promise<void> {
    await this.send(session, by === 1 ? 'songForward' : 'songRewind', repeat ? 1 : 0);
    if (this.jump && !this.moved) {
      const total = this.at === null ? null : this.lengthOf(this.at);
      this.played = Math.max(0, Math.min(total ?? Infinity, this.elapsed() + (by === 1 ? this.jump.on : -this.jump.back)));
      if (this.since !== null) this.since = Date.now();
    } else this.moved = true;
    this.changes.emit();
  }

  private async pressTimes(session: PianoSession, current: () => boolean, by: 1 | -1, times: number): Promise<void> {
    for (let i = 0; i < times && current(); i++) {
      await this.press(session, by, i > 0);
      await delay(REPEAT_MS);
    }
  }

  /** Presses its way to a place: on or back from here, or from the start if that is nearer. */
  private async travel(session: PianoSession, current: () => boolean, to: number): Promise<void> {
    const { jump } = this;
    if (!jump) throw new Error('Keys does not know yet how far this piano jumps.');
    const total = this.at === null ? null : this.lengthOf(this.at);
    const goal = Math.max(0, total === null ? to : Math.min(to, total - END_MS));
    const back = Math.round((this.elapsed() - goal) / jump.back);
    if (this.moved || (this.elapsed() > goal && back >= goal / jump.on)) {
      await this.toStart(session);
    } else if (back > 0) await this.pressTimes(session, current, -1, back);
    // A playing song moves on by itself meanwhile, so look at the clock before each press.
    for (let i = 0; current() && goal - this.elapsed() >= jump.on / 2; i++) {
      if (total !== null && this.elapsed() + jump.on > total - END_MS) break;
      await this.press(session, 1, i > 0);
      await delay(REPEAT_MS);
    }
    if (this.resume && current()) await this.switchTo(session, true);
  }

  /** Winds a song from its start to its end and counts the presses, then times what is left after a known number of them. */
  private async findJump(session: PianoSession, current: () => boolean, total: number): Promise<{ on: number; back: number } | null> {
    const irregular = 'Keys could not measure the jumps. Try again with another song.';
    await this.toStart(session);
    await this.switchTo(session, true);
    const from = this.since ?? Date.now();
    let presses = 0;
    let end: number | null = null;
    while (end === null) {
      if (!current()) return null;
      if (Date.now() - from > WIND_LIMIT_MS) throw this.lost(irregular);
      await this.press(session, 1, presses > 0);
      presses++;
      await delay(REPEAT_MS);
      end = await this.ended(session);
    }
    this.measured.length = 0;
    this.measured.push(`${presses} presses on to the end of ${total} ms, in ${end - from} ms`);
    // The song also played by itself meanwhile, and the last press went past its end.
    const rough = (total - (end - from)) / presses;
    const most = (rough * presses) / (presses - 1);
    // Close to the end, so that there is little to wait for, but never past it.
    const on = Math.floor(total / most) - Math.max(1, Math.ceil(2000 / rough));
    if (presses < 4 || !(rough > 0) || on < 2) throw new Error(irregular);

    const left = await this.timeRest(session, current, on, 0, total - on * rough + 5000);
    if (left === null) return null;
    const forward = (total - left) / on;
    if (forward < rough * 0.7 || forward > rough * 1.6) throw new Error(irregular);

    const backs = Math.min(on, Math.max(1, Math.ceil(3000 / forward)));
    const longer = await this.timeRest(session, current, on, backs, left + backs * forward * 3 + 5000);
    if (longer === null) return null;
    const back = (longer - left) / backs;
    if (back < forward * 0.3 || back > forward * 3) throw new Error(irregular);
    // Most likely the same both ways, and the way forward is measured over far more jumps.
    return { on: forward, back: Math.abs(back - forward) <= Math.max(forward * 0.1, 300 / backs) ? forward : back };
  }

  /** From the start, so many jumps on and back: how long the song then still plays, in ms. */
  private async timeRest(session: PianoSession, current: () => boolean, on: number, back: number, limit: number): Promise<number | null> {
    await this.toStart(session);
    await this.pressTimes(session, current, 1, on);
    await this.pressTimes(session, current, -1, back);
    if (!current()) return null;
    await this.switchTo(session, true);
    const from = this.since ?? Date.now();
    for (;;) {
      const end = await this.ended(session);
      if (end !== null) {
        this.measured.push(`${on} on and ${back} back from the start: ${end - from} ms left`);
        return end - from;
      }
      if (!current()) return null;
      if (Date.now() - from > limit) throw this.lost('Keys could not measure the jumps. Try again with another song.');
      await delay(REPEAT_MS);
    }
  }

  /** When the song was first seen silent, or null while it plays. Asked twice, in case a jump silences it for a moment. */
  private async ended(session: PianoSession): Promise<number | null> {
    const at = Date.now();
    if (await this.ask(session)) return null;
    await delay(LOOK_MS);
    return (await this.ask(session)) ? null : at;
  }

  /** No end where there should have been one: the piano may have gone on to another song. */
  private lost(message: string): Error {
    this.sure = false;
    return new Error(message);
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
    this.store.set(KEY, JSON.stringify({ titles: this.titles, lengths: this.lengths, at: this.at, jump: this.jump }));
    this.changes.emit();
  }
}
