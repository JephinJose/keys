import { familyOfSound, familyOfTone } from './family';
import { MAX_SHAPE, createLayer, createSetup, findSound, type ExpandedSetup, type Layer } from './expanded';
import { MODE, newId, type Preset, type PresetValues } from './preset';
import type { Tone } from '../protocol/tones';

/**
 * The hidden sound that is, or comes closest to, each of the FP-30's own sounds, in
 * the order of TONE_NAMES. Most share Roland's name. Where none does, it is our pick.
 */
const TWINS: readonly (readonly string[])[] = [
  ['1/0/68', '1/16/67', '2/8/66', '4/0/64', '7/0/67', '7/8/67'],
  ['5/16/67', '6/0/70', '5/24/65', '8/121/0', '12/0/0', '9/0/0', '99/0/68'],
  [
    '50/0/71', '50/121/0', '47/121/0', '19/0/70', '17/0/69', '20/0/66', '20/8/69',
    '22/121/0', '53/8/71', '55/0/65', '53/8/72', '53/121/0', '90/0/64', '25/121/0', '26/121/0',
    '50/0/71', '53/8/71', '53/8/72', '33/0/67', '33/0/66', '34/0/66',
    '55/0/65',
  ],
];
export const twinOf = (tone: Tone): string => TWINS[tone.category]?.[tone.index] ?? TWINS[0][0];

/** Organs have an even touch. */
export const layerFor = (sound: string): Layer => ({
  ...createLayer(newId(), sound), ...(familyOfSound(sound) === 'organ' && { curve: 'organ' as const }),
});

const BASS: Tone = { category: 2, index: 18 };
const STRINGS: Tone = { category: 2, index: 0 };
const DEFAULT_SPLIT = 54;

/** The same set-up with hidden sounds, as close as it gets. `main` replaces the main sound. */
export function toHidden(values: PresetValues, main?: string): ExpandedSetup {
  const { keyboardMode: mode, brilliance = 0, ambience = 2 } = values;
  // Full level: the piano's own sounds play at it, and a twin at the usual 100 sounds quieter.
  const layer = (sound: string, octave = 0): Layer => ({ ...layerFor(sound), octave, volume: 127, reverb: ambience * 20 });
  const right = [layer(main ?? twinOf(values.tone ?? { category: 0, index: 0 }))];
  if (mode === MODE.dual) right.push(layer(twinOf(values.dualTone2 ?? STRINGS), values.dualTone2Shift));
  return {
    ...createSetup(right),
    ...(mode === MODE.split && {
      split: values.splitPoint ?? DEFAULT_SPLIT,
      left: [layer(twinOf(values.splitLeftTone ?? BASS), values.splitLeftShift)],
    }),
    ...(brilliance !== 0 && { brightness: brilliance * 20 }),
  };
}

/** Back to one of the FP-30's own sounds. Those come alone. */
export const toBuiltIn = ({ values }: Preset, setup: ExpandedSetup, tone: Tone): PresetValues => ({
  ...(values.transpose !== undefined && { transpose: values.transpose }),
  keyboardMode: MODE.single,
  tone,
  ambience: Math.min(4, Math.round((setup.right[0]?.reverb ?? 40) / 20)),
  brilliance: 0,
});

/**
 * Hidden pianos from dark to bright, judged by Roland's own names for them. The
 * FP-30's three grands are in it under their hidden twins.
 */
const BY_BRIGHTNESS = ['1/1/65', '1/4/64', '1/16/67', '1/0/68', '1/1/66', '2/8/66', '3/8/64', '1/2/66'];
const MIDDLE = BY_BRIGHTNESS.indexOf('1/0/68');

export interface PianoIdea {
  name: string;
  /** One of the FP-30's own sounds, which needs no cable. */
  tone: Tone | null;
  sound: string;
}
const OWN: Record<string, Tone> = Object.fromEntries([0, 1, 2].map((index) => [TWINS[0][index], { category: 0, index }]));

/** Other pianos to move to when the brightness control has run out. Nothing for other instruments. */
export function pianoIdeas({ values, expanded }: Pick<Preset, 'values' | 'expanded'>, direction: 'brighter' | 'mellower'): PianoIdea[] {
  const sound = expanded ? expanded.right[0]?.sound : values.tone && values.tone.category === 0 ? twinOf(values.tone) : undefined;
  if (!sound || findSound(sound)?.category !== 'Piano') return [];
  if (!expanded && familyOfTone(values.tone!) !== 'piano') return [];
  const at = BY_BRIGHTNESS.includes(sound) ? BY_BRIGHTNESS.indexOf(sound) : MIDDLE;
  const others = direction === 'brighter' ? BY_BRIGHTNESS.slice(at + 1) : BY_BRIGHTNESS.slice(0, at).reverse();
  return others.slice(0, 4).map((key) => ({
    sound: key,
    // Only a sound that plays alone can be one of the piano's own when hidden ones are in use.
    tone: OWN[key] && (!expanded || (expanded.split === null && expanded.right.length === 1)) ? OWN[key] : null,
    name: findSound(key)!.name.replace(/\(GP\d\)/, ''),
  }));
}

/** The preset with another main piano, at its natural brightness. */
export function withPiano(preset: Preset, idea: PianoIdea): Pick<Preset, 'values' | 'expanded'> {
  const { values, expanded } = preset;
  if (!expanded) {
    return idea.tone
      ? { values: { ...values, tone: idea.tone, brilliance: 0 }, expanded: null }
      : { values, expanded: toHidden({ ...values, brilliance: 0 }, idea.sound) };
  }
  if (idea.tone) return { values: toBuiltIn(preset, expanded, idea.tone), expanded: null };
  const { brightness: _, ...rest } = expanded;
  return { values, expanded: { ...rest, right: expanded.right.map((l, i) => (i === 0 ? { ...l, sound: idea.sound } : l)) } };
}

export const brighten = (setup: ExpandedSetup, by: number): ExpandedSetup => {
  const { brightness = 0, ...rest } = setup;
  const next = Math.max(-MAX_SHAPE, Math.min(MAX_SHAPE, brightness + by));
  return next === 0 ? rest : { ...rest, brightness: next };
};
