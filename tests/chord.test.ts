import { describe, expect, it } from 'vitest';
import { chordName } from '../src/ui/chord';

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
