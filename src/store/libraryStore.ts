import type { ExpandedSetup } from '../presets/expanded';
import { familyOf } from '../presets/family';
import { GRAND, GRAND_ID, createPreset, newId, type Preset, type PresetValues } from '../presets/preset';
import { Listeners } from '../util/listeners';
import { localStore, type KeyValueStore } from '../util/storage';
import { delay } from '../util/time';
import {
  BANK_SIZE, MAX_BANKS, MAX_FAVORITES, emptyLibrary, mergeLibraries, parseBackup, parseLibrary, toBackup,
  type Library, type MergeResult, type Setlist, type SetlistItem,
} from './library';
import { ConflictError, type LibraryStorage, type Version } from './storage';

const MAX_VERSIONS = 10;
const UNSAVED_KEY = 'keys.unsaved';
/** Ordinary edits add to the history at most this often, so ten versions span a useful time. */
const SNAPSHOT_EVERY_MS = 10 * 60_000;
const REMIND_AFTER_MS = 7 * 24 * 3600_000;

/**
 * The preset library. Every change is saved at once. Deleting, importing and
 * restoring always put the previous state into the history first.
 */
export class LibraryStore {
  private readonly changes = new Listeners<void>();
  readonly onChange = this.changes.add;

  library: Library = emptyLibrary();
  versions: Version[] = [];
  /** A sentence to show the user, or null when all is well. */
  problem: string | null = null;
  loaded = false;

  private changedSince: number | null = null;
  private revision = 0;
  private dirty = false;
  private saving: Promise<void> | null = null;

  constructor(private readonly storage: LibraryStorage, private readonly journal: KeyValueStore = localStore) {}

  get presets(): readonly Preset[] {
    return this.library.presets;
  }

  get needsBackup(): boolean {
    return this.changedSince !== null && this.presets.length > 0 && Date.now() - this.changedSince > REMIND_AFTER_MS;
  }

  /** Also the Grand Piano, which every bank has but none stores. */
  find(id: string): Preset | undefined {
    return id === GRAND_ID ? GRAND : this.presets.find((p) => p.id === id);
  }

  async load(): Promise<void> {
    try {
      const { current, versions } = await this.loadWithRetry();
      this.versions = parseVersions(versions);
      if (current) {
        this.revision = current.revision;
        this.changedSince = current.changedSince;
        this.library = this.readCurrent(current.library);
      }
    } catch (error) {
      console.warn('Loading the library failed', error);
      this.problem = 'Presets can\'t be saved in this browser. Export a backup before you close Keys.';
    }
    this.loaded = true;
    this.recoverUnsaved();
    if (!this.problem) this.tidy();
    this.changes.emit();
  }

  /**
   * The page is closing. A database write that is still running would be lost, so
   * leave a copy where writing is immediate.
   */
  keepUnsaved(): void {
    if (this.saving) this.journal.set(UNSAVED_KEY, JSON.stringify(this.library));
  }

  private recoverUnsaved(): void {
    const json = this.journal.get(UNSAVED_KEY);
    if (!json) return;
    try {
      const library = parseLibrary(JSON.parse(json));
      // Usually the database did finish, and there is nothing to recover.
      if (JSON.stringify(library) !== JSON.stringify(this.library)) this.commit(library, 'Before recovering your last change');
    } catch (error) {
      console.warn('The emergency copy is unreadable', error);
    }
    this.journal.set(UNSAVED_KEY, '');
  }

  /** iOS sometimes fails the first database access after launch. */
  private async loadWithRetry(): ReturnType<LibraryStorage['load']> {
    for (const wait of [200, 1000]) {
      try {
        return await this.storage.load();
      } catch {
        await delay(wait);
      }
    }
    return this.storage.load();
  }

  add(name: string, values: PresetValues, expanded: ExpandedSetup | null = null): Preset {
    const preset = createPreset(name, values, Date.now(), expanded);
    this.commit({ presets: [...this.presets, preset] });
    return preset;
  }

  /** A preset that sounds the same: same settings and sounds, whatever its name. */
  findSame(values: PresetValues, expanded: ExpandedSetup | null, except?: string): Preset | undefined {
    const key = (v: unknown) => JSON.stringify(v, (k, x: unknown) => (k === 'id' ? undefined : x));
    const want = key([values, expanded]);
    return this.presets.find((p) => p.id !== except && key([p.values, p.expanded]) === want);
  }

  /** Never twice the same: an existing one that sounds the same comes back instead. */
  addUnique(name: string, values: PresetValues, expanded: ExpandedSetup | null = null): Preset {
    return this.findSame(values, expanded) ?? this.add(name, values, expanded);
  }

