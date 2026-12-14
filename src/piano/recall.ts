import {
  INIT_AREAS, PARAM_NAMES, buildParamWrite, paramDef, type ParamName, type ParamValue,
} from '../protocol/params';
import type { Tone } from '../protocol/tones';
import type { PianoSession } from './session';

export type ParamValues = { [N in ParamName]?: ParamValue<N> };

export interface RecallResult {
  requested: ParamName[];
  /** Settings the piano did not confirm. Empty means verified. */
  failed: ParamName[];
  attempts: number;
  ms: number;
}

/** Tones first, then the keyboard mode, then everything else. */
const FIRST: ParamName[] = ['tone', 'splitLeftTone', 'dualTone2', 'keyboardMode'];
const ORDER: ParamName[] = [...FIRST, ...PARAM_NAMES.filter((n) => !FIRST.includes(n))];

export const sameValue = (a: number | Tone | undefined, b: number | Tone | undefined): boolean =>
  typeof a === 'object' && typeof b === 'object'
    ? a.category === b.category && a.index === b.index
    : typeof a === 'number' && typeof b === 'number' && Math.abs(a - b) < 1e-6;

/**
 * Write settings, then compare them with what the piano says it has. Anything
 * that does not match is written again, up to `retries` times. Aborting stops
 * between two messages; `failed` then lists what was not confirmed.
 */
export async function applyAndVerify(
  session: PianoSession,
  values: ParamValues,
  { retries = 2, signal }: { retries?: number; signal?: AbortSignal } = {},
): Promise<RecallResult> {
  const started = performance.now();
  const requested = ORDER.filter((n) => values[n] !== undefined);
  let failed = requested;
  let attempts = 0;
  while (failed.length > 0 && attempts <= retries && session.snapshot.status === 'ready' && !signal?.aborted) {
    attempts++;
    try {
      const writes = failed.map((n) => buildParamWrite(n, values[n] as never));
      for (const bytes of writes) {
        if (signal?.aborted) break;
        await session.queue.send(bytes);
      }
    } catch (error) {
      console.error('Invalid setting', error);
      break;
    }
    if (signal?.aborted) break;
    const confirmed = new Set<ParamName>();
    for (const area of INIT_AREAS) {
      const inArea = failed.filter((n) => paramDef(n).address >>> 8 === area.address >>> 8);
      if (inArea.length === 0 || !(await session.read(area.address, area.size))) continue;
      for (const n of inArea) if (sameValue(session.state.values[n], values[n])) confirmed.add(n);
    }
    failed = failed.filter((n) => !confirmed.has(n));
  }
  return { requested, failed, attempts, ms: performance.now() - started };
}
