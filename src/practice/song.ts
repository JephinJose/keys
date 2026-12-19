/** Songs for practice: notes in beats, and the parsers that make them. No DOM, no React. */

export type Hand = 'L' | 'R';
export type Difficulty = 'Easy' | 'Medium' | 'Hard';

export interface SongNote {
  midi: number;
  /** Start and length in beats. */
  beat: number;
  beats: number;
  hand: Hand;
}

export interface Song {
  id: string;
  title: string;
  composer: string;
  difficulty: Difficulty;
  bpm: number;
  beatsPerBar: number;
  /** Sorted by beat, then pitch. */
  notes: SongNote[];
}

const STEPS: Record<string, number> = { C: 0, D: 2, E: 4, F: 5, G: 7, A: 9, B: 11 };

/** "C4" → 60, "F#3" → 54, "Bb2" → 46. */
export function pitch(name: string): number {
  const m = /^([A-G])(#|b)?(-?\d)$/.exec(name);
  if (!m) throw new Error(`Not a note: ${name}`);
  return 12 * (Number(m[3]) + 1) + STEPS[m[1]] + (m[2] === '#' ? 1 : m[2] === 'b' ? -1 : 0);
}

/**
 * One hand as text: tokens like `E4:1`, chords `C3+E3+G3:2`, rests `r:0.5`.
 * A token without `:length` keeps the length before it.
 */
export function parseHand(text: string, hand: Hand): SongNote[] {
  const notes: SongNote[] = [];
  let beat = 0;
  let beats = 1;
  for (const token of text.trim().split(/\s+/)) {
    const [names, length] = token.split(':');
    if (length !== undefined) beats = Number(length);
    if (!(beats > 0)) throw new Error(`Bad length in ${token}`);
    if (names !== 'r') for (const n of names.split('+')) notes.push({ midi: pitch(n), beat, beats, hand });
    beat += beats;
  }
  return notes;
}

export const sortNotes = (notes: SongNote[]): SongNote[] =>
  notes.sort((a, b) => a.beat - b.beat || a.midi - b.midi);

/** Seconds from the start at full tempo. */
export const secondsAt = (song: Song, beat: number): number => (beat * 60) / song.bpm;

export const songLength = (song: Song): number =>
  song.notes.reduce((end, n) => Math.max(end, n.beat + n.beats), 0);

// ---- Standard MIDI files ----

interface RawNote { midi: number; tick: number; ticks: number; track: number }

/**
 * Reads a .mid file. The first two tracks with notes become right and left hand;
 * with one such track, notes below middle C go to the left hand.
 */
export function parseMidiFile(data: Uint8Array, title: string): Song {
  const view = new DataView(data.buffer, data.byteOffset, data.byteLength);
  const text = (at: number) => String.fromCharCode(...data.subarray(at, at + 4));
  if (text(0) !== 'MThd') throw new Error('Not a MIDI file');
  const tracks = view.getUint16(10);
  const division = view.getUint16(12);
  if (division & 0x8000) throw new Error('SMPTE timing is not supported');
  let at = 8 + view.getUint32(4);
  let tempo = 500000; // µs per beat until a tempo event says otherwise
  let meter = 4;
  const raw: RawNote[] = [];
  for (let t = 0; t < tracks && at + 8 <= data.length; t++) {
    const end = at + 8 + view.getUint32(at + 4);
    if (text(at) !== 'MTrk') { at = end; continue; }
    let p = at + 8;
    let tick = 0;
    let status = 0;
    const open = new Map<number, number>();
    const varLen = () => { let v = 0; let b; do { b = data[p++]; v = (v << 7) | (b & 0x7f); } while (b & 0x80 && p < end); return v; };
    const close = (midi: number) => {
      const start = open.get(midi);
      if (start === undefined) return;
      open.delete(midi);
      raw.push({ midi, tick: start, ticks: Math.max(1, tick - start), track: t });
    };
    while (p < end) {
      tick += varLen();
      if (data[p] & 0x80) status = data[p++];
      if (status === 0xff) {
        const type = data[p++];
        const len = varLen();
        if (type === 0x51 && tick === 0) tempo = (data[p] << 16) | (data[p + 1] << 8) | data[p + 2];
        if (type === 0x58 && tick === 0) meter = data[p];
        p += len;
      } else if (status === 0xf0 || status === 0xf7) {
        p += varLen();
      } else {
        const kind = status & 0xf0;
        const a = data[p++];
        const b = kind === 0xc0 || kind === 0xd0 ? 0 : data[p++];
        if (kind === 0x90 && b > 0) { close(a); open.set(a, tick); }
        else if (kind === 0x80 || kind === 0x90) close(a);
      }
    }
    for (const midi of [...open.keys()]) close(midi);
    at = end;
  }
  if (!raw.length) throw new Error('No notes in this file');
  const used = [...new Set(raw.map((n) => n.track))].sort((a, b) => a - b);
  const notes = raw.map((n): SongNote => ({
    midi: n.midi,
    beat: n.tick / division,
    beats: n.ticks / division,
    hand: used.length > 1 ? (n.track === used[0] ? 'R' : 'L') : n.midi < 60 ? 'L' : 'R',
  }));
  return {
    id: `file-${title}`, title, composer: 'Imported', difficulty: 'Medium',
    bpm: Math.round(60_000_000 / tempo), beatsPerBar: meter || 4, notes: sortNotes(notes),
  };
}
