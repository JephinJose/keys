import type { PianoSession } from '../piano/session';
import type { Bytes } from '../protocol/bytes';
import { buildParamWrite } from '../protocol/params';
import { buildDt1 } from '../protocol/sysex';
import { delay } from '../util/time';

/**
 * Can the app run WAV files on a USB stick in the piano? The piano plays them by itself
 * (hold play, press C♯7).
 *
 * Known from a real FP-30: the play/stop switch (songToggle) works and the piano says whether
 * a song plays. Stop as a setting (recorderPlay = 0) does nothing to a WAV, the position stays
 * at 1, and the song number is 0 0 0 for every song.
 *
 * Still open, and tested here: previous, next and the song number, from evanraalte/RolandPiano
 * for other Roland pianos. Only the player can hear which song plays, so every step asks.
 * Nothing here writes to the stick.
 */
const SONG_NUMBER = { address: 0x01000210, length: 3 };
const PREVIOUS = 0x0100050a;
const NEXT = 0x0100050b;

/** The names the piano wants, according to tifrueh/roland-usb, which was made for the FP-30. */
export const STICK_NAMES = ['R068_001.wav', 'R068_002.wav', 'R068_003.wav'] as const;

/** The piano may have to load the song from the stick first. */
const SETTLE_MS = 1500;

/** In order. Previous and next are tried on a playing song and on a stopped one: the piano may take only one. */
export const SONG_STEPS = ['stop', 'start', 'delay', 'next', 'previous', 'nextStopped', 'previousStopped', 'number'] as const;
export type SongStep = (typeof SONG_STEPS)[number];
/** Steps that send something and ask what plays. The start delay is timed instead. */
export type AskedStep = Exclude<SongStep, 'delay'>;

export const STOP_ANSWERS = ['Yes', 'No, it still plays'] as const;
export const SONG_ANSWERS = ['Song 1', 'Song 2', 'Song 3', 'Song 4', 'A built-in song', 'Silence', 'Something else'] as const;
export type Heard = (typeof STOP_ANSWERS)[number] | (typeof SONG_ANSWERS)[number];
export const answersFor = (step: AskedStep): readonly Heard[] => (step === 'stop' ? STOP_ANSWERS : SONG_ANSWERS);

export interface StepResult {
  /** What was sent, for the report. */
  sent: string;
  question: string;
  /** What the piano says after it. */
  reading: string;
}

async function send(session: PianoSession, bytes: Bytes): Promise<void> {
  if (!(await session.queue.send(bytes))) throw new Error('The piano went away. Nothing more was sent.');
}

async function isPlaying(session: PianoSession): Promise<boolean> {
  const playing = await session.readParam('recorderPlay');
  if (playing === null) throw new Error('The piano did not say whether a song plays. Try again.');
  return playing === 1;
}

/** The piano only offers a switch, so look before pressing it. Resolves false when the song did not obey. */
export async function setPlaying(session: PianoSession, on: boolean): Promise<boolean> {
  if ((await isPlaying(session)) === on) return true;
  await send(session, buildParamWrite('songToggle', 0));
  await delay(SETTLE_MS);
  return (await isPlaying(session)) === on;
}

const readNumber = async (session: PianoSession): Promise<number[] | null> => {
  const bytes = await session.read(SONG_NUMBER.address, SONG_NUMBER.length);
  return bytes && Array.from(bytes);
};

export async function describeSong(session: PianoSession): Promise<string> {
  const playing = await isPlaying(session);
  return `${playing ? 'playing' : 'stopped'}, song number ${(await readNumber(session))?.join(' ') ?? 'no answer'}`;
}

/** Without the switch, only a playing song can be tested. */
export const needsSwitch = (step: SongStep): boolean => step !== 'stop' && step !== 'next' && step !== 'previous';

/** Sends one step. The song is started or stopped first where the step needs it, so the player leaves the piano alone. */
export async function runSongStep(session: PianoSession, step: AskedStep): Promise<StepResult> {
  const which = 'Which song plays now?';
  const result = async (sent: string, question = which): Promise<StepResult> => ({ sent, question, reading: await describeSong(session) });
  switch (step) {
    case 'stop':
      if (!(await isPlaying(session))) throw new Error('No song plays. Start one on the piano, then try again.');
      await setPlaying(session, false);
      return result('Play/stop switch on a playing song', 'Did the song stop?');
    case 'start':
      await setPlaying(session, false);
      await setPlaying(session, true);
      return result('Play/stop switch on a stopped song');
    case 'next':
    case 'previous':
      await setPlaying(session, true);
      await send(session, buildDt1(step === 'next' ? NEXT : PREVIOUS, [0]));
      await delay(SETTLE_MS);
      return result(`${step === 'next' ? 'Next' : 'Previous'} on a playing song`);
    case 'nextStopped':
    case 'previousStopped': {
      await setPlaying(session, false);
      await send(session, buildDt1(step === 'nextStopped' ? NEXT : PREVIOUS, [0]));
      await delay(SETTLE_MS);
      const byItself = await isPlaying(session);
      await setPlaying(session, true);
      return result(`${step === 'nextStopped' ? 'Next' : 'Previous'} on a stopped song, ${byItself ? 'which started it' : 'then the switch'}`);
    }
    case 'number': {
      await setPlaying(session, false);
      const now = await readNumber(session);
      if (!now) throw new Error('The piano gave no song number.');
      // The piano gives the same number for every song on the stick, so try the one after it in the same group.
      const wanted = [now[0], now[1], Math.min(0x7f, now[2] + 1)];
      await send(session, buildDt1(SONG_NUMBER.address, wanted));
      await delay(SETTLE_MS);
      const after = await readNumber(session);
      await setPlaying(session, true);
      return result(`Song number ${wanted.join(' ')} on a stopped song (it then read ${after?.join(' ') ?? 'no answer'}), then the switch`);
    }
  }
}

/** One line for the report: what was sent, and what it did to the song. */
export function describeStep(step: AskedStep, { sent, question, reading }: StepResult, before: Heard | null, heard: Heard): string {
  const change = step === 'stop' ? `${question} ${heard}` : `${before ?? 'Unknown song'} before, ${heard} after`;
  return `${sent}. ${change}. The piano says: ${reading}.`;
}

/** How often the start is timed. */
export const DELAY_TRIES = 3;

/** Starts the song from silence. Resolves to the moment the switch went out, on the performance clock. */
export async function startTimed(session: PianoSession): Promise<number> {
  if (!(await setPlaying(session, false))) throw new Error('The song did not stop. Try again.');
  await send(session, buildParamWrite('songToggle', 0));
  return performance.now();
}

/** The spread matters most: a steady delay can be made up for, a changing one cannot. */
export function describeDelays(ms: number[]): string {
  const seconds = (value: number) => (value / 1000).toFixed(2);
  return `Start delay: ${ms.map(seconds).join(', ')} s, ${seconds(Math.max(...ms) - Math.min(...ms))} s apart at most. This includes the time to react and tap.`;
}
