import { call } from '../piano/cloud';
import { SCHEMA, emptyLibrary, parseLibrary, type Library } from './library';
import type { LibraryStore } from './libraryStore';

/**
 * Keeps the presets the same here and in Blend. A three-way merge against the
 * library as it was at the last sync: what changed on one side only is taken
 * from that side; a preset changed on both keeps the newer edit; an edit beats
 * a delete. Blend refuses a save if another device saved in between, and the
 * merge then runs again.
 */
const BASE_KEY = 'keys.presetSyncBase';

/** What is synced: not which bank is open, nor when a preset was last played. */
export interface Synced { schema: number; presets: Omit<Library['presets'][number], 'lastUsedAt'>[]; setlists: Library['setlists']; favorites: string[]; favoriteSounds: string[] }

export function syncable(lib: Library): Synced {
  const clean = parseLibrary(lib); // drops references to deleted presets
  return {
    schema: SCHEMA,
    presets: clean.presets.map(({ lastUsedAt: _, ...p }) => p),
    setlists: clean.setlists,
    favorites: clean.favorites,
    favoriteSounds: clean.favoriteSounds,
  };
}

const toLibrary = (s: Synced | null | undefined): Library =>
  s ? parseLibrary({ ...s, currentSetlistId: null, presets: s.presets.map((p) => ({ ...p, lastUsedAt: null })) }) : emptyLibrary();

/** JSON with keys in order, so equal data always compares equal. */
export function stable(v: unknown): string {
  if (Array.isArray(v)) return `[${v.map(stable).join(',')}]`;
  if (v && typeof v === 'object') {
    const o = v as Record<string, unknown>;
    return `{${Object.keys(o).filter((k) => o[k] !== undefined).sort().map((k) => `${JSON.stringify(k)}:${stable(o[k])}`).join(',')}}`;
  }
  return JSON.stringify(v ?? null);
}
const same = (a: unknown, b: unknown) => stable(a) === stable(b);

type Item = { id: string; updatedAt: number };
function mergeById<T extends Item>(base: T[], local: T[], cloud: T[]): T[] {
  const b = new Map(base.map((x) => [x.id, x]));
  const l = new Map(local.map((x) => [x.id, x]));
  const c = new Map(cloud.map((x) => [x.id, x]));
  const pick = (id: string): T | undefined => {
    const [B, L, C] = [b.get(id), l.get(id), c.get(id)];
    if (same(L, C)) return L;
    if (same(L, B)) return C; // only the cloud changed it (or deleted it)
    if (same(C, B)) return L; // only this device did
    if (!L || !C) return L ?? C; // edited on one side, deleted on the other: the edit stays
    return C.updatedAt > L.updatedAt ? C : L;
  };
  // The order of the side that changed it; the other side's new ones after.
  const lead = same(local.map((x) => x.id), base.map((x) => x.id)) ? cloud : local;
  const ids = [...new Set([...lead, ...local, ...cloud].map((x) => x.id))];
  return ids.map(pick).filter((x): x is T => !!x);
}

function mergeList(base: string[], local: string[], cloud: string[]): string[] {
  if (same(local, base)) return cloud;
  if (same(cloud, base)) return local;
  const gone = new Set([...base].filter((x) => !local.includes(x) || !cloud.includes(x)));
  return [...new Set([...local, ...cloud])].filter((x) => !gone.has(x));
}

export function merge3(base: Synced, local: Synced, cloud: Synced): Synced {
  return syncable(toLibrary({
    schema: SCHEMA,
    presets: mergeById(base.presets, local.presets, cloud.presets),
    setlists: mergeById(base.setlists, local.setlists, cloud.setlists),
    favorites: mergeList(base.favorites, local.favorites, cloud.favorites),
    favoriteSounds: mergeList(base.favoriteSounds, local.favoriteSounds, cloud.favoriteSounds),
  }));
}

function loadBase(): Synced {
  try {
    const raw: unknown = JSON.parse(localStorage.getItem(BASE_KEY) ?? 'null');
    return raw ? syncable(toLibrary(raw as Synced)) : syncable(emptyLibrary());
  } catch {
    return syncable(emptyLibrary());
  }
}
const saveBase = (s: Synced) => { try { localStorage.setItem(BASE_KEY, JSON.stringify(s)); } catch { /* full: next sync merges from scratch */ } };

export interface SyncResult { pulled: boolean; pushed: boolean; summary?: string }

let running: Promise<SyncResult> | null = null;
/** One at a time: a second tap waits for the first. */
export function syncPresets(store: LibraryStore): Promise<SyncResult> {
  running ??= run(store).finally(() => { running = null; });
  return running;
}

async function run(store: LibraryStore): Promise<SyncResult> {
  if (!store.loaded) throw new Error('Presets are still loading.');
  for (let attempt = 0; attempt < 4; attempt++) {
    const remote = await call<{ rev?: unknown; library?: unknown }>('/api/keys/library');
    if (!Number.isInteger(remote.rev)) throw new Error('Blend sent something unexpected.');
    const cloud = syncable(toLibrary(remote.library as Synced | null));
    const local = syncable(store.library);
    const merged = merge3(loadBase(), local, cloud);
    const pulled = !same(merged, local);
    if (pulled) store.applySynced(toLibrary(merged));
    if (same(merged, cloud)) {
      saveBase(merged);
      return { pulled, pushed: false };
    }
    try {
      const saved = await call<{ summary?: string }>('/api/keys/library', {
        method: 'PUT',
        body: JSON.stringify({ baseRev: remote.rev, library: merged }),
      });
      saveBase(merged);
      return { pulled, pushed: true, summary: saved.summary };
    } catch (err) {
      if ((err as { status?: number }).status !== 409) throw err; // another device saved first: merge again
    }
  }
  throw new Error('Presets keep changing on another device. Try again in a moment.');
}

export interface CloudState { rev: number; at: number; summary: string; presets: number }

export const cloudHistory = () =>
  call<{ states?: CloudState[] }>('/api/keys/library/history').then((r) => (Array.isArray(r.states) ? r.states : []));

/** Puts an earlier cloud version back here, then syncs it so every device gets it. */
export async function restoreCloud(store: LibraryStore, rev: number): Promise<SyncResult> {
  const { library } = await call<{ library?: unknown }>(`/api/keys/library/history/${rev}`);
  store.applySynced(toLibrary(library as Synced), 'Before restoring a cloud version');
  // The cloud as it is now becomes the base, so the merge takes this version whole, deletions included.
  const remote = await call<{ rev?: unknown; library?: unknown }>('/api/keys/library');
  saveBase(syncable(toLibrary(remote.library as Synced | null)));
  return syncPresets(store);
}
