export type Bytes = Uint8Array;

export const toHex = (bytes: ArrayLike<number>): string =>
  Array.from(bytes, (b) => b.toString(16).padStart(2, '0').toUpperCase()).join(' ');

export const fromHex = (hex: string): Bytes =>
  Uint8Array.from(hex.trim().split(/\s+/).map((h) => parseInt(h, 16)));

export const sameBytes = (a: ArrayLike<number>, b: ArrayLike<number>): boolean => {
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) return false;
  return true;
};

/** Split a non-negative integer into big-endian 7-bit groups. */
export function to7bit(value: number, length: number): number[] {
  if (!Number.isInteger(value) || value < 0 || value >= 2 ** (7 * length)) {
    throw new RangeError(`${value} does not fit in ${length} 7-bit byte(s)`);
  }
  const out: number[] = [];
  for (let i = length - 1; i >= 0; i--) out.push((value >> (7 * i)) & 0x7f);
  return out;
}

export const from7bit = (bytes: ArrayLike<number>): number => {
  let value = 0;
  for (let i = 0; i < bytes.length; i++) value = (value << 7) | (bytes[i] & 0x7f);
  return value;
};
