import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { fromHex, toHex, type Bytes } from '../src/protocol/bytes';
import { SendQueue } from '../src/piano/sendQueue';

const sysex = (n: number) => fromHex(`F0 ${n.toString(16)} F7`);
const note = (n: number) => fromHex(`90 ${n.toString(16)} 40`);

beforeEach(() => void vi.useFakeTimers());
afterEach(() => void vi.useRealTimers());

/** A link that takes `sysexMs` to put a SysEx on the wire, like Bluetooth does. */
const slowLink = (sysexMs: number) => {
  const log: string[] = [];
  const write = async (b: Bytes) => {
    log.push(`start ${toHex(b)}`);
    if (b[0] === 0xf0) await new Promise((r) => setTimeout(r, sysexMs));
    log.push(`end ${toHex(b)}`);
  };
  return { log, write };
};

describe('send queue', () => {
  it('paces SysEx and keeps its order', async () => {
    const times: [string, number][] = [];
    const t0 = performance.now();
    const q = new SendQueue((b) => void times.push([toHex(b), performance.now() - t0]), { gapMs: 30 });
    for (const n of [1, 2, 3]) void q.send(sysex(n));
    await vi.advanceTimersByTimeAsync(100);
    expect(times.map((t) => t[0])).toEqual(['F0 01 F7', 'F0 02 F7', 'F0 03 F7']);
    expect(times[1][1] - times[0][1]).toBeGreaterThanOrEqual(30);
    expect(times[2][1] - times[1][1]).toBeGreaterThanOrEqual(30);
  });

  it('sends notes synchronously while SysEx waits for its gap', () => {
    const sent: string[] = [];
    const q = new SendQueue((b) => void sent.push(toHex(b)), { gapMs: 30 });
    void q.send(sysex(1));
    void q.send(sysex(2));
    void q.send(note(60));
    expect(sent).toEqual(['F0 01 F7', '90 3C 40']);
  });

  it('never puts a note inside a SysEx that is on the wire', async () => {
    const { log, write } = slowLink(40);
    const q = new SendQueue(write, { gapMs: 30 });
    void q.send(sysex(1));
    void q.send(sysex(2));
    void q.send(note(60));
    void q.send(note(61));
    await vi.advanceTimersByTimeAsync(300);
    expect(log).toEqual([
      'start F0 01 F7', 'end F0 01 F7', 'start 90 3C 40', 'end 90 3C 40', 'start 90 3D 40', 'end 90 3D 40',
      'start F0 02 F7', 'end F0 02 F7',
    ]);
  });

  it('carries on after failed writes, sync and async', async () => {
    const onError = vi.fn();
    let n = 0;
    const q = new SendQueue(() => {
      n++;
      if (n === 1) throw new Error('sync');
      if (n === 2) return Promise.reject(new Error('async'));
    }, { gapMs: 0, onError });
    const results = Promise.all([q.send(note(1)), q.send(note(2)), q.send(note(3))]);
    await vi.advanceTimersByTimeAsync(10);
    expect(await results).toEqual([false, false, true]);
    expect(onError).toHaveBeenCalledTimes(2);
  });

  it('clear drops waiting messages and recovers from a write that never finishes', async () => {
    const sent: string[] = [];
    let hang = true;
    const q = new SendQueue((b) => {
      sent.push(toHex(b));
      return hang ? new Promise(() => {}) : undefined;
    }, { gapMs: 30 });
    const results = Promise.all([q.send(sysex(1)), q.send(sysex(2)), q.send(note(1))]);
    q.clear();
    expect(await results).toEqual([false, false, false]);
    hang = false;
    expect(await q.send(note(2))).toBe(true);
    expect(sent).toEqual(['F0 01 F7', '90 02 40']);
  });
});
