import { layerFor } from '../presets/convert';
import {
  HIGHEST, LOWEST, MAX_LAYERS, MAX_OCTAVE, MAX_SECTIONS, MAX_SOUNDS, MIN_KEYS, layerNote, sanitizeSections, sectionAt, soundName,
  type Layer, type Section, type Sections,
} from '../presets/expanded';
import { familyOfSound } from '../presets/family';
import { newId } from '../presets/preset';
import type { KeyValueStore } from '../util/storage';

/** Experimental: several split points, each section with its own layers and octave. A preset can hold a copy of one. */
export { HIGHEST, LOWEST, MAX_LAYERS, MAX_OCTAVE, MAX_SECTIONS, MAX_SOUNDS, MIN_KEYS, sectionAt };
export type { Section, Sections };

/** One made on the Multi-split page, saved on this device. */
export interface MultiSetup extends Sections {
  id: string;
  name: string;
}

export interface MultiLibrary {
  setups: MultiSetup[];
  chosen: string;
}

const BASS = '33/0/67';
const WURLY = '5/25/64';
const PIANO = '1/0/68';
const STRINGS = '50/0/71';

/** A copy with `remove` items at `at` replaced. (Array.toSpliced is too new for older iPads.) */
const spliced = <T>(list: readonly T[], at: number, remove: number, ...add: T[]): T[] =>
  [...list.slice(0, at), ...add, ...list.slice(at + remove)];

const section = (sound: string, octave = 0): Section => ({ id: newId(), octave, layers: [layerFor(sound)] });

export const createSetup = (name: string): MultiSetup => ({
  id: newId(), name, sections: [section(BASS), section(WURLY), section(STRINGS, -1)], splits: [48, 72],
});

export const soundCount = (setup: Sections): number => setup.sections.reduce((n, s) => n + s.layers.length, 0);
export const firstKey = ({ splits }: Sections, index: number): number => (index === 0 ? LOWEST : splits[index - 1]);
export const lastKey = ({ splits }: Sections, index: number): number => (index === splits.length ? HIGHEST : splits[index] - 1);
/** Its sounds. Levels of touch often share one, which is then named once. */
export const sectionName = ({ layers, touch }: Section): string =>
  [...new Set(layers.map((l) => soundName(l.sound)))].join(touch && !touch.add ? ' / ' : ' + ');

/** The note a layer plays for a key, or null when it falls off the keyboard. */
export const noteFor = ({ octave }: Section, layer: Layer, key: number): number | null =>
  layerNote({ ...layer, octave: layer.octave + octave }, key);

/** Moves one split point, but never past the sections beside it. */
export function moveSplit<S extends Sections>(setup: S, index: number, to: number): S {
  const { splits } = setup;
  const min = (splits[index - 1] ?? LOWEST) + MIN_KEYS;
  const max = (splits[index + 1] ?? HIGHEST + 1) - MIN_KEYS;
  return { ...setup, splits: splits.map((s, i) => (i === index ? Math.max(min, Math.min(max, to)) : s)) };
}

export const canDivide = (setup: Sections, index: number): boolean =>
  setup.sections.length < MAX_SECTIONS && soundCount(setup) < MAX_SOUNDS &&
  lastKey(setup, index) - firstKey(setup, index) + 1 >= 2 * MIN_KEYS;

/** Cuts a section in half. The new one is on the right. */
export function divide<S extends Sections>(setup: S, index: number, made: Section = section(PIANO)): S {
  if (!canDivide(setup, index)) return setup;
  const middle = Math.ceil((firstKey(setup, index) + lastKey(setup, index) + 1) / 2);
  return {
    ...setup,
    sections: spliced(setup.sections, index + 1, 0, made),
    splits: spliced(setup.splits, index, 0, middle),
  };
}

/** The section to its left gets the keys, or for the first one, the section to its right. */
export function removeSection<S extends Sections>(setup: S, index: number): S {
  if (setup.sections.length < 2) return setup;
  return { ...setup, sections: spliced(setup.sections, index, 1), splits: spliced(setup.splits, Math.max(0, index - 1), 1) };
}

export const changeSection = <S extends Sections>(setup: S, id: string, edit: (section: Section) => Section): S =>
  ({ ...setup, sections: setup.sections.map((s) => (s.id === id ? edit(s) : s)) });

export const changeLayer = <S extends Sections>(setup: S, id: string, patch: Partial<Layer>): S =>
  ({ ...setup, sections: setup.sections.map((s) => ({ ...s, layers: s.layers.map((l) => (l.id === id ? { ...l, ...patch } : l)) })) });

export const canLayer = (setup: Sections, index: number): boolean =>
  setup.sections[index].layers.length < MAX_LAYERS && soundCount(setup) < MAX_SOUNDS;
export const newLayer = (): Layer => layerFor(STRINGS);

/** Organs have an even touch and other sounds don't, unless the player chose otherwise. */
export function withSound(layer: Layer, sound: string): Partial<Layer> {
  const usual = (key: string) => (familyOfSound(key) === 'organ' ? 'organ' : 'linear');
  return { sound, ...(layer.curve === usual(layer.sound) && { curve: usual(sound) }) };
}

// --- saving ------------------------------------------------------------------

const isObject = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);
const text = (v: unknown, fallback: string): string => (typeof v === 'string' && v ? v.slice(0, 100) : fallback);

export function sanitizeSetup(raw: unknown): MultiSetup | null {
  const sections = sanitizeSections(raw, newId);
  return sections && isObject(raw) ? { id: text(raw.id, newId()), name: text(raw.name, 'Untitled'), ...sections } : null;
}

/** Where the setups of an experiment are kept, and what it starts with. */
export interface Shelf {
  key: string;
  first: () => MultiSetup;
}
export const MULTI_SPLITS: Shelf = { key: 'keys.multisplit', first: () => createSetup('Multi-split 1') };

/** Always at least one setup, with a valid one chosen. */
export function loadSetups(store: KeyValueStore, { key, first }: Shelf = MULTI_SPLITS): MultiLibrary {
  let raw: unknown = null;
  try {
    raw = JSON.parse(store.get(key) ?? 'null');
  } catch {
    // Unreadable: start again.
  }
  const setups = isObject(raw) && Array.isArray(raw.setups) ? raw.setups.map(sanitizeSetup).filter((s) => s !== null) : [];
  if (setups.length === 0) setups.push(first());
  const chosen = isObject(raw) ? raw.chosen : null;
  return { setups, chosen: (setups.find((s) => s.id === chosen) ?? setups[0]).id };
}

export const saveSetups = (store: KeyValueStore, library: MultiLibrary, { key }: Shelf = MULTI_SPLITS): void => store.set(key, JSON.stringify(library));
