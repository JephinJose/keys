import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { KeysApp } from '../src/app';
import { GS_SOUNDS } from '../src/data/sounds';
import { detectHost, midiWebLink } from '../src/host';
import { roundTrip, summarize, tuneGap } from '../src/lab/timing';
import { SPEAKER_CANDIDATES, findSpeakerSwitch } from '../src/lab/speakerSearch';
import { LIGHT_CANDIDATES, currentTone, restoreTone, tryLight } from '../src/lab/lightTest';
import {
  SONG_STEPS, answersFor, comparePair, describeDelays, describeSong, readSong, runSongStep, skipReason, startTimed, stopSong, watchStatus,
  type AskedStep, type SongReading,
} from '../src/lab/usbSongs';
import { isKnownTone } from '../src/protocol/tones';
import { applyAndVerify } from '../src/piano/recall';
import { toHex } from '../src/protocol/bytes';
import type { FakeOptions } from '../src/sim/fakeFp30';
import type { DemoTransport } from '../src/transport/demo';

beforeEach(() => {
  vi.useFakeTimers();
  vi.spyOn(console, 'warn').mockImplementation(() => {});
});
afterEach(() => {
  vi.restoreAllMocks();
  vi.useRealTimers();
});
const tick = (ms: number) => vi.advanceTimersByTimeAsync(ms);
const run = async <T>(p: Promise<T>, ms = 30_000): Promise<T> => {
  await tick(ms);
  return p;
};

const connected = async (options: Partial<FakeOptions> = {}) => {
  const app = new KeysApp('demo', { get: () => null, set: () => {} });
  const link = app.rig.transport as DemoTransport;
  Object.assign(link.piano.options, options);
  expect(await run(app.connect('demo'), 3000)).toBe(true);
  return { app, link, piano: link.piano, ...app.rig };
};
const wurly = GS_SOUNDS.find((s) => s.name === 'Wurly 200')!;

describe('sound list', () => {
  it('has the documented sounds', () => {
    expect(GS_SOUNDS).toHaveLength(357);
    expect(GS_SOUNDS.filter((s) => s.set === 'Drums')).toHaveLength(9);
    expect(wurly).toMatchObject({ pc: 5, msb: 25, lsb: 64, set: 'Roland' });
    expect(GS_SOUNDS.find((s) => s.name === 'E. Piano 3')).toMatchObject({ pc: 5, msb: 24, lsb: 65 });
  });
});

describe('apply and verify', () => {
  it('confirms settings by reading them back', async () => {
    const { session, piano } = await connected();
    const values = { keyboardMode: 1, transpose: -2, splitLeftTone: { category: 1, index: 0 }, masterTuning: 441.5 };
    expect(await run(applyAndVerify(session, values))).toMatchObject({ failed: [], attempts: 1 });
    expect(piano.get('transpose')).toBe(-2);
    expect(piano.violations).toEqual([]);
  });

  it('retries what did not arrive and names what never does', async () => {
    const { session, piano } = await connected();
    const receive = piano.receive.bind(piano);
    let dropped = 0;
    piano.receive = (b) => {
      const brilliance = b[7] === 0x12 && b[11] === 0x1c;
      const ambience = b[7] === 0x12 && b[11] === 0x1a;
      if (brilliance || (ambience && dropped++ === 0)) return;
      receive(b);
    };
    const result = await run(applyAndVerify(session, { ambience: 4, brilliance: 1 }));
    expect(result).toMatchObject({ failed: ['brilliance'], attempts: 3 });
    expect(piano.get('ambience')).toBe(4);
  });

  it('a silent piano is never reported as applied, even if the old value matches', async () => {
    const { session, piano } = await connected();
    piano.silent = true;
    expect((await run(applyAndVerify(session, { ambience: 2 }))).failed).toEqual(['ambience']);
  });
});

describe('keys guard', () => {
  const ways: [string, (c: Awaited<ReturnType<typeof connected>>) => unknown][] = [
    ['release', ({ guard }) => guard.release()],
    ['page hidden or closed', ({ app }) => app.leave()],
    ['disconnect', ({ app }) => app.disconnect()],
    ['switching to another link', ({ app }) => app.use('web-midi')],
    ['piano stops answering', async ({ piano }) => { piano.silent = true; await tick(8000); }],
    ['link drops and comes back', ({ link }) => link.drop()],
  ];
  it.each(ways)('gives the keys back on: %s', async (_name, exit) => {
    const c = await connected();
    expect(c.guard.take(() => {})).toBe(true);
    await tick(10);
    expect(c.piano.localControl).toBe(false);
    void exit(c);
    await tick(9000);
    expect(c.piano.localControl).toBe(true);
    expect(c.guard.active).toBe(false);
  });

  it('refuses when not connected', () => {
    const app = new KeysApp('demo', { get: () => null, set: () => {} });
    expect(app.rig.guard.take(() => {})).toBe(false);
  });
});