  update(id: string, patch: Partial<Omit<Preset, 'id' | 'createdAt'>>): void {
    this.commit({ presets: this.presets.map((p) => (p.id === id ? { ...p, ...patch, updatedAt: Date.now() } : p)) });
  }

  /** Not an edit: does not touch updatedAt, the history or the backup reminder. */
  markUsed(id: string): void {
    this.library = {
      ...this.library,
      presets: this.presets.map((p) => (p.id === id ? { ...p, lastUsedAt: Date.now() } : p)),
    };
    this.persist();
  }

  duplicate(id: string): Preset | null {
    const index = this.presets.findIndex((p) => p.id === id);
    if (index < 0) return null;
    const now = Date.now();
    const original = this.presets[index];
    const copy = { ...original, id: newId(), name: `${original.name} copy`, createdAt: now, updatedAt: now, lastUsedAt: null };
    this.commit({ presets: insert(this.presets, index + 1, copy) });
    return copy;
  }

  /** Returns a function that puts the preset back where it was. */
  remove(id: string): () => void {
    const index = this.presets.findIndex((p) => p.id === id);
    if (index < 0) return () => {};
    const preset = this.presets[index];
    this.commit({ presets: this.presets.filter((p) => p.id !== id) }, `Before deleting ${preset.name}`);
    return () => {
      if (this.find(id)) return;
      this.commit({ presets: insert(this.presets, index, preset) });
    };
  }

  /** A preset that was never kept, gone without a trace: no older version, no undo. */
  discard(id: string): void {
    if (this.find(id)) this.commit({ presets: this.presets.filter((p) => p.id !== id) });
  }

  /** Move a preset among its own family: `to` is its new place there. */
  movePreset(id: string, to: number): void {
    const preset = this.find(id);
    if (!preset) return;
    const family = familyOf(preset);
    const isMember = (p: Preset) => familyOf(p) === family;
    const rest = this.presets.filter((p) => isMember(p) && p !== preset);
    const members = insert(rest, Math.max(0, Math.min(to, rest.length)), preset);
    this.commit({ presets: this.presets.map((p) => (isMember(p) ? members.shift()! : p)) });
  }

  // --- setlists -------------------------------------------------------------

  get setlists(): readonly Setlist[] {
    return this.library.setlists;
  }

  findSetlist(id: string | null): Setlist | undefined {
    return this.setlists.find((s) => s.id === id);
  }

  /** The entries whose preset still exists, in order. */
  entries(setlist: Setlist): { item: SetlistItem; preset: Preset }[] {
    return setlist.items.flatMap((item) => {
      const preset = this.find(item.presetId);
      return preset ? [{ item, preset }] : [];
    });
  }

  addSetlist(name: string): Setlist {
    const now = Date.now();
    const setlist: Setlist = { id: newId(), name, items: [], createdAt: now, updatedAt: now };
    this.commit({
      setlists: [...this.setlists, setlist],
      currentSetlistId: this.library.currentSetlistId ?? setlist.id,
    });
    return setlist;
  }

  updateSetlist(id: string, patch: Partial<Pick<Setlist, 'name' | 'items'>>): void {
    this.commit({ setlists: this.setlists.map((s) => (s.id === id ? { ...s, ...patch, updatedAt: Date.now() } : s)) });
  }

  /** Never twice in one bank. */
  addToSetlist(id: string, presetId: string): void {
    const setlist = this.findSetlist(id);
    if (setlist && presetId !== GRAND_ID && !setlist.items.some((i) => i.presetId === presetId)) {
      this.updateSetlist(id, { items: [...setlist.items, { id: newId(), presetId }] });
    }
  }

  /** The banks a preset is in. */
  banksOf(presetId: string): Setlist[] {
    return this.setlists.filter((s) => s.items.some((i) => i.presetId === presetId));
  }

  /** The first slot is always the Grand Piano. */
  hasRoom(setlist: Setlist): boolean {
    return this.entries(setlist).length < BANK_SIZE - 1;
  }

  /**
   * Every preset lives in a bank: this one if it has room, else the first that has,
   * else a new one. Null when all banks are full.
   */
  placeInBank(presetId: string, prefer?: string | null): string | null {
    const fits = (s: Setlist | undefined) => s && this.hasRoom(s) && !s.items.some((i) => i.presetId === presetId);
    const wanted = this.findSetlist(prefer ?? null);
    const bank = (fits(wanted) ? wanted : this.setlists.find(fits))
      ?? (this.setlists.length < MAX_BANKS ? this.addSetlist(`Bank ${this.setlists.length + 1}`) : undefined);
    if (!bank) return null;
    this.addToSetlist(bank.id, presetId);
    return bank.id;
  }

