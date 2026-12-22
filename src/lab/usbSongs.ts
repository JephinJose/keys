import type { PianoSession } from '../piano/session';
import type { Bytes } from '../protocol/bytes';
import { buildParamWrite } from '../protocol/params';
import { addressAdd, buildDt1 } from '../protocol/sysex';
import { delay } from '../util/time';

/**
 * Can the app run WAV files on a USB stick in the piano? The piano plays them by itself
 * (hold play, press C♯7), but no address map mentions them. Play and stop are known on the
 * FP-30. The other addresses come from evanraalte/RolandPiano, for other Roland pianos.
 *
 * The player starts two songs from the piano first, so the only song number ever written
 * is one the piano gave itself. Only the player can hear which song plays, so every step
 * asks. Nothing here writes to the stick.
 */
const SONG_NUMBER = { address: 0x01000210, length: 3 };
const PREVIOUS = 0x0100050a;
const NEXT = 0x0100050b;
const PLAY_STOP_SWITCH = 0x01000505;
/** Where the piano reports what it is doing. */
const STATUS = { address: 0x01000100, length: 0x40 };

/** The names the piano wants, according to tifrueh/roland-usb, which was made for the FP-30. */
export const STICK_NAMES = ['R068_001.wav', 'R068_002.wav', 'R068_003.wav'] as const;

/** The piano may have to load the song from the stick first. */
const SETTLE_MS = 1500;
const WATCH_READS = 5;
const WATCH_GAP_MS = 1000;

/** What the piano says about its song player. Null where it gave no answer. */
export interface SongReading {
  playing: number | null;
  /** The bar in a MIDI file. In a WAV it may be the time, or nothing. */
  position: number | null;
  number: number[] | null;
}

/** The two songs the player started from the piano. */
export interface SongPair {
  first: SongReading;
  second: SongReading;
}

export const SONG_STEPS = ['stop', 'play', 'switch', 'delay', 'previous', 'next', 'number'] as const;
export type SongStep = (typeof SONG_STEPS)[number];
/** Steps that send one command and ask what happened. The start delay is timed instead. */
export type AskedStep = Exclude<SongStep, 'delay'>;

export type Heard = 'Yes' | 'Nothing happened' | 'The same song started over' | 'A built-in song' | 'Something else';
export type Answers = Partial<Record<SongStep, Heard>>;

/** The answers that make sense for a step. */
export const answersFor = (step: AskedStep): Heard[] =>
  step === 'stop' ? ['Yes', 'Nothing happened', 'Something else']
  : step === 'play' || step === 'switch' ? ['Yes', 'Nothing happened', 'A built-in song', 'Something else']
  : ['Yes', 'Nothing happened', 'The same song started over', 'A built-in song', 'Something else'];

export interface StepResult {
  /** What was sent, for the report. */
  sent: string;
  question: string;
  reading: SongReading;
}

const same = (a: number[] | null, b: number[] | null): boolean => a !== null && b !== null && a.join() === b.join();

const readNumber = async (session: PianoSession): Promise<number[] | null> => {
  const bytes = await session.read(SONG_NUMBER.address, SONG_NUMBER.length);
  return bytes && Array.from(bytes);
};

export async function readSong(session: PianoSession): Promise<SongReading> {
  return {
    playing: await session.readParam('recorderPlay'),
    position: await session.readParam('playbackBar'),
    number: await readNumber(session),
  };
}

export function describeSong({ playing, position, number }: SongReading): string {
  const state = playing === null ? 'no answer' : playing === 1 ? 'playing' : playing === 0 ? 'stopped' : String(playing);
  return `${state}, position ${position ?? 'no answer'}, song number ${number?.join(' ') ?? 'no answer'}`;
}

/** What the two songs started from the piano already tell us. */
export function comparePair({ first, second }: SongPair): string {
  if (!first.number || !second.number) return 'The song number could not be read.';
  return `Between the two songs, the song number ${same(first.number, second.number) ? 'did not change' : 'changed'}.`;
}

