import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { Recorder, SET_PAUSE_MS } from '../src/piano/recorder';

const on = (n: number) => Uint8Array.of(0x90, n, 80);
const off = (n: number) => Uint8Array.of(0x80, n, 0);
const session = { queue: { send: async () => {} }, transport: { state: 'connected' } };

beforeEach(() => {
  vi.useFakeTimers();
  const data = new Map<string, string>();
  vi.stubGlobal('localStorage', { getItem: (k: string) => data.get(k) ?? null, setItem: (k: string, v: string) => void data.set(k, v) });
});
afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); });

it('a set makes a take each time the piano is played after 30 s of quiet', () => {
  const rec = new Recorder(() => session as never, () => {});
  rec.startSet();
  rec.take(on(60)); // nothing is recorded before the first key
  vi.advanceTimersByTime(500);
  rec.take(off(60));
  vi.advanceTimersByTime(SET_PAUSE_MS);
  expect(rec.startedAt).toBeNull();
  expect(rec.recordings).toHaveLength(1);
  expect(rec.recordings[0]).toMatchObject({ folder: rec.set, ms: 1500 });
  expect(rec.recordings[0].name).toMatch(/^Take 1 · /);
  rec.take(on(62));
  rec.stop();
  expect(rec.recordings).toHaveLength(2);
  expect(rec.recordings[0].name).toMatch(/^Take 2 · /);
  expect(rec.set).toBeNull();
});

it('a recording starts at the first note, not at the tap', () => {
  const rec = new Recorder(() => session as never, () => {});
  rec.start();
  vi.advanceTimersByTime(4000);
  rec.take(Uint8Array.of(0xb0, 64, 127)); // pedal down before playing
  vi.advanceTimersByTime(1000);
  rec.take(on(60));
  vi.advanceTimersByTime(2000);
  rec.take(off(60));
  rec.stop();
  const [r] = rec.recordings;
  expect(r.events.map(([t]) => t)).toEqual([0, 0, 2000]);
  expect(r.ms).toBe(2000);
});
