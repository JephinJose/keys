import type { ParamValues } from '../piano/recall';
import type { ExpandedSetup } from './expanded';
import { encodeParam, type ParamName, type ParamValue } from '../protocol/params';

/** Everything a panel preset can set. A field that is absent means "leave as is". */
export const PRESET_FIELDS = [
  'keyboardMode', 'tone', 'splitLeftTone', 'dualTone2',
  'splitPoint', 'splitLeftShift', 'splitBalance', 'dualTone2Shift', 'dualBalance', 'twinMode',
  'ambience', 'brilliance', 'keyTouch', 'transpose', 'masterVolume', 'masterTuning',
  'metronomeTempo', 'metronomeBeat',
] as const satisfies readonly ParamName[];
export type PresetField = (typeof PRESET_FIELDS)[number];
export type PresetValues = { [N in PresetField]?: ParamValue<N> };

export const COLORS = ['gray', 'red', 'orange', 'yellow', 'green', 'teal', 'blue', 'purple', 'pink'] as const;
export type PresetColor = (typeof COLORS)[number];

export interface Preset {
  id: string;
  name: string;
  color: PresetColor;
  songKey: string;
  notes: string;
  values: PresetValues;
  /** Set for a preset that plays hidden sounds through the app. Of `values`, only the transpose counts then. */
  expanded: ExpandedSetup | null;
  createdAt: number;
  updatedAt: number;
  lastUsedAt: number | null;
}

/** A preset on its way to the piano. */
export interface Outgoing extends Preset {
  /** One of the piano's own sounds, played by its hidden twin. The panel is set as well, for when the keys go back. */
  twin?: boolean;
}

export const MODE = { single: 0, split: 1, dual: 2, twin: 3 } as const;

/** Fields that only matter in one keyboard mode. */
const ONLY_IN: Partial<Record<PresetField, number>> = {
  splitLeftTone: MODE.split, splitPoint: MODE.split, splitLeftShift: MODE.split, splitBalance: MODE.split,
  dualTone2: MODE.dual, dualTone2Shift: MODE.dual, dualBalance: MODE.dual,
  twinMode: MODE.twin,
};

/** With no mode chosen, every field matters: the piano may be in any mode. */
export const isRelevant = (field: PresetField, mode: number | undefined): boolean =>
  mode === undefined || ONLY_IN[field] === undefined || ONLY_IN[field] === mode;

/** What a recall sends: settings for other keyboard modes are kept in the preset but not sent. */
export function valuesToSend({ values, expanded, twin }: Pick<Outgoing, 'values' | 'expanded' | 'twin'>): PresetValues {
  // The app does the splitting and transposing, so the piano must send plain notes on one channel.
  const plain = { keyboardMode: MODE.single, transpose: 0 };
  if (twin) return { ...pickFields(values, (f) => isRelevant(f, MODE.single)), ...plain };
  if (expanded) return plain;
  return pickFields(values, (f) => isRelevant(f, values.keyboardMode));
}

/** The player's own choices. A capture leaves these out unless the preset already had them. */
const PERSONAL: PresetField[] = ['masterVolume', 'masterTuning', 'keyTouch', 'transpose'];

export function captureValues(live: ParamValues, previous: PresetValues = {}): PresetValues {
  return pickFields(live as PresetValues, (f) =>
    isRelevant(f, live.keyboardMode) && (!PERSONAL.includes(f) || previous[f] !== undefined));
}

/** Keeps only known fields with values the piano accepts. */
function pickFields(values: PresetValues, keep: (field: PresetField) => boolean): PresetValues {
  const out: Record<string, unknown> = {};
  for (const f of PRESET_FIELDS) if (keep(f) && isValid(f, values[f])) out[f] = values[f];
  return out as PresetValues;
}

export function isValid(field: PresetField, value: unknown): boolean {
  if (value === undefined || value === null) return false;
  try {
    encodeParam(field, value as never);
    return true;
  } catch {
    return false;
  }
}

/** Clean up values from a file or an older version. */
export const sanitizeValues = (values: unknown): PresetValues =>
  typeof values === 'object' && values !== null ? pickFields(values as PresetValues, () => true) : {};

export const newId = (): string =>
  // randomUUID needs a secure context; the fallback covers plain http during development.
  globalThis.crypto?.randomUUID?.() ?? `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 12)}`;

export function createPreset(
  name: string,
  values: PresetValues,
  now = Date.now(),
  expanded: ExpandedSetup | null = null,
): Preset {
  return {
    id: newId(), name, color: 'gray', songKey: '', notes: '', values, expanded, createdAt: now, updatedAt: now, lastUsedAt: null,
  };
}

/**
 * The piano's first grand, always at hand: the first pad of every bank and the sound
 * when nothing else is chosen. Not stored, so it cannot be changed, deleted or moved.
 */
export const GRAND_ID = 'grand-piano';
export const GRAND: Preset = {
  id: GRAND_ID, name: 'Grand Piano', color: 'gray', songKey: '', notes: '',
  values: { keyboardMode: MODE.single, tone: { category: 0, index: 0 } }, expanded: null, createdAt: 0, updatedAt: 0, lastUsedAt: null,
};
