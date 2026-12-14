import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { PianoSession, type SessionOptions, type SessionStatus } from '../src/piano/session';
import { fromHex, toHex } from '../src/protocol/bytes';
import { noteOn } from '../src/protocol/channel';
import { PARAMS } from '../src/protocol/params';
import { buildDt1 } from '../src/protocol/sysex';
import { FakeFP30, type FakeOptions } from '../src/sim/fakeFp30';
import { DemoTransport } from '../src/transport/demo';

const LOCAL_ON = 'B0 7A 7F';
let warn: ReturnType<typeof vi.spyOn>;

beforeEach(() => {
  vi.useFakeTimers();
  warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
});
afterEach(() => {
  warn.mockRestore();
  vi.useRealTimers();
});

const setup = (fake: Partial<FakeOptions> = {}, options: Partial<SessionOptions> = {}) => {
  const piano = new FakeFP30(fake);
  const link = new DemoTransport(piano);
  const session = new PianoSession(link, options);
  const history: SessionStatus[] = [];
  session.onChange((s) => {
    if (history.at(-1) !== s.status) history.push(s.status);
  });
  return { piano, link, session, history };
};
const tick = (ms: number) => vi.advanceTimersByTimeAsync(ms);
/** Await a promise that needs timers to run. */
const run = async <T>(promise: Promise<T>, ms = 5000): Promise<T> => {
  await tick(ms);
  return promise;
};

describe('connecting', () => {
  it('goes through every state and loads what the piano reports', async () => {
    const { piano, session, history } = setup();
    piano.panelSet('masterVolume', 73);
    piano.panelSet('tone', { category: 1, index: 3 });
    expect(await run(session.connect(), 1000)).toBe(true);
    expect(history).toEqual(['connecting', 'identifying', 'initializing', 'ready']);
    expect(session.state.values).toMatchObject({
      masterVolume: 73, tone: { category: 1, index: 3 }, masterTuning: 440, transpose: 0, metronomeTempo: 120,
    });
    expect(piano.violations).toEqual([]);
  });

  it('turns Local Control on before anything else', async () => {
    const { piano, session } = setup();
    piano.localControl = false; // left over from a crash
    await run(session.connect(), 1000);
    expect(toHex(piano.received[0])).toBe(LOCAL_ON);
    expect(piano.localControl).toBe(true);
  });

  it('does not take an area reply for the answer about its first setting', async () => {
    const { session, piano } = setup();
    await run(session.connect(), 1000);
    piano.silent = true;
    const answer = session.readParam('keyboardMode');
    piano.onSend(buildDt1(PARAMS.keyboardMode.address, Array(0x24).fill(0)));
    expect(await run(answer)).toBeNull();
  });

  it('sends the documented handshake in order', async () => {
    const { piano, session } = setup();
    await run(session.connect(), 1000);
    expect(piano.received.slice(1, 9).map(toHex)).toEqual([
      'F0 7E 10 06 01 F7',
      'F0 41 10 00 00 00 28 12 01 00 03 06 01 75 F7',
      'F0 41 10 00 00 00 28 12 01 00 03 00 00 01 7B F7',
      'F0 41 10 00 00 00 28 11 01 00 01 00 00 00 00 40 3E F7',
      'F0 41 10 00 00 00 28 11 01 00 02 00 00 00 00 7F 7E F7',
      'F0 41 10 00 00 00 28 11 01 00 03 00 00 00 00 20 5C F7',
      'F0 41 10 00 00 00 28 11 01 00 05 00 00 00 00 20 5A F7',
      'F0 41 10 00 00 00 28 11 01 00 07 00 00 00 00 20 58 F7',
    ]);
  });

  it.each([1, 2, 3, 4, 5, 6, 7, 8])('gets there with 40%% of replies lost (seed %i)', async (seed) => {
    const { session } = setup({ dropRate: 0.4, latencyMs: [1, 60], seed });
    expect(await run(session.connect(), 20_000)).toBe(true);
    expect(session.state.values.masterVolume).toBe(50);
  });

  it('a button press during start-up does not count as a loaded area', async () => {
    const { piano, session } = setup();
    const connecting = session.connect();
    await tick(65); // push notifications are on, areas not read yet
    expect(piano.pushEnabled).toBe(true);
    piano.silent = true;
    link(piano, 'F0 41 10 00 00 00 28 12 01 00 02 00 01 7C F7'); // keyboard mode = Split
    await tick(500);
    expect(session.snapshot.status).toBe('initializing');
    piano.silent = false;
    expect(await run(connecting)).toBe(true);
  });

  it('gives up with a useful message after ten unanswered tries', async () => {
    const { piano, session } = setup();
    piano.silent = true;
    const connecting = session.connect();
    await tick(9900);
    expect(session.snapshot.status).toBe('identifying');
    expect(await run(connecting, 200)).toBe(false);
    expect(session.snapshot).toMatchObject({ status: 'disconnected', error: { code: 'no-answer' } });
    expect(piano.received.filter((m) => m[1] === 0x7e)).toHaveLength(10);
  });

  it('keeps the specific reason when the link cannot open, and can try again', async () => {
    const { link, session } = setup();
    link.available = false;
    expect(await run(session.connect())).toBe(false);
    expect(session.snapshot.error?.code).toBe('not-found');
    link.available = true;
    expect(await run(session.connect())).toBe(true);
    expect(session.snapshot.error).toBeNull();
  });

  it('refuses an instrument that is not a Roland', async () => {
    const { piano, session } = setup({ identity: fromHex('F0 7E 10 06 02 43 00 41 02 06 00 00 00 01 F7') });
    expect(await run(session.connect())).toBe(false);
    expect(session.snapshot.error?.code).toBe('not-roland');
    expect(piano.remoteEnabled).toBe(false);
  });

  it('asks before using an unexpected Roland, and remembers the answer', async () => {
    const { link, piano, session } = setup({ identity: fromHex('F0 7E 10 06 02 41 42 00 00 20 00 02 00 00 F7') });
    const connecting = session.connect();
    await tick(30_000);
    expect(session.snapshot).toMatchObject({ status: 'identifying', needsIdentityConfirmation: true });
    expect(piano.remoteEnabled).toBe(false);
    session.acceptIdentity();
    expect(await run(connecting)).toBe(true);
    link.drop();
    await tick(2000);
    expect(session.snapshot).toMatchObject({ status: 'ready', needsIdentityConfirmation: false });
  });

  it('can be cancelled half way', async () => {
    const { piano, session } = setup();
    piano.silent = true;
    const connecting = session.connect();
    await tick(1500);
    await run(session.disconnect(), 500);
    expect(await connecting).toBe(false);
    expect(session.snapshot).toMatchObject({ status: 'disconnected', error: null });
    const count = piano.received.length;
    await tick(20_000);
    expect(piano.received).toHaveLength(count);
  });
});

