import { findSound, sanitizeExpanded } from '../presets/expanded';
import { COLORS, newId, sanitizeValues, type Preset, type PresetColor } from '../presets/preset';

export const SCHEMA = 6;
export const MAX_FAVORITES = 12;
/** Banks are setlists with a size: six of six, so a bank fits a phone without scrolling. */
export const MAX_BANKS = 6;
export const BANK_SIZE = 6;

export interface SetlistItem {
  /** Own id, because a preset can appear more than once. */
  id: string;
  presetId: string;
}

export interface Setlist {
  id: string;
  name: string;
  items: SetlistItem[];
  createdAt: number;
  updatedAt: number;
}

export interface Library {
  schema: typeof SCHEMA;
  presets: Preset[];
  /** Items may point at a deleted preset until the next load, so that Undo brings them back. */
  setlists: Setlist[];
  currentSetlistId: string | null;
  /** Preset ids for the Stage grid, in order. */
  favorites: string[];
  /** Favourite hidden sounds, as sound keys. */
  favoriteSounds: string[];
}

export const emptyLibrary = (): Library => ({
  schema: SCHEMA, presets: [], setlists: [], currentSetlistId: null, favorites: [], favoriteSounds: [],
});

export class LibraryFormatError extends Error {}

/** Upgrades from older formats, keyed by the version they start from. */
const MIGRATIONS: Record<number, (old: Record<string, unknown>) => Record<string, unknown>> = {
  1: (old) => ({ ...old, schema: 2, setlists: [], currentSetlistId: null, favorites: [] }),
  2: (old) => ({ ...old, schema: 3, favoriteSounds: [] }),
  // Transpose became a setting of the whole keyboard. A saved 0 only meant that nobody had touched it.
  3: (old) => ({ ...old, schema: 4, presets: (old.presets as unknown[]).map(withoutPlainTranspose) }),
  // Presets may be multi-splits. An older Keys would drop their sections and sync that back, so it must not open them.
  4: (old) => ({ ...old, schema: 5 }),
  // The same for sections that follow the touch.
  5: (old) => ({ ...old, schema: 6 }),
};

const withoutPlainTranspose = (raw: unknown): unknown => {
  if (!isObject(raw) || !isObject(raw.values) || raw.values.transpose !== 0) return raw;
  const { transpose: _, ...values } = raw.values;
  return { ...raw, values };
};

const isObject = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);
const text = (v: unknown, max: number): string => (typeof v === 'string' ? v.slice(0, max) : '');
const time = (v: unknown): number | null => (typeof v === 'number' && Number.isFinite(v) && v >= 0 ? v : null);

/** Turns stored or imported data into a valid library, or throws LibraryFormatError. */
export function parseLibrary(input: unknown): Library {
  if (!isObject(input) || !Array.isArray(input.presets) || typeof input.schema !== 'number') {
    throw new LibraryFormatError('These are not Keys presets.');
  }
  let data = input;
  if ((data.schema as number) > SCHEMA) {
    throw new LibraryFormatError('These presets were made by a newer version of Keys. Update Keys first.');
  }
  while ((data.schema as number) < SCHEMA) {
    const migrate = MIGRATIONS[data.schema as number];
    if (!migrate) throw new LibraryFormatError('This preset format is not supported.');
    data = migrate(data);
  }
  const ids = new Set<string>();
  const presets: Preset[] = [];
  for (const raw of data.presets as unknown[]) {
    if (!isObject(raw)) throw new LibraryFormatError('These presets are damaged.');
    let id = text(raw.id, 100);
    if (!id || ids.has(id)) id = newId();
    ids.add(id);
    const createdAt = time(raw.createdAt) ?? 0;
    presets.push({
      id,
      name: text(raw.name, 200) || 'Untitled',
      color: COLORS.includes(raw.color as PresetColor) ? (raw.color as PresetColor) : 'gray',
      songKey: text(raw.songKey, 40),
      notes: text(raw.notes, 5000),
      values: sanitizeValues(raw.values),
      expanded: sanitizeExpanded(raw.expanded, newId),
      createdAt,
      updatedAt: time(raw.updatedAt) ?? createdAt,
      lastUsedAt: time(raw.lastUsedAt),
    });
  }
  const setlists: Setlist[] = [];
  const setlistIds = new Set<string>();
  for (const raw of Array.isArray(data.setlists) ? data.setlists : []) {
    if (!isObject(raw)) throw new LibraryFormatError('These presets are damaged.');
    let id = text(raw.id, 100);
    if (!id || setlistIds.has(id)) id = newId();
    setlistIds.add(id);
    const itemIds = new Set<string>();
    const createdAt = time(raw.createdAt) ?? 0;
    setlists.push({
      id,
      name: text(raw.name, 200) || 'Untitled',
      items: (Array.isArray(raw.items) ? raw.items : []).filter(isObject).map((item) => {
        let itemId = text(item.id, 100);
        if (!itemId || itemIds.has(itemId)) itemId = newId();
        itemIds.add(itemId);
        return { id: itemId, presetId: text(item.presetId, 100) };
      }),
      createdAt,
      updatedAt: time(raw.updatedAt) ?? createdAt,
    });
  }
  return prune({
    schema: SCHEMA,
    presets,
    setlists,
    currentSetlistId: text(data.currentSetlistId, 100) || null,
    favorites: (Array.isArray(data.favorites) ? data.favorites : []).map((f) => text(f, 100)),
    favoriteSounds: (Array.isArray(data.favoriteSounds) ? data.favoriteSounds : []).map((f) => text(f, 20)),
  });
}

/** Removes references to presets and setlists that do not exist. */
function prune(library: Library): Library {
  const known = new Set(library.presets.map((p) => p.id));
  return {
    ...library,
    setlists: library.setlists.map((s) => ({ ...s, items: s.items.filter((i) => known.has(i.presetId)) })),
    currentSetlistId: library.setlists.some((s) => s.id === library.currentSetlistId) ? library.currentSetlistId : null,
    favorites: [...new Set(library.favorites)].filter((id) => known.has(id)).slice(0, MAX_FAVORITES),
    favoriteSounds: [...new Set(library.favoriteSounds)].filter((key) => findSound(key)),
  };
}
