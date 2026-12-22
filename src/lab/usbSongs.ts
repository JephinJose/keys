import type { PianoSession } from '../piano/session';
import type { Bytes } from '../protocol/bytes';
import { buildParamWrite } from '../protocol/params';
import { buildDt1 } from '../protocol/sysex';
import { delay } from '../util/time';

/**
 * Can the app run the songs on a USB stick in the piano? The piano plays them by itself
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
/** Called a file name in RolandPiano and an identification in fp30remote. Read only here. */
const TEXT = { address: 0x01000000, length: 32 };

/** The piano may have to load the song from the stick first. */
const SETTLE_MS = 1500;

/** What the piano says about its song player. Null where it gave no answer. */
export interface SongReading {
  playing: number | null;
  bar: number | null;
  number: number[] | null;
  text: number[] | null;
}

/** The two songs the player started from the piano. */
export interface SongPair {
  first: SongReading;
  second: SongReading;
}

export type SongStep = 'stop' | 'play' | 'previous' | 'next' | 'number' | 'switch';
/** Known addresses first. Previous and next come before the switch, which stops the song. */
export const SONG_STEPS: readonly SongStep[] = ['stop', 'play', 'previous', 'next', 'number', 'switch'];

export interface StepResult {
  /** What was sent, for the report. */
  sent: string;
  question: string;
  reading: SongReading;
}

const same = (a: number[] | null, b: number[] | null): boolean => a !== null && b !== null && a.join() === b.join();
const list = async (read: Promise<ArrayLike<number> | null>): Promise<number[] | null> => {
  const bytes = await read;
  return bytes && Array.from(bytes);
};

export async function readSong(session: PianoSession): Promise<SongReading> {
  return {
    playing: await session.readParam('recorderPlay'),
    bar: await session.readParam('playbackBar'),
    number: await list(session.read(SONG_NUMBER.address, SONG_NUMBER.length)),
    text: await list(session.read(TEXT.address, TEXT.length)),
  };
}

const printable = (bytes: number[]): string =>
  bytes.map((b) => (b >= 0x20 && b < 0x7f ? String.fromCharCode(b) : '·')).join('').replace(/·+$/, '');

export function describeSong({ playing, bar, number, text }: SongReading): string {
  const state = playing === null ? 'no answer' : playing === 1 ? 'playing' : playing === 0 ? 'stopped' : String(playing);
  return `${state}, bar ${bar ?? 'no answer'}, song number ${number?.join(' ') ?? 'no answer'}, text ${text ? `"${printable(text)}"` : 'no answer'}`;
}

/** What the two songs started from the piano already tell us. */
export function comparePair({ first, second }: SongPair): string {
  const verdict = (a: number[] | null, b: number[] | null) =>
    !a || !b ? 'could not be read' : same(a, b) ? 'did not change' : 'changed';
  return `Between the two songs, the song number ${verdict(first.number, second.number)} and the text ${verdict(first.text, second.text)}.`;
}

async function send(session: PianoSession, bytes: Bytes): Promise<void> {
  if (!(await session.queue.send(bytes))) throw new Error('The piano went away. Nothing more was sent.');
}

export const stopSong = (session: PianoSession): Promise<void> => send(session, buildParamWrite('recorderPlay', 0));

/** Sends one step. Returns null when it cannot tell us anything, so nothing was sent. */
export async function runSongStep(session: PianoSession, step: SongStep, pair: SongPair): Promise<StepResult | null> {
  const done = async (sent: string, question: string): Promise<StepResult> => {
    await delay(SETTLE_MS);
    return { sent, question, reading: await readSong(session) };
  };
  switch (step) {
    case 'stop':
      await stopSong(session);
      return done('Stop (01000103 = 0)', 'Did the song stop?');
    case 'play':
      await send(session, buildParamWrite('recorderPlay', 1));
      return done('Play (01000103 = 1)', 'Does the same song from the stick play again?');
    case 'previous':
      await send(session, buildDt1(PREVIOUS, [0]));
      return done('Previous (0100050A)', 'Did it go to the song before, on the stick?');
    case 'next':
      await send(session, buildDt1(NEXT, [0]));
      return done('Next (0100050B)', 'Did it go to the song after, on the stick?');
    case 'number': {
      const { first, second } = pair;
      if (!first.number || !second.number || same(first.number, second.number)) return null;
      // Choose the one that is not up now, or there would be nothing to hear.
      const now = await list(session.read(SONG_NUMBER.address, SONG_NUMBER.length));
      const toSecond = same(now, first.number);
      const number = toSecond ? second.number : first.number;
      await stopSong(session);
      await send(session, buildDt1(SONG_NUMBER.address, number));
      await send(session, buildParamWrite('recorderPlay', 1));
      return done(`Song number (01000210 = ${number.join(' ')}), then play`, `Does the ${toSecond ? 'second' : 'first'} of your two songs play?`);
    }
    case 'switch':
      await send(session, buildDt1(PLAY_STOP_SWITCH, [0]));
      return done('Play/stop switch (01000505)', 'Did the song stop, or start if it was stopped?');
  }
}
