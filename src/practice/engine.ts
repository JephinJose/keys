import { secondsAt, songLength, type Difficulty, type Hand, type Song, type SongNote } from './song';

/**
 * The practice clock and its scoring, as plain TypeScript: the screen calls `tick` once a frame and
 * `press` for each key, and draws what it finds here. Times are song seconds at full tempo.
 */

export type Hands = Hand | 'both';
export type Mode = 'wait' | 'play';
export type Verdict = 'pending' | 'hit' | 'early' | 'late' | 'miss' | 'skip';

export interface Options {
  hands: Hands;
  mode: Mode;
  /** 0.25..1 */
  tempo: number;
  difficulty: Difficulty;
  /** Section to repeat, in bars (first bar is 0), end not included. */
  loop: [number, number] | null;
}

export interface Cue { midi: number; on: boolean }

export interface Target extends SongNote {
  /** Song seconds. */
  t: number;
  end: number;
  mine: boolean;
  verdict: Verdict;
  /** Press minus target, in real milliseconds. */
  offsetMs: number | null;
}

/** A good hit lands within this, in real ms. Up to twice as far still counts, as early or late. */
export const WINDOW_MS: Record<Difficulty, number> = { Easy: 200, Medium: 140, Hard: 90 };
const LEAD_S = 1.5;

export class Practice {
  readonly targets: Target[];
  /** Song seconds. Starts a little before the first note so there is time to get ready. */
  time: number;
  playing = false;
  waiting = false;
  wrong = 0;
  readonly wrongBars = new Map<number, number>();
  readonly end: number;
  private readonly start: number;
  private last: number | null = null;
  private readonly sounding = new Set<Target>();
  private playedMs = 0;

  constructor(readonly song: Song, readonly options: Options) {
    this.targets = song.notes.map((n) => ({
      ...n, t: secondsAt(song, n.beat), end: secondsAt(song, n.beat + n.beats),
      mine: options.hands === 'both' || options.hands === n.hand, verdict: 'pending', offsetMs: null,
    }));
    this.end = secondsAt(song, songLength(song));
    this.start = options.loop ? this.barTime(options.loop[0]) : 0;
    for (const n of this.targets) if (!this.inRange(n)) n.verdict = 'skip';
    this.time = this.start - LEAD_S;
  }

  barTime(bar: number): number { return secondsAt(this.song, bar * this.song.beatsPerBar); }
  barAt(t: number): number { return Math.floor((t * this.song.bpm) / 60 / this.song.beatsPerBar + 1e-9); }
  get bars(): number { return Math.ceil(songLength(this.song) / this.song.beatsPerBar - 1e-9); }
  get finished(): boolean { return !this.options.loop && this.time >= this.end; }
  get practicedS(): number { return this.playedMs / 1000; }
  private get window(): number { return (WINDOW_MS[this.options.difficulty] / 1000) * this.options.tempo; }
  private get loopEnd(): number { return this.options.loop ? Math.min(this.end, this.barTime(this.options.loop[1])) : this.end; }

  play(now: number): void { this.playing = true; this.last = now; }

  /** Returns the cues to send: notes off for everything sounding. */
  pause(): Cue[] {
    this.playing = false;
    this.last = null;
    return this.silence();
  }

  /** Jump to a song time. Notes from there on are scored again; those skipped over are left out. */
  seek(t: number): Cue[] {
    this.time = Math.max(this.start - LEAD_S, Math.min(t, this.end));
    for (const n of this.targets) {
      if (!this.inRange(n)) n.verdict = 'skip';
      else if (n.t >= this.time - 1e-6) { n.verdict = 'pending'; n.offsetMs = null; }
      else if (n.verdict === 'pending') n.verdict = 'skip';
    }
    this.waiting = false;
    return this.silence();
  }

  restart(): Cue[] {
    this.wrong = 0;
    this.wrongBars.clear();
    return this.seek(this.start - LEAD_S);
  }

  /** Moves the clock to `now` (ms) and returns the notes the other hand plays meanwhile. */
  tick(now: number): Cue[] {
    if (!this.playing || this.last === null) return [];
    const realMs = Math.min(now - this.last, 250); // a hidden tab must not jump the song ahead
    this.last = now;
    if (realMs <= 0) return [];
    const before = this.time;
    let next = before + (realMs / 1000) * this.options.tempo;
    const win = this.window;

    if (this.options.mode === 'wait') {
      const due = this.targets.find((n) => n.mine && n.verdict === 'pending' && n.t < next + 1e-9);
      if (due && !this.chordDone(due.t)) { next = Math.min(next, due.t); this.waiting = true; }
      else this.waiting = false;
    } else {
      for (const n of this.targets) if (n.mine && n.verdict === 'pending' && n.t + 2 * win < next) n.verdict = 'miss';
    }
    if (!this.waiting) this.playedMs += realMs;
    this.time = next;

    const cues: Cue[] = [];
    for (const n of this.sounding) if (n.end <= next) { cues.push({ midi: n.midi, on: false }); this.sounding.delete(n); }
    for (const n of this.targets) {
      if (!n.mine && n.t >= before && n.t < next && n.end > next) { cues.push({ midi: n.midi, on: true }); this.sounding.add(n); }
    }
    if (next >= this.loopEnd) {
      if (this.options.loop) return [...cues, ...this.seek(this.start)];
      this.playing = false;
      return [...cues, ...this.silence()];
    }
    return cues;
  }