/** Deliver raw bytes as if the piano had sent them, even while it is "silent". */
const link = (piano: FakeFP30, hex: string) => piano.onSend(fromHex(hex));

describe('live state', () => {
  it('follows the panel', async () => {
    const { piano, session } = setup();
    await run(session.connect(), 1000);
    piano.panelSet('keyboardMode', 2);
    piano.panelSet('dualTone2', { category: 2, index: 12 });
    await tick(20);
    expect(session.state.values).toMatchObject({ keyboardMode: 2, dualTone2: { category: 2, index: 12 } });
  });

  it('changes only when the piano says so, never when we send', async () => {
    const { piano, session } = setup();
    await run(session.connect(), 1000);
    piano.silent = true;
    expect(await run(session.writeParam('masterVolume', 10))).toBeNull();
    expect(piano.get('masterVolume')).toBe(10);
    expect(session.state.values.masterVolume).toBe(50);
  });

  it('reads back every write, including transpose 0 which the piano never announces', async () => {
    const { session } = setup();
    await run(session.connect(), 1000);
    expect(await run(session.writeParam('transpose', 4), 500)).toBe(4);
    expect(await run(session.writeParam('transpose', 0), 500)).toBe(0);
    expect(session.state.values.transpose).toBe(0);
    expect(await run(session.writeParam('metronomeTempo', 97), 500)).toBe(97);
    expect(await run(session.writeParam('masterTuning', 441.3), 500)).toBe(441.3);
  });

  it('a transpose reset on the panel stays unnoticed until read', async () => {
    const { piano, session } = setup();
    await run(session.connect(), 1000);
    piano.panelSet('transpose', 2);
    piano.panelSet('transpose', 0);
    await tick(100);
    expect(session.state.values.transpose).toBe(2);
    expect(await run(session.readParam('transpose'), 500)).toBe(0);
  });

  it('switches the metronome by looking first', async () => {
    const { piano, session } = setup();
    await run(session.connect(), 1000);
    expect(await run(session.setMetronome(true), 500)).toBe(true);
    expect(await run(session.setMetronome(true), 500)).toBe(true);
    expect(piano.get('metronomeOn')).toBe(1);
    expect(await run(session.setMetronome(false), 500)).toBe(false);
  });

  it('bad values and unverified addresses never reach the piano', async () => {
    const error = vi.spyOn(console, 'error').mockImplementation(() => {});
    const { piano, session } = setup();
    await run(session.connect(), 1000);
    const count = piano.received.length;
    expect(await session.writeParam('masterVolume', 101)).toBeNull();
    expect(await session.writeParam('metronomePattern', 1)).toBeNull();
    expect(piano.received).toHaveLength(count);
    error.mockRestore();
  });
});

