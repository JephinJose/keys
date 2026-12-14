import { COLORS, newId, sanitizeValues, type Preset, type PresetColor } from '../presets/preset';

export const SCHEMA = 1;

export interface Library {
  schema: typeof SCHEMA;
  presets: Preset[];
}

export const emptyLibrary = (): Library => ({ schema: SCHEMA, presets: [] });

export class LibraryFormatError extends Error {}

/** Upgrades from older formats, keyed by the version they start from. None yet. */
const MIGRATIONS: Record<number, (old: Record<string, unknown>) => Record<string, unknown>> = {};

const isObject = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);
const text = (v: unknown, max: number): string => (typeof v === 'string' ? v.slice(0, max) : '');
const time = (v: unknown): number | null => (typeof v === 'number' && Number.isFinite(v) && v >= 0 ? v : null);

/** Turns stored or imported data into a valid library, or throws LibraryFormatError. */
export function parseLibrary(input: unknown): Library {
  if (!isObject(input) || !Array.isArray(input.presets) || typeof input.schema !== 'number') {
    throw new LibraryFormatError('This is not a Keys backup.');
  }
  let data = input;
  if ((data.schema as number) > SCHEMA) {
    throw new LibraryFormatError('This backup was made by a newer version of Keys. Update Keys first.');
  }
  while ((data.schema as number) < SCHEMA) {
    const migrate = MIGRATIONS[data.schema as number];
    if (!migrate) throw new LibraryFormatError('This backup format is not supported.');
    data = migrate(data);
  }
  const ids = new Set<string>();
  const presets: Preset[] = [];
  for (const raw of data.presets as unknown[]) {
    if (!isObject(raw)) throw new LibraryFormatError('This backup is damaged.');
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
      createdAt,
      updatedAt: time(raw.updatedAt) ?? createdAt,
      lastUsedAt: time(raw.lastUsedAt),
    });
  }
  return { schema: SCHEMA, presets };
}

export function parseBackup(json: string): Library {
  let data: unknown;
  try {
    data = JSON.parse(json);
  } catch {
    throw new LibraryFormatError('This file is not a Keys backup.');
  }
  return parseLibrary(data);
}

export const toBackup = (library: Library, now = new Date()): string =>
  JSON.stringify({ app: 'keys', exportedAt: now.toISOString(), ...library }, null, 2);

export interface MergeResult {
  library: Library;
  added: number;
  updated: number;
  unchanged: number;
}

/** Adds imported presets. Where both sides have the same preset, the most recently edited one wins. */
export function mergeLibraries(mine: Library, theirs: Library): MergeResult {
  const incoming = new Map(theirs.presets.map((p) => [p.id, p]));
  let updated = 0;
  const presets = mine.presets.map((p) => {
    const other = incoming.get(p.id);
    incoming.delete(p.id);
    if (!other || other.updatedAt <= p.updatedAt) return p;
    updated++;
    return other;
  });
  const added = incoming.size;
  return {
    library: { schema: SCHEMA, presets: [...presets, ...incoming.values()] },
    added, updated, unchanged: theirs.presets.length - added - updated,
  };
}
