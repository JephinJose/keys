import type { PianoSession } from '../piano/session';
import { PARAMS } from '../protocol/params';
import { buildDt1 } from '../protocol/sysex';
import { TONE_NAMES, isKnownTone, type Tone } from '../protocol/tones';
import { delay } from '../util/time';

/**
 * Can the tone buttons go dark while hidden sounds play? The piano lights the group of
 * its own tone, and every real tone is in a group. So this sends tones that are in none,
 * one at a time, for the player to look at the buttons. The player's tone goes back after each.
 */
export interface LightCandidate {
  label: string;
  /** The three bytes of the tone setting: group, 0, number in the group. */
  bytes: [number, number, number];
}

const last = (category: number) => TONE_NAMES[category].length - 1;

export const LIGHT_CANDIDATES: readonly LightCandidate[] = [
  { label: 'A fourth group, after Other', bytes: [3, 0, 0] },
  { label: 'One past the last piano', bytes: [0, 0, last(0) + 1] },
  { label: 'One past the last e-piano', bytes: [1, 0, last(1) + 1] },
  { label: 'One past the last of Other', bytes: [2, 0, last(2) + 1] },
  { label: 'The highest group number', bytes: [0x7f, 0, 0] },
];

const ADDRESS = PARAMS.tone.address;
/** Time for the piano to take the tone and light its buttons. */
const SETTLE_MS = 400;

const asText = (bytes: ArrayLike<number> | null): string => (bytes ? Array.from(bytes).join(' ') : 'no answer');

/** The player's tone, to put back after each try. */
export async function currentTone(session: PianoSession): Promise<Tone | null> {
  const tone = await session.readParam('tone');
  return tone && isKnownTone(tone) ? tone : null;
}

/** Sends one tone outside the groups. Returns what the piano says its tone is now. */
export async function tryLight(session: PianoSession, { bytes }: LightCandidate): Promise<string> {
  if (!(await session.queue.send(buildDt1(ADDRESS, bytes)))) throw new Error('The piano went away. Nothing was sent.');
  await delay(SETTLE_MS);
  return asText(await session.read(ADDRESS, 3));
}

/** Puts the player's tone back. True when the piano confirms it. */
export async function restoreTone(session: PianoSession, tone: Tone): Promise<boolean> {
  const after = await session.writeParam('tone', tone);
  return after !== null && after.category === tone.category && after.index === tone.index;
}
