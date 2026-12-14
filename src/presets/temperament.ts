/**
 * Cents away from equal temperament for the twelve notes, starting at the key note.
 * "Just" and "Arabic" are the tables in Roland's FP-30 MIDI Implementation, page 19.
 * The others are the usual historical tunings, rounded to whole cents.
 */
export const TEMPERAMENTS = {
  equal: { name: 'Equal', cents: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0] },
  just: { name: 'Just', cents: [0, -8, 4, 16, -14, -2, -10, 2, 14, -16, 14, -12] },
  pythagorean: { name: 'Pythagorean', cents: [0, 14, 4, -6, 8, -2, 12, 2, 16, 6, -4, 10] },
  meantone: { name: 'Meantone', cents: [0, -24, -7, 10, -14, 3, -21, -3, -27, -10, 7, -17] },
  werckmeister: { name: 'Werckmeister III', cents: [0, -10, -8, -6, -10, -2, -12, -4, -8, -12, -4, -8] },
  kirnberger: { name: 'Kirnberger III', cents: [0, -10, -7, -6, -14, -2, -10, -3, -8, -10, -4, -12] },
  arabic: { name: 'Arabic', cents: [-6, 45, -2, -12, -51, -8, 43, -4, 47, 0, -10, -49] },
} as const satisfies Record<string, { name: string; cents: readonly number[] }>;
export type TemperamentName = keyof typeof TEMPERAMENTS;
export const TEMPERAMENT_NAMES = Object.keys(TEMPERAMENTS) as TemperamentName[];

export interface Temperament {
  type: TemperamentName;
  /** The key on the keyboard, 0 is C. */
  key: number;
}

/** Cents for C to B. The key is the one under the fingers, so transposing moves the tuning along. */
export function centsFor(temperament: Temperament | undefined, transpose: number): number[] {
  const { cents } = TEMPERAMENTS[temperament?.type ?? 'equal'];
  const root = (temperament?.key ?? 0) + transpose;
  return Array.from({ length: 12 }, (_, note) => cents[(((note - root) % 12) + 12) % 12]);
}