/** Reads the status a few times while a song plays, and lists every byte that moved. */
export async function watchStatus(session: PianoSession): Promise<string> {
  const reads: Bytes[] = [];
  for (let i = 0; i < WATCH_READS; i++) {
    if (i > 0) await delay(WATCH_GAP_MS);
    const bytes = await session.read(STATUS.address, STATUS.length);
    if (bytes) reads.push(bytes);
  }
  if (reads.length < 2) return 'The piano did not say how far the song is.';
  const length = Math.min(...reads.map((r) => r.length));
  const moved = Array.from({ length }, (_, i) => i).filter((i) => reads.some((r) => r[i] !== reads[0][i]));
  if (moved.length === 0) return 'Nothing moved while the song played, so the piano does not say how far it is.';
  const lines = moved.map((i) => `${addressAdd(STATUS.address, i).toString(16).padStart(8, '0')}: ${reads.map((r) => r[i]).join(' ')}`);
  return `Moved while the song played, one read a second: ${lines.join('; ')}.`;
}

async function send(session: PianoSession, bytes: Bytes): Promise<void> {
  if (!(await session.queue.send(bytes))) throw new Error('The piano went away. Nothing more was sent.');
}

export const stopSong = (session: PianoSession): Promise<void> => send(session, buildParamWrite('recorderPlay', 0));
const playSong = (session: PianoSession): Promise<void> => send(session, buildParamWrite('recorderPlay', 1));

/** Why a step can tell us nothing after these answers, or null when it should run. */
export function skipReason(step: SongStep, heard: Answers, { first, second }: SongPair): string | null {
  switch (step) {
    case 'play':
      return heard.stop === 'Yes' ? null : 'Play: skipped, because Stop did not work.';
    case 'switch':
      return heard.stop === 'Yes' && heard.play === 'Yes' ? 'Play/stop switch: not needed, because Stop and Play work.' : null;
    case 'delay':
      return heard.play === 'Yes' ? null : 'Start delay: skipped, because Play did not work.';
    case 'number':
      return first.number && second.number && !same(first.number, second.number)
        ? null : 'Song number: skipped, because it was the same for both songs or could not be read.';
    default:
      return null;
  }
}

/** Sends one step and reads what the piano says after it. */
export async function runSongStep(session: PianoSession, step: AskedStep, pair: SongPair): Promise<StepResult> {
  const done = async (sent: string, question: string): Promise<StepResult> => {
    await delay(SETTLE_MS);
    return { sent, question, reading: await readSong(session) };
  };
  switch (step) {
    case 'stop':
      await stopSong(session);
      return done('Stop (01000103 = 0)', 'Did the song stop?');
    case 'play':
      await playSong(session);
      return done('Play (01000103 = 1)', 'Does the same song from the stick play again?');
    case 'switch':
      await send(session, buildDt1(PLAY_STOP_SWITCH, [0]));
      return done('Play/stop switch (01000505)', 'Did the song stop, or start if it was stopped?');
    case 'previous':
      await send(session, buildDt1(PREVIOUS, [0]));
      return done('Previous (0100050A)', 'Did it go to the song before, on the stick?');
    case 'next':
      await send(session, buildDt1(NEXT, [0]));
      return done('Next (0100050B)', 'Did it go to the song after, on the stick?');
    case 'number': {
      if (!pair.first.number || !pair.second.number) throw new Error('The piano gave no song number.');
      // Choose the one that is not up now, or there would be nothing to hear.
      const toSecond = same(await readNumber(session), pair.first.number);
      const number = toSecond ? pair.second.number : pair.first.number;
      await stopSong(session);
      await send(session, buildDt1(SONG_NUMBER.address, number));
      await playSong(session);
      return done(`Song number (01000210 = ${number.join(' ')}), then play`, `Does the ${toSecond ? 'second' : 'first'} of your two songs play?`);
    }
  }
}

/** How often the start is timed. */
export const DELAY_TRIES = 3;

/** Starts the song from silence. Resolves to the moment Play went out, on the performance clock. */
export async function startTimed(session: PianoSession): Promise<number> {
  await stopSong(session);
  await delay(SETTLE_MS);
  await playSong(session);
  return performance.now();
}

/** The spread matters most: a steady delay can be made up for, a changing one cannot. */
export function describeDelays(ms: number[]): string {
  const seconds = (value: number) => (value / 1000).toFixed(2);
  return `Start delay: ${ms.map(seconds).join(', ')} s, ${seconds(Math.max(...ms) - Math.min(...ms))} s apart at most. This includes the time to react and tap.`;
}
