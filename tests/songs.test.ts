import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { KeysApp } from '../src/app';
import { MOVE_STEPS, describeMove, runMove } from '../src/lab/songMoves';
import { stickName } from '../src/piano/songPlayer';
import { encodeWav, wavLength } from '../src/piano/wav';
import type { DemoTransport } from '../src/transport/demo';
import type { KeyValueStore } from '../src/util/storage';

beforeEach(() => {
  vi.useFakeTimers();
  vi.spyOn(console, 'warn').mockImplementation(() => {});
});
afterEach(() => {
  vi.restoreAllMocks();
  vi.useRealTimers();
});
const tick = (ms: number) => vi.advanceTimersByTimeAsync(ms);
const memory = (): KeyValueStore => {
  const map = new Map<string, string>();
  return { get: (k) => map.get(k) ?? null, set: (k, v) => void map.set(k, v) };
};

/** Songs 1 to 4, with the piano on the first and Keys knowing it. */
const ready = async (count = 4) => {
  const store = memory();
  const app = new KeysApp('demo', store);
  const link = app.rig.transport as DemoTransport;
  const { piano } = link;
  const connecting = app.connect('demo');
  await tick(3000);
  expect(await connecting).toBe(true);
  for (let i = 0; i < count; i++) app.songs.add();
  app.songs.here(0);
  piano.received.length = 0;
  /** What the app sent to the song switches: T, N and P, R for back to start, F and B for a move, f and b for its repeats. */
  const sent = () => piano.received.map((m) => ({ '01 00 05 05': 'T', '01 00 05 0b': 'N', '01 00 05 0a': 'P', '01 00 05 02': 'R', '01 00 05 01': m[12] ? 'f' : 'F', '01 00 05 00': m[12] ? 'b' : 'B' })[
    m[7] === 0x12 ? [...m.slice(8, 12)].map((b) => b.toString(16).padStart(2, '0')).join(' ') : ''] ?? '').join('');
  return { app, store, songs: app.songs, piano, sent };
};
const run = async (job: Promise<void>) => { await tick(20_000); await job; };

