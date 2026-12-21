import type { PianoSession } from '../piano/session';
import { buildDt1 } from '../protocol/sysex';
import { delay } from '../util/time';

/**
 * Looks for a way to set "speakers on with headphones" from the app. The piano reports
 * the setting (speakerMode, 0x01000110) but no address map says where it is written.
 * The FP-30 has two patterns for such settings, so the likely places follow them:
 *
 * - direct: the setting's own address, which nobody seems to have tried.
 * - write: write-only twins after the known ones (transpose 0x0101 is written at 0x0307, tempo at 0x0309).
 * - setting: unknown bytes after the last known panel setting. Read first, put back after.
 * - toggle: one-shot switches after the known ones (the metronome flips with any write to 0x0509).
 *
 * Safest first. Every write is logged, and the search stops at the first one the piano answers.
 */
export type CandidateKind = 'direct' | 'write' | 'setting' | 'toggle';

export interface Candidate {
  address: number;
  kind: CandidateKind;
}

export const SPEAKER_CANDIDATES: readonly Candidate[] = [
  { address: 0x01000110, kind: 'direct' },
  ...[0x0100030c, 0x0100030d, 0x0100030e, 0x0100030f].map((address) => ({ address, kind: 'write' as const })),
  ...[0x01000224, 0x01000225, 0x01000226, 0x01000227].map((address) => ({ address, kind: 'setting' as const })),
  ...[0x0100050c, 0x0100050d, 0x0100050e, 0x0100050f].map((address) => ({ address, kind: 'toggle' as const })),
];

export interface SpeakerSearchResult {
  /** The write that changed the setting, if any. */
  found: Candidate | null;
  /** The setting is back where it started. */
  restored: boolean;
  log: string[];
}

/** How long the piano gets to report the change before we ask it. */
const ANSWER_MS = 800;
/** A pause between tries, so one answer is not taken for the next. */
const GAP_MS = 300;

export const hex = (address: number): string => address.toString(16).padStart(8, '0').toUpperCase();

export async function findSpeakerSwitch(
  session: PianoSession,
  signal: AbortSignal,
  onLog: (line: string) => void = () => {},
  candidates: readonly Candidate[] = SPEAKER_CANDIDATES,
): Promise<SpeakerSearchResult> {
  const log: string[] = [];
  const say = (line: string) => { log.push(line); onLog(line); };
  const before = await session.readParam('speakerMode');
  if (before === null) throw new Error('The piano did not say how its speakers are set. Try again.');
  const wanted = before === 0 ? 1 : 0;
  say(`Speakers start at ${before}. Looking for a write that sets ${wanted}.`);

  const send = async (address: number, value: number): Promise<void> => {
    if (!(await session.queue.send(buildDt1(address, [value])))) throw new Error('The piano went away. Nothing more was sent.');
  };

  /** Waits for the setting to reach `value`: reported by the piano, or else asked for. */
  const reaches = async (value: number): Promise<boolean> => {
    const now = () => session.state.values.speakerMode === value;
    if (!now()) {
      await new Promise<void>((resolve) => {
        const stop = session.state.onChange(() => { if (now()) done(); });
        const timer = setTimeout(done, ANSWER_MS);
        function done() { stop(); clearTimeout(timer); resolve(); }
      });
    }
    return now() || (await session.readParam('speakerMode')) === value;
  };

  /** One try, with the value it writes. Null when it was skipped. */
  const attempt = async ({ address, kind }: Candidate): Promise<{ worked: boolean; undo: () => Promise<void> } | null> => {
    const where = `${hex(address)} (${kind})`;
    if (kind === 'setting') {
      const old = await session.read(address, 1);
      if (!old) { say(`${where}: no answer to a read, skipped.`); return null; }
      await send(address, wanted);
      const worked = await reaches(wanted);
      say(`${where}: was ${old[0]}, wrote ${wanted}. ${worked ? 'Speakers changed.' : 'No change.'}`);
      return { worked, undo: () => send(address, worked ? before : old[0]) };
    }
    const value = kind === 'toggle' ? 0 : wanted;
    await send(address, value);
    const worked = await reaches(wanted);
    say(`${where}: wrote ${value}. ${worked ? 'Speakers changed.' : 'No change.'}`);
    return { worked, undo: async () => { if (worked) await send(address, kind === 'toggle' ? 0 : before); } };
  };

  for (const candidate of candidates) {
    if (signal.aborted) { say('Stopped.'); break; }
    const tried = await attempt(candidate);
    if (tried?.worked) {
      await tried.undo();
      const restored = await reaches(before);
      say(restored ? `Found it. Speakers set back to ${before}.` : `Found it, but the speakers did not go back to ${before}. Set them with FUNCTION and the highest F or F♯.`);
      return { found: candidate, restored, log };
    }
    if (tried) await tried.undo(); // a 'setting' gets its old byte back
    await delay(GAP_MS, signal).catch(() => {});
  }
  if (!signal.aborted) say('None of these changed the speakers.');
  const restored = session.state.values.speakerMode === before;
  return { found: null, restored, log };
}