  /** A new preset, straight into a bank. One that sounds the same is reused. Null when no bank has room. */
  addToBank(name: string, values: PresetValues, expanded: ExpandedSetup | null = null, bankId?: string | null): Preset | null {
    const same = this.findSame(values, expanded);
    const bank = this.findSetlist(bankId ?? null);
    if (same && (!bank || bank.items.some((i) => i.presetId === same.id))) return same;
    const preset = same ?? this.add(name, values, expanded);
    if (this.placeInBank(preset.id, bankId)) return preset;
    if (!same) this.remove(preset.id);
    return null;
  }

  /**
   * No preset without a bank, and none twice in one bank. Without any banks, the
   * presets are put into new ones; otherwise a preset in no bank is removed.
   */
  tidy(): void {
    const setlists = this.setlists.map((s) => {
      const seen = new Set<string>();
      const items = s.items.filter((i) => this.find(i.presetId) && !seen.has(i.presetId) && seen.add(i.presetId));
      return items.length === s.items.length ? s : { ...s, items };
    });
    if (setlists.some((s, i) => s !== this.setlists[i])) this.commit({ setlists });
    // The Grand Piano takes the first slot: a sixth preset moves to a bank with room.
    for (const { id } of [...this.setlists]) {
      const bank = this.findSetlist(id)!;
      const extra = this.entries(bank).slice(BANK_SIZE - 1);
      if (extra.length === 0) continue;
      this.updateSetlist(id, { items: bank.items.filter((i) => !extra.some((e) => e.item.id === i.id)) });
      for (const { preset } of extra) {
        if (this.banksOf(preset.id).length === 0 && !this.placeInBank(preset.id)) this.remove(preset.id);
      }
    }
    const banked = new Set(this.setlists.flatMap((s) => s.items.map((i) => i.presetId)));
    const stray = this.presets.filter((p) => !banked.has(p.id));
    if (stray.length === 0) return;
    if (this.setlists.length === 0) {
      for (const p of stray) if (!this.placeInBank(p.id)) this.remove(p.id);
      return;
    }
    this.commit({ presets: this.presets.filter((p) => banked.has(p.id)) }, 'Before removing presets that were in no bank');
  }

  /** `to` is the position among the remaining items. */
  moveInSetlist(id: string, itemId: string, to: number): void {
    const setlist = this.findSetlist(id);
    const item = setlist?.items.find((i) => i.id === itemId);
    if (!setlist || !item) return;
    const visible = this.entries(setlist).map((e) => e.item);
    const rest = visible.filter((i) => i !== item);
    this.updateSetlist(id, { items: insert(rest, Math.max(0, Math.min(to, rest.length)), item) });
  }

  duplicateSetlist(id: string): Setlist | null {
    const index = this.setlists.findIndex((s) => s.id === id);
    if (index < 0) return null;
    const now = Date.now();
    const original = this.setlists[index];
    const copy: Setlist = {
      id: newId(), name: `${original.name} copy`, createdAt: now, updatedAt: now,
      items: original.items.map((i) => ({ ...i, id: newId() })),
    };
    this.commit({ setlists: insert(this.setlists, index + 1, copy) });
    return copy;
  }

  removeSetlist(id: string): () => void {
    const index = this.setlists.findIndex((s) => s.id === id);
    if (index < 0) return () => {};
    const setlist = this.setlists[index];
    const wasCurrent = this.library.currentSetlistId === id;
    const setlists = this.setlists.filter((s) => s.id !== id);
    // A preset that was only in this bank goes with it.
    const kept = new Set(setlists.flatMap((s) => s.items.map((i) => i.presetId)));
    const presets = this.presets;
    this.commit({
      setlists,
      presets: presets.filter((p) => kept.has(p.id) || !setlist.items.some((i) => i.presetId === p.id)),
      currentSetlistId: wasCurrent ? null : this.library.currentSetlistId,
    }, `Before deleting ${setlist.name}`);
    return () => {
      if (this.findSetlist(id)) return;
      this.commit({
        setlists: insert(this.setlists, index, setlist),
        presets: [...this.presets, ...presets.filter((p) => !this.find(p.id))],
        currentSetlistId: wasCurrent ? id : this.library.currentSetlistId,
      });
    };
  }