describe('songs on the USB stick', () => {
  it('names files so that each keeps its place', () => expect([stickName(0), stickName(11)]).toEqual(['R068_001.wav', 'R068_012.wav']));

  it('steps to a song and starts it', async () => {
    const { songs, piano, sent } = await ready();
    await run(songs.play(2));
    expect(sent()).toBe('NNT');
    expect([piano.songSlot, piano.get('recorderPlay'), songs.at, songs.playing, songs.busy]).toEqual([2, 1, 2, true, false]);
    expect(songs.since).not.toBeNull();
    expect(piano.violations).toEqual([]);
  });

  it('stops a playing song before it steps, as the piano would only stop on Next', async () => {
    const { songs, piano, sent } = await ready();
    await run(songs.play(3));
    piano.received.length = 0;
    await run(songs.play(1));
    expect(sent()).toBe('TPPT');
    expect([piano.songSlot, piano.get('recorderPlay')]).toEqual([1, 1]);
  });

  it('next plays on when a song plays, and only chooses when none does', async () => {
    const { songs, piano } = await ready();
    await run(songs.step(1));
    expect([piano.songSlot, piano.get('recorderPlay')]).toEqual([1, 0]);
    await run(songs.start());
    await run(songs.step(1));
    expect([piano.songSlot, piano.get('recorderPlay')]).toEqual([2, 1]);
  });

  it('never steps past either end, where the silent helper files are', async () => {
    const { songs, piano, sent } = await ready(2);
    await run(songs.step(-1));
    await run(songs.play(1));
    piano.received.length = 0;
    await run(songs.step(1));
    expect(sent()).toBe('');
    expect(piano.songSlot).toBe(1);
  });

  it('a newer tap takes over, and the count stays right', async () => {
    const { songs, piano } = await ready();
    const first = songs.play(3);
    await tick(600); // on its way
    const second = songs.play(0);
    await run(first);
    await second;
    expect([songs.at, piano.songSlot, piano.get('recorderPlay'), songs.busy]).toEqual([0, 0, 1, false]);
  });

  it('a pause while a song starts leaves it paused', async () => {
    for (const ms of [0, 5, 40, 100, 200, 400]) {
      const { songs, piano } = await ready();
      const playing = songs.play(0);
      await tick(ms);
      const stopped = songs.pause();
      await run(stopped);
      await playing;
      expect([ms, piano.get('recorderPlay'), songs.playing]).toEqual([ms, 0, false]);
    }
  });

  it('asks which song is on before it can choose one', async () => {
    const { songs, sent } = await ready();
    songs.at = null;
    await run(songs.play(2));
    expect(songs.error).toContain('which song');
    expect(sent()).toBe('');
    songs.here(1);
    await run(songs.play(2));
    expect(sent()).toBe('NT');
  });

  it('plays nothing after the piano was away, as it may be back on its own recording', async () => {
    const { songs, piano, sent } = await ready();
    await run(songs.play(1));
    await run(songs.pause());
    piano.received.length = 0;
    songs.linkLost();
    await run(songs.play(1));
    expect(songs.error).toContain('which song');
    expect(sent()).toBe('');
    songs.stayedOn();
    await run(songs.play(2));
    expect([sent(), songs.at]).toEqual(['NT', 2]);
  });

  it('looks for a song one place further on when the player hears nothing', async () => {
    const { songs, piano } = await ready();
    piano.songSlot = 7;
    await run(songs.hunt());
    expect([piano.songSlot, piano.get('recorderPlay'), songs.at]).toEqual([0, 1, null]);
  });

  it('goes on counting where it was paused', async () => {
    const { songs } = await ready();
    await run(songs.play(0)); // 20 s
    const pausing = songs.pause();
    await tick(1000);
    await pausing;
    const at = songs.elapsed();
    expect(at).toBeGreaterThan(19_500);
    expect(at).toBeLessThan(20_500);
    expect([songs.playing, songs.paused]).toEqual([false, true]);
    await tick(60_000);
    await run(songs.check());
    expect(songs.elapsed()).toBe(at);
    await run(songs.start());
    expect(songs.elapsed()).toBeGreaterThan(at + 19_500);
    expect(songs.elapsed()).toBeLessThan(at + 20_500);
  });

  it('stop pauses, then goes back to the start of the same song', async () => {
    const { songs, piano, sent } = await ready();
    await run(songs.play(2));
    piano.received.length = 0;
    await run(songs.stop());
    expect(sent()).toBe('TR');
    expect([piano.songSlot, songs.at, piano.get('recorderPlay'), songs.elapsed(), songs.paused]).toEqual([2, 2, 0, 0, false]);
  });

  it('a tap moves once, and a held button goes on until it is let go', async () => {
    const { songs, piano, sent } = await ready();
    await run(songs.play(0));
    piano.received.length = 0;
    const tap = songs.wind(1);
    songs.release();
    await run(tap);
    expect(sent()).toBe('F');
    expect([songs.playing, songs.moved, songs.busy]).toEqual([true, true, false]);
    piano.received.length = 0;
    const hold = songs.wind(-1);
    await tick(1050);
    expect([songs.winding, songs.busy]).toEqual([-1, true]);
    songs.release();
    await run(hold);
    expect(sent()).toMatch(/^Bb{6,10}$/);
    expect(piano.violations).toEqual([]);
  });

  it('does not know the time after a move, until the song starts over', async () => {
    const { songs } = await ready();
    const tap = async () => { const job = songs.wind(1); songs.release(); await run(job); };
    await tap(); // while silent
    expect([songs.paused, songs.moved]).toEqual([true, true]);
    await run(songs.start());
    await run(songs.pause());
    expect(songs.moved).toBe(true);
    await run(songs.stop());
    expect([songs.paused, songs.moved, songs.elapsed()]).toEqual([false, false, 0]);
    await tap();
    await run(songs.play(1));
    expect(songs.moved).toBe(false);
  });

  it('does not break into a song being chosen, and quick taps all count', async () => {
    const { songs, piano, sent } = await ready();
    const playing = songs.play(2);
    await tick(300);
    await songs.wind(1);
    await run(playing);
    expect([sent(), songs.at, songs.winding]).toEqual(['NNT', 2, 0]);
    piano.received.length = 0;
    const taps = [];
    for (let i = 0; i < 3; i++) { taps.push(songs.wind(1)); songs.release(); await tick(150); }
    await run(Promise.all(taps).then(() => {}));
    expect(sent()).toBe('FFF');
  });

  /** Song 1 of 180 s, as on the simulated stick, and a piano that jumps this far. */
  const measured = async (on: number, back = on) => {
    const all = await ready();
    all.piano.songJump = { on, back };
    all.songs.setLength(0, 180_000);
    const job = all.songs.measure(60_000);
    await tick(150_000);
    await job;
    return all;
  };

  it.each([[5000, 5000], [3000, 3000], [1000, 1000], [10_000, 10_000], [2500, 5000], [4000, 2000]])(
    'measures how far one press goes: %i ms on, %i ms back', async (on, back) => {
      const { songs, piano, store } = await measured(on, back);
      expect(songs.error).toBeNull();
      expect(Math.abs(songs.jump!.on - on)).toBeLessThan(on * 0.03);
      expect(Math.abs(songs.jump!.back - back)).toBeLessThan(back * 0.12);
      // Was silent before, so it waits at the place, and the clock is right.
      expect([songs.playing, songs.moved, songs.busy, songs.measuring, songs.heading]).toEqual([false, false, false, false, null]);
      expect(Math.abs(piano.songPosition - 60_000)).toBeLessThan(on / 2 + 2000);
      expect(Math.abs(piano.songPosition - songs.elapsed())).toBeLessThan(2000);
      expect(new KeysApp('demo', store).songs.jump).toEqual(songs.jump);
      expect(piano.violations).toEqual([]);
    });

  it('seeks on and back, playing or paused, and the clock stays right', async () => {
    const { songs, piano } = await measured(5000);
    const go = async (to: number, playing: boolean) => {
      const before = Date.now();
      const job = songs.seek(to);
      expect(songs.heading).toBe(to);
      while (songs.busy) await tick(50);
      await job;
      const late = playing ? Date.now() - before : 0;
      expect(Math.abs(piano.songPosition - Math.min(to, 179_000))).toBeLessThan(5000 + late);
      expect(Math.abs(piano.songPosition - songs.elapsed())).toBeLessThan(1500);
      expect([songs.playing, piano.get('recorderPlay') === 1, songs.moved]).toEqual([playing, playing, false]);
    };
    for (const to of [120_000, 100_000, 10_000, 175_000]) await go(to, false);
    await run(songs.seek(0));
    expect([piano.songPosition, songs.elapsed(), songs.paused]).toEqual([0, 0, false]);
    await run(songs.start());
    for (const to of [90_000, 80_000, 5000, 150_000]) await go(to, true);
  });

  it('a second seek takes over from the first, and the song still plays on', async () => {
    const { songs, piano } = await measured(5000);
    await run(songs.start());
    void songs.seek(10_000); // goes back to the start first
    while (piano.get('recorderPlay')) await tick(20);
    const job = songs.seek(100_000);
    while (songs.busy) await tick(50);
    await job;
    expect(piano.get('recorderPlay')).toBe(1);
    expect(Math.abs(piano.songPosition - 100_000)).toBeLessThan(9000);
    const seeking = songs.seek(20_000);
    await tick(300);
    await run(songs.pause());
    await seeking;
    expect(piano.get('recorderPlay')).toBe(0); // a pause is a pause
  });

  it('a seek right after a pause waits for it, and one during a change of song is dropped', async () => {
    const { songs, piano } = await measured(5000);
    await run(songs.start());
    const pausing = songs.pause();
    const seeking = songs.seek(120_000);
    await tick(10_000);
    await Promise.all([pausing, seeking]);
    expect(piano.get('recorderPlay')).toBe(0);
    expect(Math.abs(piano.songPosition - 120_000)).toBeLessThan(3500);
    const other = songs.play(2);
    const late = songs.seek(60_000);
    await tick(1500);
    await Promise.all([other, late]);
    expect([songs.at, piano.songSlot, piano.get('recorderPlay')]).toEqual([2, 2, 1]);
    expect(piano.songPosition).toBeLessThan(2000);
  });

  it('plays on from the place when it played before measuring, and a tap keeps the time', async () => {
    const { songs, piano } = await ready();
    songs.setLength(0, 180_000);
    await run(songs.start());
    const job = songs.measure(60_000);
    expect(songs.measuring).toBe(true);
    while (songs.busy) await tick(50);
    await job;
    expect([songs.playing, piano.get('recorderPlay')]).toEqual([true, 1]);
    const before = songs.elapsed();
    const tap = songs.wind(-1);
    songs.release();
    await tick(500);
    await tap;
    expect(songs.moved).toBe(false);
    expect(Math.abs(songs.elapsed() - (before + 500 - 3000))).toBeLessThan(200);
  });

  it('stops measuring when told to, and is back at the start', async () => {
    for (const ms of [300, 3000, 8000, 12_000]) {
      const { songs, piano } = await ready();
      songs.setLength(0, 180_000);
      const job = songs.measure(60_000);
      await tick(ms);
      expect(songs.measuring).toBe(true);
      await run(songs.stop());
      await job;
      expect([songs.jump, songs.measuring, songs.busy, songs.moved, piano.get('recorderPlay'), piano.songPosition]).toEqual([null, false, false, false, 0, 0]);
    }
  });

  it('gives up on a piano that does not stop at the end, and asks which song is on', async () => {
    const { songs, piano } = await ready();
    songs.setLength(0, 180_000);
    piano.songLength = 100_000_000;
    const job = songs.measure(60_000);
    await tick(90_000);
    await job;
    expect(songs.error).toContain('could not measure');
    expect([songs.jump, songs.sure, songs.measuring, piano.get('recorderPlay')]).toEqual([null, false, false, 0]);
  });

  it('does not measure with a very short song', async () => {
    const { songs, sent } = await ready();
    songs.setLength(0, 20_000);
    await run(songs.measure(10_000));
    expect([songs.error?.includes('too short'), sent()]).toEqual([true, '']);
  });

  it('lets go when the piano goes away', async () => {
    const { app, songs } = await ready();
    await run(songs.play(0));
    const hold = songs.wind(1);
    await tick(300);
    (app.rig.transport as DemoTransport).drop();
    await tick(5000);
    await hold;
    expect([songs.winding, songs.busy]).toEqual([0, false]);
    expect(songs.error).not.toBeNull();
  });

  it('a stop on the last song keeps its place, and a tap during it cannot upset the count', async () => {
    for (const ms of [0, 100, 200, 300, 500, 700, 900]) {
      const { songs, piano } = await ready();
      piano.songSlots = 4;
      await run(songs.play(3));
      const stopping = songs.stop();
      await tick(ms);
      const playing = songs.play(1);
      await run(playing);
      await stopping;
      expect([ms, songs.at, piano.songSlot, piano.get('recorderPlay')]).toEqual([ms, 1, 1, 1]);
    }
  });

  it('counts from 0 in another song, and after one has ended', async () => {
    const { songs, piano } = await ready();
    await run(songs.play(0));
    await run(songs.pause());
    await run(songs.step(1));
    expect(songs.elapsed()).toBe(0);
    await run(songs.start());
    piano.panelSet('recorderPlay', 0);
    await run(songs.check());
    expect([songs.elapsed(), songs.paused]).toEqual([0, false]);
  });

  it('notices when a song ends', async () => {
    const { songs, piano } = await ready();
    await run(songs.play(0));
    piano.panelSet('recorderPlay', 0);
    await run(songs.check());
    expect([songs.playing, songs.since]).toEqual([false, null]);
  });

  it('says so when a song will not start', async () => {
    const { songs, piano } = await ready();
    piano.stuck.add('recorderPlay');
    vi.spyOn(piano as unknown as { store: () => void }, 'store').mockImplementation(() => {});
    await run(songs.play(0));
    expect(songs.error).toContain('did not start');
    expect([songs.playing, songs.busy]).toEqual([false, false]);
  });

  it('keeps titles and the place for next time, but is not sure of the place', async () => {
    const { app, store, songs } = await ready();
    songs.rename(1, '  Autumn Leaves ');
    await run(songs.play(1));
    const again = new KeysApp('demo', store).songs;
    expect([again.titles, again.name(1), again.name(2), again.at, again.sure]).toEqual([['', 'Autumn Leaves', '', ''], 'Autumn Leaves', 'Song 3', 1, false]);
    expect(songs.sure).toBe(true);
    (app.rig.transport as DemoTransport).piano.powerCycle();
    songs.linkLost();
    expect([songs.at, songs.sure]).toEqual([1, false]);
  });

  it('remembers how long a song is, where its file went through Keys', async () => {
    const { store, songs } = await ready(3);
    songs.setLength(1, wavLength(encodeWav([new Float32Array(44_100 * 3)])));
    const again = new KeysApp('demo', store).songs;
    expect([0, 1, 2, 9].map((i) => again.lengthOf(i))).toEqual([null, 3000, null, null]);
    again.removeLast();
    again.removeLast();
    again.add();
    expect(again.lengthOf(1)).toBeNull(); // another song now
  });

  it('forgets the place when its song is removed', async () => {
    const { songs } = await ready(2);
    await run(songs.play(1));
    songs.removeLast();
    expect([songs.titles.length, songs.at]).toEqual([1, null]);
  });

  it('starts empty from storage it cannot read', () => {
    for (const json of ['{', 'null', '[]', '{"titles":5}', '{"titles":[1],"at":4}', '{"titles":["a"],"lengths":{"0":"x"}}', '{"jump":{"on":0,"back":"x"}}']) {
      const { songs } = new KeysApp('demo', { get: (k) => (k === 'keys.songs' ? json : null), set: () => {} });
      expect(songs.at).toBeNull();
    }
  });

  it('Panic stops the song', async () => {
    const { app, songs, piano } = await ready();
    await run(songs.play(0));
    app.panic();
    await tick(5000);
    expect(piano.get('recorderPlay')).toBe(0);
  });
});

