import { describe, expect, it } from 'vitest';
import { coach, Practice, summarize, type Options } from '../src/practice/engine';
import { Progress } from '../src/practice/progress';
import { parseHand, parseMidiFile, pitch, sortNotes, type Song } from '../src/practice/song';
import { SONGS } from '../src/practice/songs';
import type { KeyValueStore } from '../src/util/storage';

// 60 bpm: one beat is one second.
const song = (right: string, left = 'r:1'): Song => ({
  id: 't', title: 't', composer: '', difficulty: 'Easy', bpm: 60, beatsPerBar: 2,
  notes: sortNotes([...parseHand(right, 'R'), ...parseHand(left, 'L')]),
});
const opts = (o: Partial<Options> = {}): Options => ({ hands: 'R', mode: 'play', tempo: 1, difficulty: 'Medium', loop: null, ...o });
let clock = 0;
/** Starts the clock and moves it to song time `t` in steps of a frame. */
const runTo = (p: Practice, t: number) => {
  if (!p.playing) p.play(clock);
  const cues = [];
  for (let i = 0; i < 1000 && p.time < t - 1e-9 && p.playing; i++) cues.push(...p.tick((clock += Math.max(1, Math.min(16, ((t - p.time) * 1000) / p.options.tempo)))));
  return cues;
};

describe('song text', () => {
  it('reads pitches, chords, rests and carried lengths', () => {
    expect(pitch('C4')).toBe(60);
    expect(pitch('F#3')).toBe(54);
    expect(pitch('Bb2')).toBe(46);
    const n = parseHand('C4+E4:2 r:1 G4 A4:0.5', 'R');
    expect(n.map((x) => [x.midi, x.beat, x.beats])).toEqual([[60, 0, 2], [64, 0, 2], [67, 3, 1], [69, 4, 0.5]]);
    expect(() => parseHand('H4', 'R')).toThrow();
  });

  it('ships songs whose hands line up', () => {
    for (const s of SONGS) {
      const end = (h: string) => Math.max(...s.notes.filter((n) => n.hand === h).map((n) => n.beat + n.beats));
      expect(end('L'), s.id).toBe(end('R'));
    }
  });
});

describe('midi files', () => {
  it('reads notes, tempo and tracks as hands', () => {
    const track = (events: number[]) => [0x4d, 0x54, 0x72, 0x6b, 0, 0, 0, events.length, ...events];
    const file = Uint8Array.from([
      0x4d, 0x54, 0x68, 0x64, 0, 0, 0, 6, 0, 1, 0, 2, 0, 96,
      ...track([0, 0xff, 0x51, 3, 0x0f, 0x42, 0x40, 0, 0x90, 60, 100, 96, 0x80, 60, 0, 0, 0xff, 0x2f, 0]),
      ...track([48, 0x90, 48, 90, 48, 48, 0, 0, 0xff, 0x2f, 0]), // running status, note-on velocity 0 as off
    ]);
    const s = parseMidiFile(file, 'x');
    expect(s.bpm).toBe(60);
    expect(s.notes).toEqual([
      { midi: 60, beat: 0, beats: 1, hand: 'R' },
      { midi: 48, beat: 0.5, beats: 0.5, hand: 'L' },
    ].sort((a, b) => a.beat - b.beat));
  });
});

