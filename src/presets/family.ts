import { findSound, mainLayer } from './expanded';
import { MODE, type Preset } from './preset';
import type { Tone } from '../protocol/tones';

/** Presets are grouped by the instrument they play like. */
export const FAMILIES = ['piano', 'organ', 'other'] as const;
export type Family = (typeof FAMILIES)[number];
export const FAMILY_NAMES: Record<Family, string> = { piano: 'Piano', organ: 'Organ', other: 'Other' };

/** Panel tones: all pianos, the three e-pianos and the clav; then the four organs. */
export function familyOfTone({ category, index }: Tone): Family {
  if (category === 0 || (category === 1 && index <= 3)) return 'piano';
  return category === 2 && index >= 3 && index <= 6 ? 'organ' : 'other';
}

export function familyOfSound(key: string): Family {
  const category = findSound(key)?.category ?? '';
  if (/organ/i.test(category)) return 'organ';
  return /piano|clav/i.test(category) ? 'piano' : 'other';
}

/** Decided by the main sound: the right hand in a split, the highest section in a multi-split, the first sound in a layer. */
export function familyOf({ values, expanded }: Pick<Preset, 'values' | 'expanded'>): Family {
  if (expanded) return familyOfSound(mainLayer(expanded)?.sound ?? '');
  if (values.tone) return familyOfTone(values.tone);
  return values.keyboardMode === MODE.twin ? 'piano' : 'other'; // twin only plays piano
}

/** Pianos, then organs, then the rest. Inside a family the player's own order is kept. */
export const byFamily = (presets: readonly Preset[]): Preset[] =>
  FAMILIES.flatMap((family) => presets.filter((p) => familyOf(p) === family));