  setCurrentSetlist(id: string | null): void {
    this.commit({ currentSetlistId: id });
  }

  // --- favourites -----------------------------------------------------------

  get favorites(): Preset[] {
    return this.library.favorites.flatMap((id) => this.find(id) ?? []);
  }

  isFavorite(id: string): boolean {
    return this.library.favorites.includes(id);
  }

  /** Returns false when all places are taken. */
  setFavorite(id: string, on: boolean): boolean {
    const others = this.favorites.map((p) => p.id).filter((f) => f !== id);
    if (on && others.length >= MAX_FAVORITES) return false;
    this.commit({ favorites: on ? [...others, id] : others });
    return true;
  }

  toggleFavoriteSound(key: string): void {
    const { favoriteSounds } = this.library;
    this.commit({
      favoriteSounds: favoriteSounds.includes(key) ? favoriteSounds.filter((k) => k !== key) : [...favoriteSounds, key],
    });
  }

  // --- backup and history ---------------------------------------------------

  exportJson(): string {
    // Through the parser, so the file never holds references to deleted presets.
    return toBackup(parseLibrary(this.library));
  }

  markExported(): void {
    this.changedSince = null;
    this.persist();
  }

  /** Throws LibraryFormatError with a message for the user; nothing changes in that case. */
  importJson(json: string, mode: 'add' | 'replace'): MergeResult {
    const incoming = parseBackup(json);
    const result = mode === 'add'
      ? mergeLibraries(this.library, incoming)
      : { library: incoming, added: incoming.presets.length, updated: 0, unchanged: 0 };
    this.commit(result.library, 'Before importing a backup');
    return result;
  }

  restore(version: Version): void {
    this.commit(version.library, 'Before going back to an older version');
  }

  /** Resolves when everything so far has been written. */
  async settled(): Promise<void> {
    while (this.saving) await this.saving;
  }

  private commit(patch: Partial<Library>, snapshotReason?: string): void {
    const now = Date.now();
    const due = now - (this.versions[0]?.savedAt ?? 0) >= SNAPSHOT_EVERY_MS;
    if ((snapshotReason || due) && this.presets.length + this.library.setlists.length > 0) this.snapshot(snapshotReason ?? 'Before editing', now);
    this.library = { ...this.library, ...patch };
    this.changedSince ??= now;
    this.persist();
  }

  private snapshot(reason: string, savedAt: number, library = this.library): void {
    this.versions = [{ savedAt, reason, library }, ...this.versions].slice(0, MAX_VERSIONS);
  }

  private persist(): void {
    this.dirty = true;
    this.changes.emit();
    this.saving ??= this.saveLoop().finally(() => {
      this.saving = null;
    });
  }

  private async saveLoop(): Promise<void> {
    while (this.dirty) {
      this.dirty = false;
      const expected = this.revision;
      try {
        await this.storage.save(
          { library: this.library, revision: expected + 1, changedSince: this.changedSince }, this.versions, expected,
        );
        this.revision = expected + 1;
        this.setProblem(null);
      } catch (error) {
        if (error instanceof ConflictError) {
          // Another window saved. Keep its work in the history, then save ours.
          this.revision = error.stored.revision;
          try {
            this.snapshot('Saved in another window', Date.now(), parseLibrary(error.stored.library));
          } catch {
            // Unreadable: nothing worth keeping.
          }
          this.dirty = true;
          this.changes.emit();
          continue;
        }
        console.warn('Saving the library failed', error);
        this.setProblem('Your last change could not be saved. Export a backup before you close Keys.');
        return;
      }
    }
  }

  private setProblem(problem: string | null): void {
    if (this.problem === problem) return;
    this.problem = problem;
    this.changes.emit();
  }

  private readCurrent(data: unknown): Library {
    try {
      return parseLibrary(data);
    } catch (error) {
      console.warn('The stored library is unreadable', error);
      this.problem = this.versions.length > 0
        ? 'Your presets were damaged, so the latest version from the history was opened.'
        : 'Your presets could not be read. Import a backup if you have one.';
      return this.versions[0]?.library ?? emptyLibrary();
    }
  }
}

const insert = <T,>(list: readonly T[], index: number, item: T): T[] => [...list.slice(0, index), item, ...list.slice(index)];

function parseVersions(data: unknown): Version[] {
  if (!Array.isArray(data)) return [];
  return data.flatMap((v) => {
    try {
      return [{ savedAt: Number(v.savedAt) || 0, reason: String(v.reason ?? ''), library: parseLibrary(v.library) }];
    } catch {
      return [];
    }
  });
}
