const NAMES = ['C', 'C♯', 'D', 'E♭', 'E', 'F', 'F♯', 'G', 'A♭', 'A', 'B♭', 'B'];
/** Shapes as intervals from the root, the commonest first. Some leave out the fifth, as hands often do. */
const SHAPES: [string, number[]][] = [
  ['', [0, 4, 7]], ['m', [0, 3, 7]], ['7', [0, 4, 7, 10]], ['maj7', [0, 4, 7, 11]], ['m7', [0, 3, 7, 10]],
  ['sus4', [0, 5, 7]], ['sus2', [0, 2, 7]], ['dim', [0, 3, 6]], ['aug', [0, 4, 8]],
  ['6', [0, 4, 7, 9]], ['m6', [0, 3, 7, 9]], ['m7♭5', [0, 3, 6, 10]], ['dim7', [0, 3, 6, 9]],
  ['add9', [0, 2, 4, 7]], ['madd9', [0, 2, 3, 7]], ['7sus4', [0, 5, 7, 10]], ['mMaj7', [0, 3, 7, 11]],
  ['9', [0, 2, 4, 7, 10]], ['maj9', [0, 2, 4, 7, 11]], ['m9', [0, 2, 3, 7, 10]],
  ['7', [0, 4, 10]], ['maj7', [0, 4, 11]], ['m7', [0, 3, 10]], ['5', [0, 7]],
];

/** The chord the held keys make, like "Am7" or "C/G"; one note gives its name; null if nothing or no chord. */
export function chordName(notes: Iterable<number>): string | null {
  const list = [...notes].sort((a, b) => a - b);
  if (list.length === 0) return null;
  const bass = list[0] % 12;
  const classes = new Set(list.map((n) => n % 12));
  if (classes.size === 1) return NAMES[bass];
  // The lowest note is the likeliest root; any other makes a slash chord.
  for (const root of [bass, ...[...classes].filter((c) => c !== bass)]) {
    for (const [quality, shape] of SHAPES) {
      if (shape.length === classes.size && shape.every((i) => classes.has((root + i) % 12))) {
        return NAMES[root] + quality + (root === bass ? '' : `/${NAMES[bass]}`);
      }
    }
  }
  return null;
}