describe('play along', () => {
  it('scores hits, early, late, misses and wrong notes', () => {
    const p = new Practice(song('C4 D4 E4 F4 G4'), opts());
    runTo(p, 0); expect(p.press(60)).toBe('hit');
    runTo(p, 0.8); expect(p.press(62)).toBe('early'); // 200 ms early, window 140
    runTo(p, 2.2); expect(p.press(64)).toBe('late');
    runTo(p, 3.5); expect(p.press(30)).toBe('wrong');
    runTo(p, 5);
    const s = summarize(p);
    expect(s.counts).toEqual({ hit: 1, early: 1, late: 1, miss: 2, wrong: 1 });
    expect(s.accuracy).toBe(Math.round((100 * 2) / 5.5));
    expect(s.hardestBars[0]).toBe(2); // bar 2 (beats 2–3): one late, one miss, one wrong
    expect(p.playing).toBe(false);
  });

  it('plays the other hand as cues, and stops them on pause', () => {
    const p = new Practice(song('C4:4', 'C3:1 E3:2'), opts());
    const cues = runTo(p, 1.5);
    expect(cues).toEqual([{ midi: 48, on: true }, { midi: 48, on: false }, { midi: 52, on: true }]);
    expect(p.pause()).toEqual([{ midi: 52, on: false }]);
  });

  it('runs slower at a lower tempo, with a wider window in song time', () => {
    const p = new Practice(song('C4 D4'), opts({ tempo: 0.5 }));
    runTo(p, 0.95);
    expect(p.press(62)).toBe('hit'); // 50 ms of song is 100 ms real
  });
});

describe('wait mode', () => {
  it('holds at each chord until all of its notes are played', () => {
    const p = new Practice(song('C4+E4 G4'), opts({ mode: 'wait', hands: 'both' }));
    runTo(p, 0.5);
    expect(p.waiting).toBe(true);
    expect(p.time).toBe(0);
    p.press(60);
    p.tick((clock += 500));
    expect(p.time).toBe(0);
    expect(p.press(64)).toBe('hit');
    p.tick((clock += 16));
    expect(p.waiting).toBe(false);
    expect(p.time).toBeGreaterThan(0);
  });

  it('takes the next note up to a beat early, as early', () => {
    const p = new Practice(song('C4 D4'), opts({ mode: 'wait' }));
    runTo(p, 0.5);
    p.press(60);
    p.tick((clock += 16));
    expect(p.press(62)).toBe('early');
    expect(p.press(30)).toBe('wrong');
  });
});

describe('loop and seek', () => {
  it('loops a bar range and rescoring starts again', () => {
    const p = new Practice(song('C4 D4 E4 F4 G4 A4'), opts({ loop: [1, 2] }));
    expect(p.time).toBeLessThan(2);
    runTo(p, 2); p.press(64);
    runTo(p, 3.99);
    p.tick((clock += 100)); // passes the loop end
    expect(p.time).toBe(2);
    expect(p.targets[2].verdict).toBe('pending');
    expect(p.targets[0].verdict).toBe('skip');
  });
});

describe('coach and progress', () => {
  it('gives specific tips', () => {
    const tips = coach({ accuracy: 60, counts: { hit: 6, early: 2, late: 0, miss: 2, wrong: 3 }, meanOffsetMs: -80, hardestBars: [3, 5], hands: { L: 0.5, R: 0.9 } }, { tempo: 0.8, mode: 'play' });
    expect(tips).toHaveLength(3);
    expect(tips[0]).toContain('bars 3 and 5');
    expect(tips[0]).toContain('60%');
    expect(tips[1]).toContain('ahead');
    expect(tips[2]).toContain('left hand');
  });

  it('keeps sessions, best scores, streak and minutes', () => {
    const data = new Map<string, string>();
    const store: KeyValueStore = { get: (k) => data.get(k) ?? null, set: (k, v) => void data.set(k, v) };
    const progress = new Progress(store);
    const now = new Date(2026, 5, 10, 12).getTime();
    const rec = (daysAgo: number, accuracy: number) => progress.add({ songId: 'ode', hands: 'R', mode: 'wait', tempoPct: 80, accuracy, durationS: 120, at: now - daysAgo * 86_400_000 });
    rec(0, 70); rec(1, 90); rec(2, 50); rec(9, 99);
    expect(progress.best('ode')).toBe(99);
    expect(progress.streak(now)).toBe(3);
    expect(progress.minutesThisWeek(now)).toBe(6);
    progress.toggleFavorite('ode');
    expect(progress.favorites.has('ode')).toBe(true);
    data.set('keys.practice.sessions', '{broken');
    expect(progress.sessions).toEqual([]);
  });
});