describe('files for the stick', () => {
  const samples = (wav: ArrayBuffer) => [...new Int16Array(wav, 44)];
  it('are 44.1 kHz, 16-bit and stereo', () => {
    const wav = encodeWav([Float32Array.of(0, 0.5, -1), Float32Array.of(0.25, -0.5, 1)]);
    const view = new DataView(wav);
    const text = (at: number) => String.fromCharCode(...new Uint8Array(wav, at, 4));
    expect([text(0), text(8), text(12), text(36)]).toEqual(['RIFF', 'WAVE', 'fmt ', 'data']);
    expect([view.getUint32(4, true), view.getUint16(20, true), view.getUint16(22, true), view.getUint32(24, true), view.getUint32(28, true), view.getUint16(32, true), view.getUint16(34, true), view.getUint32(40, true)])
      .toEqual([wav.byteLength - 8, 1, 2, 44100, 176400, 4, 16, 12]);
    expect(samples(wav)).toEqual([0, 8192, 16384, -16384, -32768, 32767]);
  });
  it('play one channel on both sides', () => expect(samples(encodeWav([Float32Array.of(0.5)]))).toEqual([16384, 16384]));
  it('are turned down when too loud, not clipped', () =>
    expect(samples(encodeWav([Float32Array.of(2, 1, -2)]))).toEqual([32767, 32767, 16384, 16384, -32768, -32768]));
});

describe('moving within a song, in Lab', () => {
  it('presses once, or as a held button, and leaves the song playing', async () => {
    const { app, piano } = await ready();
    const { session } = app.rig;
    const moves = () => piano.received.filter((m) => m[7] === 0x12 && m[10] === 5 && m[11] < 3).map((m) => `${m[11]}:${m[12]}`);
    piano.panelSet('recorderPlay', 1);
    await run(runMove(session, MOVE_STEPS[0]));
    expect(moves()).toEqual(['1:0']);
    piano.received.length = 0;
    await run(runMove(session, MOVE_STEPS[5]));
    expect(moves()).toEqual(['0:0', ...Array(9).fill('0:1')]);
    expect(piano.get('recorderPlay')).toBe(1);
    expect(piano.violations).toEqual([]);
  });
  it('says in the report how far it went', () => {
    expect(describeMove(MOVE_STEPS[1], 'Jumped ahead', '40', '55')).toBe('Forward held, while playing (10 times): jumped ahead, from 40 to 55.');
    expect(describeMove(MOVE_STEPS[0], 'Silence', '', '')).toBe('Forward once, while playing: silence.');
  });
});
