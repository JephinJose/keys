import { isRecording, type Recorder, type Recording } from './recorder';

/** Blend's API. Set VITE_BLEND_URL at build time. The sync key comes from VITE_BLEND_SYNC_KEY (keep it in
 * .env.production.local, never committed); without one it is asked for once per browser and kept here. */
const BUILT_KEY = (import.meta.env.VITE_BLEND_SYNC_KEY as string | undefined) || null;
const BASE = ((import.meta.env.VITE_BLEND_URL as string | undefined) ?? '').replace(/\/$/, '');
const KEY = 'keys.blendSyncKey';
/** Kept well under Blend's 8 MB body limit. */
const BATCH_BYTES = 2_000_000;
const BATCH_MAX = 200;

export type CloudEntry = Omit<Recording, 'events' | 'setup'> & { preset?: string };

export const syncKey = {
  get: () => { try { return localStorage.getItem(KEY) ?? BUILT_KEY; } catch { return BUILT_KEY; } },
  set: (v: string | null) => { try { if (v) localStorage.setItem(KEY, v); else localStorage.removeItem(KEY); } catch { /* blocked */ } },
};

/** fetch with a timeout and retries on network errors, 429 and 5xx. 4xx answers are final. */
export async function call<T>(path: string, init: RequestInit = {}): Promise<T> {
  const key = syncKey.get();
  if (!key) throw new Error('No sync key.');
  let last: unknown;
  for (let attempt = 0; attempt < 3; attempt++) {
    if (attempt) await new Promise((r) => setTimeout(r, 500 * 2 ** attempt));
    try {
      const res = await fetch(`${BASE}${path}`, {
        ...init,
        headers: { 'Content-Type': 'application/json', 'X-Keys-Key': key, ...init.headers },
        signal: AbortSignal.timeout(20_000),
      });
      const json: unknown = await res.json().catch(() => null);
      const body = (typeof json === 'object' && json !== null ? json : {}) as T & { error?: unknown };
      if (res.ok) return body;
      if (res.status === 401) syncKey.set(null);
      last = Object.assign(new Error(typeof body.error === 'string' ? body.error : `Blend answered ${res.status}.`), { status: res.status });
      if (res.status < 500 && res.status !== 429) break;
    } catch (err) {
      last = err;
    }
  }
  throw last instanceof Error ? last : new Error('Could not reach Blend.');
}

const isEntry = (r: unknown): r is CloudEntry =>
  typeof r === 'object' && r !== null && typeof (r as CloudEntry).id === 'string' && Number.isFinite((r as CloudEntry).at) &&
  Number.isFinite((r as CloudEntry).ms);

const cloudIndex = () => call<{ recordings?: unknown }>('/api/keys/recordings').then((r) =>
  Array.isArray(r.recordings) ? r.recordings.filter(isEntry) : []);

let syncing: Promise<{ sent: number; index: CloudEntry[] }> | null = null;

/** Sends what Blend does not have, in batches, and marks each confirmed batch synced. Returns the fresh index. One at a time. */
export function syncUp(recorder: Recorder): Promise<{ sent: number; index: CloudEntry[] }> {
  syncing ??= send(recorder).finally(() => { syncing = null; });
  return syncing;
}

async function send(recorder: Recorder): Promise<{ sent: number; index: CloudEntry[] }> {
  let index = await cloudIndex();
  const have = new Set(index.map((r) => r.id));
  recorder.markSynced(recorder.unsynced.filter((r) => have.has(r.id) && index.find((c) => c.id === r.id)?.name === r.name).map((r) => r.id));
  const todo = recorder.unsynced.map(({ cloud: _c, expires: _e, ...r }) => r);
  let sent = 0;
  while (todo.length) {
    const batch: typeof todo = [];
    let bytes = 0;
    while (todo.length && batch.length < BATCH_MAX) {
      const size = JSON.stringify(todo[0]).length;
      if (batch.length && bytes + size > BATCH_BYTES) break;
      bytes += size;
      batch.push(todo.shift()!);
    }
    const { saved } = await call<{ saved?: unknown }>('/api/keys/recordings', { method: 'POST', body: JSON.stringify({ recordings: batch }) });
    const ids = Array.isArray(saved) ? saved.filter((id): id is string => typeof id === 'string') : [];
    recorder.markSynced(ids);
    sent += ids.length;
  }
  if (sent) index = await cloudIndex();
  return { sent, index };
}

export async function download(id: string): Promise<Recording> {
  const rec = await call<unknown>(`/api/keys/recordings/${encodeURIComponent(id)}`);
  if (!isRecording(rec)) throw new Error('This recording came back damaged. Try again.');
  return rec;
}
