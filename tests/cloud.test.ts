import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { download, syncKey, syncUp } from '../src/piano/cloud';
import { Recorder } from '../src/piano/recorder';

const session = { queue: { send: async () => {} }, transport: { state: 'connected' } };
const answer = (body: unknown, status = 200) => ({ ok: status < 300, status, json: async () => body });

beforeEach(() => {
  const data = new Map<string, string>();
  vi.stubGlobal('localStorage', {
    getItem: (k: string) => data.get(k) ?? null, setItem: (k: string, v: string) => void data.set(k, v), removeItem: (k: string) => void data.delete(k),
  });
  syncKey.set('key');
});
afterEach(() => vi.unstubAllGlobals());

it('a damaged download is refused instead of being kept', async () => {
  vi.stubGlobal('fetch', vi.fn(async () => answer({ id: 'a', at: 1, ms: 5, events: 'nope' })));
  await expect(download('a')).rejects.toThrow(/damaged/);
  vi.stubGlobal('fetch', vi.fn(async () => answer(null)));
  await expect(download('a')).rejects.toThrow(/damaged/);
});

it('two syncs at once are one, and odd answers count as nothing saved', async () => {
  const rec = new Recorder(() => session as never, () => {});
  rec.start();
  rec.take(Uint8Array.of(0x90, 60, 80));
  rec.stop();
  const fetch = vi.fn(async (_url: string, init?: RequestInit) =>
    init?.method === 'POST' ? answer({ saved: 'all of them' }) : answer({ recordings: [null, { id: 'x' }] }));
  vi.stubGlobal('fetch', fetch);
  const [a, b] = await Promise.all([syncUp(rec), syncUp(rec)]);
  expect(a).toBe(b);
  expect(a).toEqual({ sent: 0, index: [] });
  expect(fetch.mock.calls.filter(([, init]) => init?.method === 'POST')).toHaveLength(1);
  expect(rec.unsynced).toHaveLength(1);
});
