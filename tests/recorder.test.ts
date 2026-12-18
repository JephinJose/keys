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

it('leaves out damaged recordings instead of failing to start', () => {
  const good = { id: 'g', at: 1, ms: 10, events: [[0, 0x90, 60, 80]] };
  localStorage.setItem('keys.recordings', JSON.stringify([good, null, { id: 'x' }, { ...good, id: 'y', events: [['a']] }]));
  expect(new Recorder(() => session as never, () => {}).recordings.map((r) => r.id)).toEqual(['g']);
  localStorage.setItem('keys.recordings', 'null');
  expect(new Recorder(() => session as never, () => {}).recordings).toEqual([]);
  localStorage.setItem('keys.recordings', '{broken');
  expect(new Recorder(() => session as never, () => {}).recordings).toEqual([]);
});

it('a lost link pauses playback, and what it left sounding is silenced when the link is back', async () => {
  const sent: number[][] = [];
  const s = { queue: { send: async (m: Uint8Array) => void sent.push([...m]) }, transport: { state: 'connected' } };
  const rec = new Recorder(() => s as never, () => {});
  const take = { id: 't', at: 0, ms: 4000, events: [[0, 0x90, 60, 80], [3000, 0x80, 60, 0]] as never };
  await rec.play(take);
  vi.advanceTimersByTime(1000);
  s.transport.state = 'disconnected';
  rec.linkLost();
  expect([rec.paused, rec.position]).toEqual([true, 1000]);
  sent.length = 0;
  vi.advanceTimersByTime(5000);
  expect(sent).toEqual([]); // nothing goes out into a dead link
  s.transport.state = 'connected';
  rec.linkBack();
  expect(sent).toEqual([[0xb0, 64, 0], [0xb0, 123, 0]]);
  sent.length = 0;
  rec.linkBack();
  expect(sent).toEqual([]); // only once
  rec.resume();
  vi.advanceTimersByTime(2000);
  expect(sent).toContainEqual([0x80, 60, 0]);
});

const speaker = (works = true) => ({ start: vi.fn(() => works), play: vi.fn(), silence: vi.fn() });

it('without a piano, a take plays on this device, as it is', async () => {
  const sent: number[][] = [];
  const s = { queue: { send: async (m: Uint8Array) => void sent.push([...m]) }, transport: { state: 'disconnected' } };
  const hooks = { capture: vi.fn(), apply: vi.fn(async () => true), restore: vi.fn(), through: vi.fn(() => false) };
  const phone = speaker();
  const rec = new Recorder(() => s as never, () => {}, hooks as never, phone);
  const take = { id: 't', at: 0, ms: 3000, events: [[0, 0xb0, 64, 127], [100, 0x90, 60, 80], [2000, 0x80, 60, 0]] as never, setup: { values: {}, expanded: null } };
  expect(await rec.play(take)).toBe(true);
  expect([phone.start.mock.calls.length, rec.here, hooks.apply.mock.calls.length]).toEqual([1, true, 0]);
  vi.advanceTimersByTime(500);
  rec.linkLost(); // a piano that comes and goes has nothing to do with it
  expect(rec.paused).toBe(false);
  expect(phone.play.mock.calls.map(([m]) => [...m])).toEqual([[0xb0, 64, 127], [0x90, 60, 80]]);
  rec.pause();
  expect(phone.play.mock.calls.map(([m]) => [...m])).toContainEqual([0x80, 60, 0]); // let go on the phone too
  rec.resume();
  expect(phone.start).toHaveBeenCalledTimes(2);
  rec.stopPlaying();
  expect([phone.silence.mock.calls.length, rec.here, sent, hooks.restore.mock.calls.length]).toEqual([1, false, [], 0]);
});

it('says so when this device cannot play sound', async () => {
  const s = { queue: { send: async () => {} }, transport: { state: 'disconnected' } };
  const take = { id: 't', at: 0, ms: 1000, events: [[0, 0x90, 60, 80]] as never };
  const rec = new Recorder(() => s as never, () => {}, undefined, speaker(false));
  expect([await rec.play(take), rec.playing]).toEqual([false, null]);
  expect(rec.error).toMatch(/cannot play sound/);
  expect(await new Recorder(() => s as never, () => {}).play(take)).toBe(false);
});

it('with a piano, the phone stays quiet', async () => {
  const phone = speaker();
  const rec = new Recorder(() => session as never, () => {}, undefined, phone);
  await rec.play({ id: 't', at: 0, ms: 1000, events: [[0, 0x90, 60, 80]] as never });
  vi.advanceTimersByTime(100);
  expect([rec.here, phone.start.mock.calls.length, phone.play.mock.calls.length]).toEqual([false, 0, 0]);
});
