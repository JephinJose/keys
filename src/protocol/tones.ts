export interface Tone {
  category: number;
  index: number;
}

export const TONE_CATEGORIES = ['Piano', 'E-Piano', 'Other'] as const;

/** Panel tones; position in the list is the index the piano uses. */
export const TONE_NAMES: readonly (readonly string[])[] = [
  ['Grand Piano 1', 'Grand Piano 2', 'Grand Piano 3', 'Ragtime Piano', 'Harpsichord 1', 'Harpsichord 2'],
  ['E-Piano 1', 'E-Piano 2', 'E-Piano 3', 'Clav', 'Vibraphone', 'Celesta', 'Synth Bell'],
  [
    'Strings 1', 'Strings 2', 'Harp', 'Jazz Organ 1', 'Jazz Organ 2', 'Church Organ 1', 'Church Organ 2',
    'Accordion', 'Choir 1', 'Jazz Scat', 'Choir 2', 'Choir 3', 'Synth Pad', 'Nylon-str. Gt', 'Steel-str. Gt',
    'Decay Strings', 'Decay Choir', 'Decay Choir Pad', 'Acoustic Bass', 'A.Bass + Cymbal', 'Fingered Bass',
    'Thum Voice',
  ],
];

export const isKnownTone = (t: Tone): boolean => TONE_NAMES[t.category]?.[t.index] !== undefined;

export const toneName = (t: Tone): string =>
  TONE_NAMES[t.category]?.[t.index] ?? `Unknown tone ${t.category}/${t.index}`;

export const ALL_TONES: readonly Tone[] = TONE_NAMES.flatMap((names, category) =>
  names.map((_, index) => ({ category, index })),
);
