import { withTimeout } from '../util/time';
import type { Library } from './library';

export interface Version {
  savedAt: number;
  reason: string;
  library: Library;
}

export interface StoredCurrent {
  library: unknown;
  /** Counts saves, to notice a second window saving over us. */
  revision: number;
  /** First change since the last export, or null when everything is backed up. */
  changedSince: number | null;
}

export interface LibraryStorage {
  load(): Promise<{ current: StoredCurrent | null; versions: unknown }>;
  /**
   * Save atomically. Rejects with ConflictError, writing nothing, if the stored
   * revision is not `expected`.
   */
  save(current: StoredCurrent, versions: Version[], expected: number): Promise<void>;
}

export class ConflictError extends Error {
  constructor(readonly stored: StoredCurrent) {
    super('The library was changed in another window.');
  }
}

const DB = 'keys';
const STORE = 'library';
/** iOS can leave a database request hanging forever. Past this, give up and open it afresh next time. */
const TIMEOUT_MS = 10_000;

const result = <T>(request: IDBRequest<T>): Promise<T> =>
  new Promise((resolve, reject) => {
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });

export class IndexedDbStorage implements LibraryStorage {
  private db: Promise<IDBDatabase> | null = null;

  load(): Promise<{ current: StoredCurrent | null; versions: unknown }> {
    return this.guard(async () => {
      const store = (await this.open()).transaction(STORE).objectStore(STORE);
      const [current, versions] = await Promise.all([result(store.get('current')), result(store.get('versions'))]);
      return { current: (current as StoredCurrent | undefined) ?? null, versions };
    });
  }

  save(current: StoredCurrent, versions: Version[], expected: number): Promise<void> {
    return this.guard(() => this.write(current, versions, expected));
  }

  /** A failure other than a conflict may mean the connection is broken: the next call opens a new one. */
  private async guard<T>(job: () => Promise<T>): Promise<T> {
    try {
      return await withTimeout(job(), TIMEOUT_MS);
    } catch (error) {
      if (!(error instanceof ConflictError)) this.db = null;
      throw error;
    }
  }

  private async write(current: StoredCurrent, versions: Version[], expected: number): Promise<void> {
    const tx = (await this.open()).transaction(STORE, 'readwrite');
    const done = new Promise<void>((resolve, reject) => {
      tx.oncomplete = () => resolve();
      tx.onerror = tx.onabort = () => reject(conflict ?? tx.error ?? new Error('Saving failed.'));
    });
    let conflict: ConflictError | null = null;
    const store = tx.objectStore(STORE);
    const read = store.get('current');
    read.onsuccess = () => {
      const stored = read.result as StoredCurrent | undefined;
      if (stored && stored.revision !== expected) {
        conflict = new ConflictError(stored);
        tx.abort();
        return;
      }
      store.put(current, 'current');
      store.put(versions, 'versions');
    };
    return done;
  }

  private open(): Promise<IDBDatabase> {
    return (this.db ??= new Promise<IDBDatabase>((resolve, reject) => {
      const request = indexedDB.open(DB, 1);
      request.onupgradeneeded = () => request.result.createObjectStore(STORE);
      request.onerror = () => reject(request.error);
      request.onsuccess = () => {
        const db = request.result;
        // iOS may close the database behind our back; open it again next time.
        db.onclose = () => (this.db = null);
        db.onversionchange = () => {
          db.close();
          this.db = null;
        };
        resolve(db);
      };
    }).catch((error) => {
      this.db = null;
      throw error;
    }));
  }
}
