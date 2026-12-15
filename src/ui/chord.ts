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

// Krumhansl–Kessler key profiles: how much each step of the scale belongs to a major or minor key.
const MAJOR = [6.35, 2.23, 3.48, 2.33, 4.38, 4.09, 2.52, 5.19, 2.39, 3.66, 2.29, 2.88];
const MINOR = [6.33, 2.68, 3.52, 5.38, 2.6, 3.53, 2.54, 4.75, 3.98, 2.69, 3.34, 3.17];

/** Guesses the key from the notes played lately; older notes count less and less. */
export class KeyGuess {
  private weights = new Array<number>(12).fill(0);
  private notes = 0;

  add(note: number): void {
    this.weights = this.weights.map((w) => w * 0.97);
    this.weights[note % 12] += 1;
    this.notes++;
  }

  /** Like "G" or "Em"; null until there is enough to go on. */
  get name(): string | null {
    if (this.notes < 8) return null;
    const mean = (xs: number[]) => xs.reduce((a, b) => a + b, 0) / xs.length;
    const fit = (profile: number[], root: number) => {
      const w = this.weights, mw = mean(w), mp = mean(profile);
      let num = 0, dw = 0, dp = 0;
      for (let i = 0; i < 12; i++) {
        const a = w[(root + i) % 12] - mw, b = profile[i] - mp;
        num += a * b; dw += a * a; dp += b * b;
      }
      return num / Math.sqrt(dw * dp || 1);
    };
    let best = { score: -Infinity, name: '' };
    for (let root = 0; root < 12; root++) {
      for (const [profile, suffix] of [[MAJOR, ''], [MINOR, 'm']] as const) {
        const score = fit(profile as number[], root);
        if (score > best.score) best = { score, name: NAMES[root] + suffix };
      }
    }
    return best.name;
  }
}
