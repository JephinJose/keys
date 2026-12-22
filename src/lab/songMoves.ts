import type { PianoSession } from '../piano/session';
import { buildParamWrite, type ParamName } from '../protocol/params';
import { delay } from '../util/time';
import { setPlaying } from './usbSongs';

/**
 * Can the app move within a WAV on the USB stick? evanraalte/RolandPiano and the FP-30X notes list
 * rewind, forward and back-to-start buttons: 0 for a press, 1 for each repeat while it is held.
 *
 * Answered on a real FP-30, and used by piano/songPlayer.ts: all three work, playing and paused. How far
 * one press goes is still open. The piano does not say where it is, so the player listens to a track
 * that speaks its own time. The test stays for that, and for other pianos and firmware.
 */
type Button = Extract<ParamName, 'songRewind' | 'songForward' | 'songReset'>;
export interface MoveStep { name: string; button: Button; times: number; paused: boolean }

export const MOVE_STEPS: readonly MoveStep[] = [
  { name: 'Forward once, while playing', button: 'songForward', times: 1, paused: false },
  { name: 'Forward held, while playing', button: 'songForward', times: 10, paused: false },
  { name: 'Rewind once, while playing', button: 'songRewind', times: 1, paused: false },
  { name: 'Rewind held, while playing', button: 'songRewind', times: 10, paused: false },
  { name: 'Forward held, while paused', button: 'songForward', times: 10, paused: true },
  { name: 'Rewind held, while paused', button: 'songRewind', times: 10, paused: true },
  { name: 'Back to start, while playing', button: 'songReset', times: 1, paused: false },
  { name: 'Back to start, while paused', button: 'songReset', times: 1, paused: true },
];
export const MOVE_ANSWERS = ['Went on as before', 'Jumped ahead', 'Jumped back', 'Started over', 'Silence', 'Another song'] as const;
export type Moved = (typeof MOVE_ANSWERS)[number];

/** As a held button repeats. */
const REPEAT_MS = 100;

/** Presses one button, and leaves the song playing so that the player can hear where it is. */
export async function runMove(session: PianoSession, { button, times, paused }: MoveStep): Promise<void> {
  if (!(await setPlaying(session, !paused))) throw new Error(`The song did not ${paused ? 'pause' : 'play'}. Try again.`);
  for (let i = 0; i < times; i++) {
    if (i > 0) await delay(REPEAT_MS);
    if (!(await session.queue.send(buildParamWrite(button, i === 0 ? 0 : 1, { lab: true })))) throw new Error('The piano went away. Nothing more was sent.');
  }
  // Not started again while playing: that it stopped is an answer too.
  if (paused) await setPlaying(session, true);
}

export const describeMove = (step: MoveStep, moved: Moved, from: string, to: string): string =>
  `${step.name}${step.times > 1 ? ` (${step.times} times)` : ''}: ${moved.toLowerCase()}${from || to ? `, from ${from || '?'} to ${to || '?'}` : ''}.`;