  /** A key went down. */
  press(midi: number): Verdict | 'wrong' {
    const win = this.window;
    // Waiting for you, a note may also come up to a beat ahead of the line.
    const ahead = this.options.mode === 'wait' ? Math.max(2 * win, 60 / this.song.bpm) : 2 * win;
    const candidates = this.targets.filter((n) => n.mine && n.verdict === 'pending' && n.midi === midi && n.t - this.time <= ahead && this.time - n.t <= 2 * win);
    const n = candidates.sort((a, b) => Math.abs(a.t - this.time) - Math.abs(b.t - this.time))[0];
    if (!n) {
      // Waiting at a chord: pressing a note of it again, or one of its notes, is not wrong.
      if (this.options.mode === 'wait' && this.targets.some((x) => x.mine && x.midi === midi && Math.abs(x.t - this.time) <= 2 * win)) return 'hit';
      this.wrong++;
      const bar = this.barAt(Math.max(0, this.time));
      this.wrongBars.set(bar, (this.wrongBars.get(bar) ?? 0) + 1);
      return 'wrong';
    }
    const dt = this.time - n.t;
    n.offsetMs = this.waiting ? 0 : Math.round((dt / this.options.tempo) * 1000);
    n.verdict = this.waiting || Math.abs(dt) <= win ? 'hit' : dt < 0 ? 'early' : 'late';
    return n.verdict;
  }

  private inRange(n: Target): boolean { return n.t >= this.start - 1e-6 && n.t < this.loopEnd - 1e-6; }

  private chordDone(t: number): boolean {
    return this.targets.every((n) => !n.mine || Math.abs(n.t - t) > 1e-6 || n.verdict !== 'pending');
  }

  private silence(): Cue[] {
    const cues = [...this.sounding].map((n) => ({ midi: n.midi, on: false }));
    this.sounding.clear();
    return cues;
  }
}

export interface Summary {
  accuracy: number;
  counts: Record<Exclude<Verdict, 'pending' | 'skip'>, number> & { wrong: number };
  /** Average press minus target, ms: below 0 is early. */
  meanOffsetMs: number;
  /** Bar numbers from 1, the hardest first. */
  hardestBars: number[];
  /** Per hand: share of notes hit or nearly. */
  hands: Partial<Record<Hand, number>>;
}

export function summarize(p: Practice): Summary {
  const counts = { hit: 0, early: 0, late: 0, miss: 0, wrong: p.wrong };
  const trouble = new Map(p.wrongBars);
  const perHand: Record<Hand, [number, number]> = { L: [0, 0], R: [0, 0] };
  let offsets = 0;
  let timed = 0;
  for (const n of p.targets) {
    if (!n.mine || n.verdict === 'skip' || (n.verdict === 'pending' && n.t > p.time)) continue;
    const v = n.verdict === 'pending' ? 'miss' : n.verdict;
    counts[v]++;
    perHand[n.hand][1]++;
    if (v !== 'miss') perHand[n.hand][0]++;
    if (v !== 'hit') trouble.set(p.barAt(n.t), (trouble.get(p.barAt(n.t)) ?? 0) + 1);
    if (n.offsetMs !== null && p.options.mode === 'play') { offsets += n.offsetMs; timed++; }
  }
  const total = counts.hit + counts.early + counts.late + counts.miss;
  const score = counts.hit + 0.5 * (counts.early + counts.late);
  const hands: Summary['hands'] = {};
  for (const h of ['L', 'R'] as const) if (perHand[h][1]) hands[h] = perHand[h][0] / perHand[h][1];
  return {
    accuracy: total + counts.wrong ? Math.round((100 * score) / (total + 0.5 * counts.wrong)) : 0,
    counts,
    meanOffsetMs: timed ? Math.round(offsets / timed) : 0,
    hardestBars: [...trouble].filter(([, c]) => c > 0).sort((a, b) => b[1] - a[1] || a[0] - b[0]).slice(0, 3).map(([bar]) => bar + 1),
    hands,
  };
}

/** Two or three short tips from the numbers. Worked out here, so nothing leaves the device. */
export function coach(s: Summary, o: Pick<Options, 'tempo' | 'mode'>): string[] {
  const tips: string[] = [];
  if (s.hardestBars.length) {
    const bars = s.hardestBars.length > 1 ? `bars ${s.hardestBars.slice(0, -1).join(', ')} and ${s.hardestBars.at(-1)}` : `bar ${s.hardestBars[0]}`;
    const one = s.hardestBars.length === 1;
    tips.push(`Most slips were in ${bars}. Loop ${one ? 'it' : 'them'} at ${Math.max(25, Math.round(o.tempo * 100) - 20)}% until ${one ? 'it feels' : 'they feel'} easy.`);
  }
  if (o.mode === 'play' && Math.abs(s.meanOffsetMs) >= 40) {
    tips.push(s.meanOffsetMs < 0
      ? `You play about ${-s.meanOffsetMs} ms ahead of the beat. Turn on the metronome and let each note land with the click.`
      : `You play about ${s.meanOffsetMs} ms behind the beat. Look one note ahead so your fingers are ready.`);
  }
  const { L, R } = s.hands;
  if (L !== undefined && R !== undefined && Math.abs(L - R) >= 0.15) {
    tips.push(`Your ${L < R ? 'left' : 'right'} hand caught fewer notes. Practise it alone for a few rounds.`);
  }
  if (s.counts.wrong > s.counts.hit / 4) tips.push('Many extra notes: slow down and aim for clean keys over speed.');
  if (s.accuracy >= 90 && tips.length < 2) {
    tips.push(o.tempo < 1 ? `${s.accuracy}% is solid. Try ${Math.min(100, Math.round(o.tempo * 100) + 10)}% tempo next.` : o.mode === 'wait' ? 'Ready for Play along mode.' : 'Great run. Try the other hand on its own, or a harder song.');
  }
  if (!tips.length) tips.push('Keep going: one slow, clean round beats three rushed ones.');
  return tips.slice(0, 3);
}
