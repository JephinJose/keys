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
export const reverbType = (value: number): Bytes => buildGs([0x40, 0x01, 0x30], [effectType(value)]);
export const chorusType = (value: number): Bytes => buildGs([0x40, 0x01, 0x38], [effectType(value)]);