describe('sound audition', () => {
  it('selects the sound and plays the keys through it', async () => {
    const { audition, piano } = await connected();
    expect(audition.play(wurly)).toBe(true);
    expect(piano.received.slice(-4).map(toHex)).toEqual(['B0 7A 00', 'B0 00 19', 'B0 20 40', 'C0 04']);
    piano.keyDown(60);
    piano.keyDown(64);
    await tick(10);
    expect([...piano.gsNotes]).toEqual(['1:60', '1:64']);
    piano.keyUp(60);
    await tick(10);
    expect([...piano.gsNotes]).toEqual(['1:64']);
  });

  it.each([
    ['stop', (c: any) => c.audition.stop()],
    ['disconnect', (c: any) => c.app.disconnect()],
    ['link drops and comes back', (c: any) => c.link.drop()],
  ])('leaves no note or pedal hanging on: %s', async (_name, exit) => {
    const c = await connected();
    c.audition.play(wurly);
    c.piano.pedal(true);
    c.piano.keyDown(60);
    await tick(10);
    expect(c.piano.gsNotes.size).toBe(1);
    expect(c.piano.gsSustain.size).toBe(1);
    exit(c);
    await tick(3000);
    expect(c.piano.gsNotes.size).toBe(0);
    expect(c.piano.gsSustain.size).toBe(0);
    expect(c.piano.localControl).toBe(true);
    expect(c.audition.current).toBeNull();
  });

  it('forwards nothing when no sound is chosen', async () => {
    const { piano } = await connected();
    const count = piano.received.length;
    piano.keyDown(60);
    await tick(10);
    expect(piano.received).toHaveLength(count);
  });
});

describe('timing tests', () => {
  it('computes the statistics', () => {
    const s = summarize(Array.from({ length: 100 }, (_, i) => i + 1), 2);
    expect(s).toEqual({ count: 102, lost: 2, median: 50, p95: 95, worst: 100 });
    expect(summarize([], 3).median).toBeNaN();
  });

  it('gives a verdict', async () => {
    const fast = await connected({ latencyMs: [5, 8] });
    const good = await run(roundTrip(fast.session));
    expect(good.ok).toBe(true);
    expect(good.short.count).toBe(50);
    const slow = await connected({ latencyMs: [20, 45] });
    expect((await run(roundTrip(slow.session))).verdict).toBe('Use a USB cable for hidden sounds.');
  });

  it('gap test tries all gaps and puts everything back', async () => {
    const { session, piano } = await connected();
    piano.panelSet('splitBalance', -7);
    await tick(50);
    const report = await run(tuneGap(session));
    expect(report.results.map((r) => [r.gapMs, r.confirmed])).toEqual([[10, 18], [20, 18], [30, 18], [50, 18]]);
    expect(report).toMatchObject({ restored: true, best: 10 });
    expect(piano.get('splitBalance')).toBe(-7);
    expect(piano.get('ambience')).toBe(2);
    expect(piano.get('masterVolume')).toBe(50);
    expect(session.queue.gapMs).toBe(30);
    expect(piano.violations).toEqual([]);
  });

  it('gap test finds the speed a slow piano needs', async () => {
    const { session, piano } = await connected();
    const receive = piano.receive.bind(piano);
    let last = -Infinity;
    piano.receive = (b) => {
      const tooSoon = b[7] === 0x12 && performance.now() - last < 25;
      if (b[7] === 0x12) last = performance.now();
      if (!tooSoon) receive(b);
    };
    const report = await run(tuneGap(session));
    expect(report).toMatchObject({ best: 30, restored: true });
    expect(report.results[0].failed.length).toBeGreaterThan(0);
  });
});

describe('host detection', () => {
  const win = (navigator: object, extra = {}) => ({ navigator, ...extra }) as unknown as Window;
  const iphone = 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X)';
  const mac = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)';
  const midi = { requestMIDIAccess: () => {} };
  it.each([
    ['midiweb', win({ userAgent: iphone, maxTouchPoints: 5, ...midi }, { midiweb: {} })],
    ['midiweb', win({ userAgent: mac, maxTouchPoints: 5, ...midi })],
    ['bluefy', win({ userAgent: iphone, maxTouchPoints: 5, bluetooth: { setScreenDimEnabled() {} } })],
    ['ios-unsupported', win({ userAgent: mac, maxTouchPoints: 5 })],
    ['browser', win({ userAgent: mac, maxTouchPoints: 0, ...midi, bluetooth: {} })],
    ['unsupported', win({ userAgent: mac, maxTouchPoints: 0 })],
  ])('%s', (kind, w) => expect(detectHost(w).kind).toBe(kind));

  it('builds the MIDIWeb link', () =>
    expect(midiWebLink('https://a.io/keys/')).toBe('midiweb://open-url?url=https%3A%2F%2Fa.io%2Fkeys%2F&fullscreen=1'));
});


