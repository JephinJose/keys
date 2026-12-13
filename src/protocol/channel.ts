import type { Bytes } from './bytes';

export const CC = {
  bankMsb: 0, modulation: 1, volume: 7, pan: 10, expression: 11, bankLsb: 32,
  sustain: 64, sostenuto: 66, soft: 67,
  resonance: 71, release: 72, attack: 73, cutoff: 74, decay: 75,
  reverbSend: 91, chorusSend: 93,
  allSoundOff: 120, resetControllers: 121, localControl: 122, allNotesOff: 123,
} as const;

const data7 = (v: number, what: string): number => {
  if (!Number.isInteger(v) || v < 0 || v > 0x7f) throw new RangeError(`${what} must be 0..127, got ${v}`);
  return v;
};
/** Channels are 1..16 throughout the app; only the wire format is 0-based. */
const status = (kind: number, channel: number): number => {
  if (!Number.isInteger(channel) || channel < 1 || channel > 16) throw new RangeError(`Bad channel ${channel}`);
  return kind | (channel - 1);
};

export const noteOn = (channel: number, note: number, velocity: number): Bytes =>
  Uint8Array.of(status(0x90, channel), data7(note, 'note'), data7(velocity, 'velocity'));
export const noteOff = (channel: number, note: number, velocity = 0x40): Bytes =>
  Uint8Array.of(status(0x80, channel), data7(note, 'note'), data7(velocity, 'velocity'));
export const controlChange = (channel: number, controller: number, value: number): Bytes =>
  Uint8Array.of(status(0xb0, channel), data7(controller, 'controller'), data7(value, 'value'));

export const localControl = (on: boolean): Bytes => controlChange(1, CC.localControl, on ? 0x7f : 0);

/** Bank select then program change. `pc` is 1-based, as printed in the sound list. */
export const selectSound = (channel: number, sound: { pc: number; msb: number; lsb: number }): Bytes[] => [
  controlChange(channel, CC.bankMsb, sound.msb),
  controlChange(channel, CC.bankLsb, sound.lsb),
  Uint8Array.of(status(0xc0, channel), data7(sound.pc - 1, 'program')),
];

/**
 * Silence everything and hand the keys back to the piano. Local ON comes first
 * so that a link dying part way through still leaves a playable piano.
 */
export function panicMessages(): Bytes[] {
  const out = [localControl(true)];
  for (let ch = 1; ch <= 16; ch++) {
    out.push(
      controlChange(ch, CC.allNotesOff, 0),
      controlChange(ch, CC.allSoundOff, 0),
      controlChange(ch, CC.resetControllers, 0),
    );
  }
  return out;
}
