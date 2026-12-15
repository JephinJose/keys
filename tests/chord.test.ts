import { describe, expect, it } from 'vitest';
import { KeyGuess, chordName } from '../src/ui/chord';

describe('chordName', () => {
  it('names chords from held keys', () => {
    expect(chordName([])).toBeNull();
    expect(chordName([60])).toBe('C');
    expect(chordName([60, 64, 67])).toBe('C');
    expect(chordName([57, 60, 64, 67])).toBe('Am7');
    expect(chordName([55, 60, 64])).toBe('C/G');
    expect(chordName([62, 65, 69, 72])).toBe('Dm7');
    expect(chordName([43, 59, 62, 65])).toBe('G7');
    expect(chordName([60, 61, 62])).toBeNull();
  });
});

describe('KeyGuess', () => {
  it('finds the key of a scale and its chords', () => {
    const g = new KeyGuess();
    expect(g.name).toBeNull();
    for (const n of [67, 69, 71, 72, 74, 76, 78, 79, 60, 64, 67, 62, 66, 69, 67, 71, 74]) g.add(n); // G major
    expect(g.name).toBe('G');
    const a = new KeyGuess();
    for (const n of [57, 60, 64, 57, 59, 60, 62, 64, 65, 68, 69, 64, 57, 52, 56]) a.add(n); // A minor, raised 7th
    expect(a.name).toBe('Am');
  });
});
