import { createPreset, newId, type Preset, type PresetValues } from '../presets/preset';
import { Listeners } from '../util/listeners';
import { delay } from '../util/time';
import {
  emptyLibrary, mergeLibraries, parseBackup, parseLibrary, toBackup, type Library, type MergeResult,
} from './library';
import { ConflictError, type LibraryStorage, type Version } from './storage';

const MAX_VERSIONS = 10;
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

  constructor(private readonly storage: LibraryStorage) {}

  get presets(): readonly Preset[] {
    return this.library.presets;
  }

  get needsBackup(): boolean {
    return this.changedSince !== null && this.presets.length > 0 && Date.now() - this.changedSince > REMIND_AFTER_MS;
  }

  find(id: string): Preset | undefined {
    return this.presets.find((p) => p.id === id);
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
    this.changes.emit();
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

  add(name: string, values: PresetValues): Preset {
    const preset = createPreset(name, values);
    this.commit([...this.presets, preset]);
    return preset;
  }

  update(id: string, patch: Partial<Omit<Preset, 'id' | 'createdAt'>>): void {
    this.commit(this.presets.map((p) => (p.id === id ? { ...p, ...patch, updatedAt: Date.now() } : p)));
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
    this.commit([...this.presets.slice(0, index + 1), copy, ...this.presets.slice(index + 1)]);
    return copy;
  }

  /** Returns a function that puts the preset back where it was. */
  remove(id: string): () => void {
    const index = this.presets.findIndex((p) => p.id === id);
    if (index < 0) return () => {};
    const preset = this.presets[index];
    this.commit(this.presets.filter((p) => p.id !== id), `Before deleting ${preset.name}`);
    return () => {
      if (this.find(id)) return;
      this.commit([...this.presets.slice(0, index), preset, ...this.presets.slice(index)]);
    };
  }

  exportJson(): string {
    return toBackup(this.library);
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
    this.commit(result.library.presets, 'Before importing a backup');
    return result;
  }

  restore(version: Version): void {
    this.commit(version.library.presets, 'Before going back to an older version');
  }

  /** Resolves when everything so far has been written. */
  async settled(): Promise<void> {
    while (this.saving) await this.saving;
  }

  private commit(presets: readonly Preset[], snapshotReason?: string): void {
    const now = Date.now();
    const due = now - (this.versions[0]?.savedAt ?? 0) >= SNAPSHOT_EVERY_MS;
    if ((snapshotReason || due) && this.presets.length > 0) this.snapshot(snapshotReason ?? 'Before editing', now);
    this.library = { ...this.library, presets: [...presets] };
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
