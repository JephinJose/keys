import type { Bytes } from './bytes';
import { checksum } from './sysex';

export const REVERB_TYPES = ['Room 1', 'Room 2', 'Room 3', 'Hall 1', 'Hall 2', 'Plate', 'Delay', 'Pan Delay'] as const;
export const CHORUS_TYPES = [
  'Chorus 1', 'Chorus 2', 'Chorus 3', 'Chorus 4', 'Feedback Chorus', 'Flanger', 'Short Delay', 'Short Delay FB',
] as const;

/** GS DT1: 1-byte model ID (0x42), 3-byte address. */
export function buildGs(address: readonly [number, number, number], data: readonly number[]): Bytes {
  const body = [...address, ...data];
  if (data.length === 0 || body.some((b) => !Number.isInteger(b) || b < 0 || b > 0x7f)) {
    throw new RangeError('GS data must be 7-bit and not empty');
  }
  return Uint8Array.from([0xf0, 0x41, 0x10, 0x42, 0x12, ...body, checksum(body), 0xf7]);
}

const effectType = (value: number): number => {
  if (!Number.isInteger(value) || value < 0 || value > 7) throw new RangeError(`Effect type ${value} is not 0..7`);
  return value;
};
/**
 * Insertion effect. Addresses and sizes are from Roland's "FP-30 MIDI Implementation"
 * 1.00, pages 12 to 16. The order of messages follows FP30playground, which uses them
 * on a real FP-30. There is one effect for the whole piano; parts join it by naming
 * the same type.
 */
export type EffectCode = readonly [msb: number, lsb: number];
export const NO_EFFECT: EffectCode = [0, 0];
export const insertEffect = (code: EffectCode): Bytes => buildGs([0x40, 0x03, 0x00], code);
/** The piano resets both to 0 whenever the type changes. */
export const effectToReverb = (level: number): Bytes => buildGs([0x40, 0x03, 0x17], [level]);
export const effectToChorus = (level: number): Bytes => buildGs([0x40, 0x03, 0x18], [level]);
export const effectDepth = (depth: number): Bytes => buildGs([0x40, 0x03, 0x1a], [depth]);

/** Parameter `n` (from 1) of the effect type that is chosen now. */
export const effectParam = (n: number, value: number): Bytes => {
  if (!Number.isInteger(n) || n < 1 || n > 20) throw new RangeError(`Effect parameter ${n} is not 1..20`);
  return buildGs([0x40, 0x03, 0x02 + n], [value]);
};

/** Roland numbers the blocks 1 to 9, then 0 for channel 10, then A to F. */
const block = (channel: number): number => (channel < 10 ? channel : channel === 10 ? 0 : channel - 1);
/** Type, macro, depth, control 1 and control 2 can only be written together. */
export const partEffect = (channel: number, code: EffectCode, depth: number, control1: number, control2: number): Bytes =>
  buildGs([0x40, 0x40 | block(channel), 0x23], [...code, 0, depth, control1, control2]);

export const reverbType = (value: number): Bytes => buildGs([0x40, 0x01, 0x30], [effectType(value)]);
/** 0..127. Choosing a reverb type resets it to what suits that type. */
export const reverbTime = (value: number): Bytes => buildGs([0x40, 0x01, 0x34], [value]);
export const chorusType = (value: number): Bytes => buildGs([0x40, 0x01, 0x38], [effectType(value)]);

/**
 * Universal "Scale/Octave Tuning Adjust", page 8: cents for C to B, -64..63, on the
 * given channels. One message covers them all.
 */
export function scaleTuning(channels: readonly number[], cents: readonly number[]): Bytes {
  if (cents.length !== 12 || cents.some((c) => !Number.isInteger(c) || c < -64 || c > 63)) {
    throw new RangeError('Tuning needs 12 values from -64 to 63 cents');
  }
  const bits = (first: number, last: number) =>
    channels.filter((c) => c >= first && c <= last).reduce((mask, c) => mask | (1 << (c - first)), 0);
  return Uint8Array.from([0xf0, 0x7e, 0x7f, 0x08, 0x08, bits(15, 16), bits(8, 14), bits(1, 7), ...cents.map((c) => c + 64), 0xf7]);
}