describe('watchdog and reconnect', () => {
  const volumeProbes = (piano: FakeFP30) =>
    piano.received.filter((m) => m[7] === 0x11 && m[10] === 0x02 && m[11] === (PARAMS.masterVolume.address & 0x7f));

  it('asks every 5 s when idle and stays Ready', async () => {
    const { piano, session, history } = setup();
    await run(session.connect(), 1000);
    await tick(30_000);
    expect(volumeProbes(piano).length).toBeGreaterThanOrEqual(5);
    expect(volumeProbes(piano).length).toBeLessThanOrEqual(6);
    expect(history.at(-1)).toBe('ready');
  });

  it('does not ask while the player is playing', async () => {
    const { piano, session } = setup();
    await run(session.connect(), 1000);
    for (let i = 0; i < 20; i++) {
      piano.keyDown(60);
      await tick(1000);
    }
    expect(volumeProbes(piano)).toHaveLength(0);
  });

  it('goes Degraded, then reconnects when the piano answers again', async () => {
    const { piano, session, history } = setup();
    await run(session.connect(), 1000);
    piano.silent = true;
    await tick(7500);
    expect(session.snapshot.status).toBe('degraded');
    await tick(15_000);
    piano.silent = false;
    await tick(15_000);
    expect(history.slice(4)).toContain('reconnecting');
    expect(session.snapshot).toMatchObject({ status: 'ready', error: null, reconnectAttempt: 0 });
  });

  it('a short hiccup goes back to Ready without reconnecting', async () => {
    const { piano, session, history } = setup();
    await run(session.connect(), 1000);
    piano.silent = true;
    await tick(5500);
    piano.silent = false;
    await tick(3000);
    expect(history).not.toContain('reconnecting');
    expect(session.snapshot.status).toBe('ready');
  });

  it('is not fooled by active sensing', async () => {
    const { piano, session } = setup();
    await run(session.connect(), 1000);
    piano.silent = true;
    const sensing = setInterval(() => link(piano, 'FE'), 250);
    await tick(7500);
    expect(session.snapshot.status).toBe('degraded');
    clearInterval(sensing);
  });

  it('keeps trying after a pulled cable and reloads the state', async () => {
    const { link, piano, session } = setup();
    await run(session.connect(), 1000);
    link.available = false;
    link.drop();
    await tick(60_000);
    expect(session.snapshot.status).toBe('reconnecting');
    expect(session.snapshot.reconnectAttempt).toBeGreaterThan(10);
    piano.powerCycle();
    piano.panelSet('masterVolume', 22);
    const before = piano.received.length;
    link.available = true;
    await tick(5000);
    expect(session.snapshot.status).toBe('ready');
    expect(session.state.values.masterVolume).toBe(22);
    expect(toHex(piano.received[before])).toBe(LOCAL_ON);
  });

  it('survives a drop in the middle of reconnecting', async () => {
    const { link, session } = setup();
    await run(session.connect(), 1000);
    link.drop();
    await tick(270);
    expect(['identifying', 'initializing']).toContain(session.snapshot.status);
    link.drop();
    await tick(5000);
    expect(session.snapshot.status).toBe('ready');
  });

  it('leaves Local Control alone on reconnect while an Expanded preset is active', async () => {
    let expanded = false;
    const { link, piano, session } = setup({}, { isExpandedActive: () => expanded });
    await run(session.connect(), 1000);
    expanded = true;
    const before = piano.received.length;
    link.drop();
    await tick(3000);
    expect(session.snapshot.status).toBe('ready');
    expect(piano.received.slice(before).map(toHex)).not.toContain(LOCAL_ON);
  });

  it('disconnect hands the keys back, even with SysEx waiting, and stops for good', async () => {
    const { piano, session } = setup();
    await run(session.connect(), 1000);
    piano.localControl = false;
    for (let i = 0; i < 20; i++) void session.writeParam('ambience', i % 5);
    await run(session.disconnect(), 400);
    expect(piano.localControl).toBe(true);
    expect(session.snapshot.status).toBe('disconnected');
    expect(session.state.values).toEqual({});
    const count = piano.received.length;
    await tick(30_000);
    expect(piano.received).toHaveLength(count);
  });

  it('a crashing listener does not break the session', async () => {
    const error = vi.spyOn(console, 'error').mockImplementation(() => {});
    const { session } = setup();
    session.onChange(() => { throw new Error('ui bug'); });
    session.onTraffic(() => { throw new Error('log bug'); });
    session.state.onChange(() => { throw new Error('view bug'); });
    expect(await run(session.connect(), 1000)).toBe(true);
    error.mockRestore();
  });
});

describe('simulated FP-30', () => {
  it('tracks notes and pedals in the GS engine', () => {
    const piano = new FakeFP30();
    piano.receive(noteOn(2, 60, 80));
    piano.receive(noteOn(2, 64, 80));
    piano.receive(noteOn(2, 60, 0));
    piano.receive(fromHex('B1 40 7F'));
    expect([...piano.gsNotes]).toEqual(['2:64']);
    expect([...piano.gsSustain]).toEqual([2]);
    piano.receive(fromHex('B1 7B 00'));
    piano.receive(fromHex('B1 79 00'));
    expect(piano.gsNotes.size + piano.gsSustain.size).toBe(0);
  });

  it('flags messages a correct app would never send', () => {
    const piano = new FakeFP30();
    piano.receive(fromHex('F0 41 10 00 00 00 28 12 01 00 02 13 7F 6B F7')); // volume 127
    piano.receive(fromHex('F0 43 00 F7'));
    piano.receive(fromHex('F0 90 F7'));
    expect(piano.violations).toHaveLength(3);
  });
});
