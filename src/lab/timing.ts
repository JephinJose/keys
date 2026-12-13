import type { PianoSession } from '../piano/session';
import { applyAndVerify, type ParamValues } from '../piano/recall';
import type { Bytes } from '../protocol/bytes';
import { IDENTITY_REQUEST, parseIdentity } from '../protocol/identity';
import { PARAMS, buildParamRead, type ParamName } from '../protocol/params';
import { parseRoland } from '../protocol/sysex';
import { delay } from '../util/time';

// --- Round trip -------------------------------------------------------------

export interface LatencyStats {
  count: number;
  lost: number;
  median: number;
  p95: number;
  worst: number;
}

export interface RoundTripResult {
  /** Reading a setting (18 bytes), as a preset recall does. */
  setting: LatencyStats;
  /** The shortest question the piano answers (6 bytes, one Bluetooth packet): closest to a note. */
  short: LatencyStats;
  ok: boolean;
  verdict: string;
}

export function summarize(times: number[], lost: number): LatencyStats {
  const sorted = [...times].sort((a, b) => a - b);
  const at = (q: number) => (sorted.length ? sorted[Math.max(0, Math.ceil(q * sorted.length) - 1)] : NaN);
  return { count: times.length + lost, lost, median: at(0.5), p95: at(0.95), worst: at(1) };
}

async function measure(
  session: PianoSession,
  question: Bytes,
  isAnswer: (msg: Bytes) => boolean,
  count: number,
  step: () => void,
): Promise<LatencyStats> {
  const times: number[] = [];
  let lost = 0;
  for (let i = 0; i < count; i++) {
    // Wait out the send gap first, so the queue does not add to the measurement.
    await delay(session.queue.gapMs + 10);
    if (session.snapshot.status !== 'ready') throw new Error('The piano disconnected during the test.');
    const start = performance.now();
    if (await session.ask(question, isAnswer)) times.push(performance.now() - start);
    else lost++;
    step();
  }
  return summarize(times, lost);
}

export async function roundTrip(
  session: PianoSession,
  onProgress: (done: number, total: number) => void = () => {},
  count = 50,
): Promise<RoundTripResult> {
  let done = 0;
  const step = () => onProgress(++done, count * 2);
  const { address } = PARAMS.masterVolume;
  const setting = await measure(session, buildParamRead('masterVolume'), (msg) => {
    const m = parseRoland(msg);
    return m?.type === 'dt1' && m.address === address;
  }, count, step);
  const short = await measure(session, IDENTITY_REQUEST, (msg) => parseIdentity(msg) !== null, count, step);
  const ok = short.median < 15 && short.p95 < 30 && short.lost === 0;
  return { setting, short, ok, verdict: ok ? 'OK for most playing.' : 'Use a USB cable for hidden sounds.' };
}

// --- Send gap ---------------------------------------------------------------

export interface GapResult {
  gapMs: number;
  written: number;
  confirmed: number;
  failed: ParamName[];
  /** Average time to write and check one set of nine settings. */
  ms: number;
}

export interface GapReport {
  results: GapResult[];
  /** False if the piano's own settings could not be put back. */
  restored: boolean;
  /** Fastest gap where everything was confirmed first time. */
  best: number | null;
}

export const GAPS = [10, 20, 30, 50];

/** Settings that are safe to change for a moment: no volume, tuning, transpose or main tone. */
const pick = <T,>(current: T | undefined, a: T, b: T): T =>
  JSON.stringify(current) === JSON.stringify(a) ? b : a;

export async function tuneGap(
  session: PianoSession,
  onProgress: (gapMs: number) => void = () => {},
): Promise<GapReport> {
  const { queue, transport } = session;
  const before = { gap: queue.gapMs, packetGap: transport.packetGapMs };
  const setGap = (ms: number, packetMs = ms) => {
    queue.gapMs = ms;
    if (before.packetGap !== undefined) transport.packetGapMs = packetMs;
  };

  if (!(await session.read(0x01000200, 0x7f))) throw new Error('The piano did not answer. Try again.');
  const now = session.state.values;
  const names = [
    'splitLeftTone', 'dualTone2', 'splitPoint', 'splitLeftShift', 'splitBalance', 'dualTone2Shift', 'dualBalance',
    'ambience', 'brilliance',
  ] as const;
  const original: ParamValues = Object.fromEntries(names.map((n) => [n, now[n]]));
  if (names.some((n) => original[n] === undefined)) throw new Error('Some settings are unknown. Reconnect and try again.');
  const changed: ParamValues = {
    splitLeftTone: pick(now.splitLeftTone, { category: 2, index: 0 }, { category: 2, index: 1 }),
    dualTone2: pick(now.dualTone2, { category: 2, index: 0 }, { category: 2, index: 1 }),
    splitPoint: pick(now.splitPoint, 60, 53),
    splitLeftShift: pick(now.splitLeftShift, 1, 0),
    splitBalance: pick(now.splitBalance, 2, 0),
    dualTone2Shift: pick(now.dualTone2Shift, 1, 0),
    dualBalance: pick(now.dualBalance, 2, 0),
    ambience: pick(now.ambience, 1, 2),
    brilliance: pick(now.brilliance, 1, 0),
  };

  const results: GapResult[] = [];
  let restored = false;
  try {
    for (const gapMs of GAPS) {
      onProgress(gapMs);
      setGap(gapMs);
      const rounds = [
        await applyAndVerify(session, changed, { retries: 0 }),
        await applyAndVerify(session, original, { retries: 0 }),
      ];
      const failed = rounds.flatMap((r) => r.failed);
      const written = rounds.reduce((n, r) => n + r.requested.length, 0);
      results.push({
        gapMs, written, confirmed: written - failed.length, failed: [...new Set(failed)],
        ms: (rounds[0].ms + rounds[1].ms) / 2,
      });
    }
  } finally {
    setGap(50);
    restored = (await applyAndVerify(session, original, { retries: 3 })).failed.length === 0;
    setGap(before.gap, before.packetGap);
  }
  return { results, restored, best: results.find((r) => r.failed.length === 0)?.gapMs ?? null };
}