describe('finding the speaker switch', () => {
  /** Records the writes the piano gets, and lets one address act as the switch. */
  const withSwitch = (piano: DemoTransport['piano'], at?: number, kind: 'toggle' | 'value' = 'toggle') => {
    const writes: number[] = [];
    const fake = piano as unknown as { write: (address: number, data: Uint8Array) => void };
    const original = fake.write.bind(piano);
    fake.write = (address, data) => {
      writes.push(address);
      if (address !== at) return original(address, data);
      piano.panelSet('speakerMode', kind === 'toggle' ? 1 - piano.get('speakerMode') : data[0]);
    };
    return writes;
  };

  it('tries every likely address, safest first, and leaves the speakers as they were', async () => {
    const { session, piano } = await connected();
    const writes = withSwitch(piano);
    const result = await run(findSpeakerSwitch(session, new AbortController().signal));
    expect(result.found).toBeNull();
    expect(result.restored).toBe(true);
    expect(piano.get('speakerMode')).toBe(1);
    expect(writes.filter((a) => SPEAKER_CANDIDATES.some((c) => c.address === a))[0]).toBe(0x01000110);
    expect(new Set(writes)).toEqual(new Set(SPEAKER_CANDIDATES.map((c) => c.address)));
    expect(result.log.at(-1)).toBe('None of these changed the speakers.');
  });

  it('stops at the first write that works, and switches the speakers back', async () => {
    const { session, piano } = await connected();
    const writes = withSwitch(piano, 0x0100050d);
    const result = await run(findSpeakerSwitch(session, new AbortController().signal));
    expect(result.found).toEqual({ address: 0x0100050d, kind: 'toggle' });
    expect([result.restored, piano.get('speakerMode')]).toEqual([true, 1]);
    expect(writes).not.toContain(0x0100050e);
    expect(writes.filter((a) => a === 0x0100050d)).toHaveLength(2);
  });

  it('a write-only twin is set back with the old value', async () => {
    const { session, piano } = await connected();
    withSwitch(piano, 0x0100030e, 'value');
    const result = await run(findSpeakerSwitch(session, new AbortController().signal));
    expect(result.found).toEqual({ address: 0x0100030e, kind: 'write' });
    expect([result.restored, piano.get('speakerMode')]).toEqual([true, 1]);
  });

  it('can be stopped', async () => {
    const { session, piano } = await connected();
    const writes = withSwitch(piano);
    const abort = new AbortController();
    const search = findSpeakerSwitch(session, abort.signal);
    await tick(1500);
    abort.abort();
    const result = await run(search);
    expect(result.log.at(-1)).toBe('Stopped.');
    expect(writes.length).toBeLessThan(SPEAKER_CANDIDATES.length);
  });
});

describe('tone lights off', () => {
  it('sends only tones that are in no group, and puts the player tone back', async () => {
    const { session, piano } = await connected();
    piano.panelSet('tone', { category: 1, index: 2 });
    await tick(50);
    const own = await run(currentTone(session));
    expect(own).toEqual({ category: 1, index: 2 });
    for (const candidate of LIGHT_CANDIDATES) {
      const [category, , index] = candidate.bytes;
      expect(isKnownTone({ category, index })).toBe(false);
      expect(await run(tryLight(session, candidate))).toMatch(/^\d+ \d+ \d+$/);
      expect(await run(restoreTone(session, own!))).toBe(true);
      expect(piano.get('tone')).toEqual(own);
    }
  });
});

