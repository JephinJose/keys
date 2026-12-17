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

it('a take keeps the sound it was played with, plays with it, then puts the current one back', async () => {
  const tone = { values: { keyboardMode: 0 }, expanded: null, preset: 'Strings' };
  const now = { values: { keyboardMode: 1 }, expanded: null, preset: 'Split' };
  const hooks = { capture: vi.fn(() => tone), apply: vi.fn(async () => true), restore: vi.fn(), through: vi.fn(() => false) };
  const rec = new Recorder(() => session as never, () => {}, hooks as never);
  rec.start();
  rec.take(on(60));
  rec.stop();
  expect(rec.recordings[0].setup).toEqual(tone);
  hooks.capture.mockReturnValue(now);
  await rec.play(rec.recordings[0]);
  expect(hooks.apply).toHaveBeenCalledWith(tone);
  vi.advanceTimersByTime(rec.recordings[0].ms + 100);
  expect(rec.paused).toBe(true); // it waits at the end, like a player
  expect(hooks.restore).not.toHaveBeenCalled();
  rec.stopPlaying();
  expect(rec.playing).toBeNull();
  expect(hooks.restore).toHaveBeenCalledWith(now);
});

it('seeking lets go of held keys and goes on from the new place, pedal included', async () => {
  const sent: number[][] = [];
  const s = { queue: { send: async (m: Uint8Array) => void sent.push([...m]) }, transport: { state: 'connected' } };
  const rec = new Recorder(() => s as never, () => {});
  const take = { id: 't', at: 0, ms: 4000, events: [[0, 0xb0, 64, 127], [100, 0x90, 60, 80], [3000, 0x90, 64, 80], [3500, 0x80, 64, 0]] as never };
  await rec.play(take);
  vi.advanceTimersByTime(200);
  sent.length = 0;
  rec.seek(2900);
  expect(sent).toContainEqual([0x80, 60, 0]); // the held key is let go
  expect(sent).toContainEqual([0xb0, 64, 127]); // the pedal is down at 2.9 s
  sent.length = 0;
  vi.advanceTimersByTime(150);
  expect(sent).toEqual([[0x90, 64, 80]]);
  rec.pause();
  expect(rec.position).toBe(2900 + 150);
  expect(sent).toContainEqual([0x80, 64, 0]);
});