describe('WAV files on a USB stick', () => {
  /** A piano with songs 1 to 3 on its stick that takes the commands of other Roland pianos. */
  const withStick = (piano: DemoTransport['piano']) => {
    const fake = piano as unknown as { write: (address: number, data: Uint8Array) => void; memory: Map<number, number> };
    const original = fake.write.bind(piano);
    const stick = { song: 1, writes: [] as number[] };
    const choose = (song: number) => {
      stick.song = Math.min(3, Math.max(1, song));
      [2, 0, stick.song].forEach((byte, i) => fake.memory.set(0x01000210 + i, byte));
    };
    const start = (song: number) => { choose(song); piano.panelSet('recorderPlay', 1); };
    fake.write = (address, data) => {
      stick.writes.push(address);
      if (address === 0x0100050a) start(stick.song - 1);
      else if (address === 0x0100050b) start(stick.song + 1);
      else if (address === 0x01000210) choose(data[2]);
      else if (address === 0x01000505) piano.panelSet('recorderPlay', 1 - piano.get('recorderPlay'));
      else original(address, data);
    };
    return { stick, start };
  };
  const pairOf = async (session: Parameters<typeof readSong>[0], start: (song: number) => void) => {
    start(1);
    const first = await run(readSong(session));
    start(2);
    return { first, second: await run(readSong(session)) };
  };
  const reading = (number: number[] | null): SongReading => ({ playing: 1, position: 0, number });

  it('runs every command, and reads what the piano says after each', async () => {
    const { session, piano } = await connected();
    const { stick, start } = withStick(piano);
    const pair = await pairOf(session, start);
    expect(comparePair(pair)).toBe('Between the two songs, the song number changed.');
    const seen: Record<string, [number, number | null]> = {};
    for (const step of SONG_STEPS.filter((s): s is AskedStep => s !== 'delay')) {
      const result = await run(runSongStep(session, step, pair));
      seen[step] = [stick.song, result.reading.playing];
    }
    expect(seen).toEqual({ stop: [2, 0], play: [2, 1], switch: [2, 0], previous: [1, 1], next: [2, 1], number: [1, 1] });
  });

  it('chooses the song that is not up, by a number the piano gave itself', async () => {
    const { session, piano } = await connected();
    const { stick, start } = withStick(piano);
    const pair = await pairOf(session, start);
    start(1);
    const result = await run(runSongStep(session, 'number', pair));
    expect(result).toMatchObject({ sent: 'Song number (01000210 = 2 0 2), then play', question: 'Does the second of your two songs play?' });
    expect(stick.song).toBe(2);
  });

  it('leaves out the steps that can tell us nothing', () => {
    const pair = { first: reading([2, 0, 1]), second: reading([2, 0, 2]) };
    const steps = (heard: Parameters<typeof skipReason>[1], p = pair) => SONG_STEPS.filter((s) => !skipReason(s, heard, p));
    expect(steps({ stop: 'Yes', play: 'Yes' })).toEqual(['stop', 'play', 'delay', 'previous', 'next', 'number']);
    expect(steps({ stop: 'Nothing happened' })).toEqual(['stop', 'switch', 'previous', 'next', 'number']);
    expect(steps({ stop: 'Yes', play: 'A built-in song' })).toEqual(['stop', 'play', 'switch', 'previous', 'next', 'number']);
    expect(steps({}, { first: reading([2, 0, 1]), second: reading([2, 0, 1]) })).not.toContain('number');
    expect(steps({}, { first: reading(null), second: reading([2, 0, 1]) })).not.toContain('number');
  });

  it('offers "started over" only where a song can be chosen', () => {
    expect(answersFor('stop')).not.toContain('The same song started over');
    expect(answersFor('previous')).toContain('The same song started over');
  });

  it('lists the status bytes that move while a song plays', async () => {
    const { session, piano } = await connected();
    const still = await run(watchStatus(session));
    expect(still).toContain('Nothing moved');
    const watching = watchStatus(session);
    for (let second = 1; second <= 4; second++) {
      await tick(900);
      piano.panelSet('playbackBar', second);
      await tick(100);
    }
    expect(await run(watching)).toBe('Moved while the song played, one read a second: 01000106: 0 1 2 3 4.');
  });

  it('says so when the piano does not answer', async () => {
    const { session, piano } = await connected();
    piano.silent = true;
    const watching = watchStatus(session);
    expect(await run(watching)).toBe('The piano did not say how far the song is.');
  });

  it('starts a timed song from silence, and reports the spread', async () => {
    const { session, piano } = await connected();
    withStick(piano).start(1);
    const timing = startTimed(session);
    await tick(1000);
    expect(piano.get('recorderPlay')).toBe(0);
    const before = performance.now();
    await tick(1000);
    expect(piano.get('recorderPlay')).toBe(1);
    expect(await timing).toBeGreaterThan(before);
    expect(describeDelays([800, 950, 870])).toBe('Start delay: 0.80, 0.95, 0.87 s, 0.15 s apart at most. This includes the time to react and tap.');
  });

  it('stops the song', async () => {
    const { session, piano } = await connected();
    withStick(piano).start(1);
    await run(stopSong(session));
    expect(piano.get('recorderPlay')).toBe(0);
  });

  it('says what could not be read', () =>
    expect(describeSong({ playing: null, position: null, number: null })).toBe('no answer, position no answer, song number no answer'));
});
