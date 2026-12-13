import { from7bit, to7bit, type Bytes } from './bytes';

/** Roland panel-engine SysEx: 4-byte model ID, 4-byte addresses. */
const HEADER = [0xf0, 0x41, 0x10, 0x00, 0x00, 0x00, 0x28] as const;
const CMD_RQ1 = 0x11;
const CMD_DT1 = 0x12;

export function checksum(bytes: ArrayLike<number>): number {
  let sum = 0;
  for (let i = 0; i < bytes.length; i++) sum += bytes[i];
  return (0x80 - (sum % 0x80)) & 0x7f;
}

/** Addresses are written as 32-bit numbers in which every byte is 7-bit clean. */
export function addressBytes(address: number): number[] {
  const out = [24, 16, 8, 0].map((shift) => (address >>> shift) & 0xff);
  if (out.some((b) => b > 0x7f)) throw new RangeError(`Invalid address 0x${address.toString(16)}`);
  return out;
}

export const addressFromBytes = (b: ArrayLike<number>): number =>
  ((b[0] << 24) | (b[1] << 16) | (b[2] << 8) | b[3]) >>> 0;

/** Add an offset to an address, carrying at 7 bits (0x0100027F + 1 = 0x01000300). */
export const addressAdd = (address: number, offset: number): number =>
  addressFromBytes(to7bit(from7bit(addressBytes(address)) + offset, 4));

function frame(command: number, address: number, payload: ArrayLike<number>): Bytes {
  const body = [...addressBytes(address), ...Array.from(payload)];
  if (body.some((b) => !Number.isInteger(b) || b < 0 || b > 0x7f)) {
    throw new RangeError('SysEx data must be 7-bit');
  }
  return Uint8Array.from([...HEADER, command, ...body, checksum(body), 0xf7]);
}

/** DT1: write data to an address. */
export const buildDt1 = (address: number, data: ArrayLike<number>): Bytes => {
  if (data.length === 0) throw new RangeError('DT1 needs data');
  return frame(CMD_DT1, address, data);
};

/** RQ1: ask for `size` bytes starting at an address. */
export const buildRq1 = (address: number, size: number): Bytes =>
  frame(CMD_RQ1, address, to7bit(size, 4));

export type RolandMessage =
  | { type: 'dt1'; address: number; data: Bytes }
  | { type: 'rq1'; address: number; size: number };

/** Parse a panel-engine message. Returns null for anything else, including bad checksums. */
export function parseRoland(msg: Bytes): RolandMessage | null {
  // Header 7 + command 1 + address 4 + at least one data byte + checksum + F7.
  if (msg.length < 15 || msg[msg.length - 1] !== 0xf7) return null;
  for (let i = 0; i < HEADER.length; i++) if (msg[i] !== HEADER[i]) return null;
  const body = msg.subarray(8, -2);
  if (body.some((b) => b > 0x7f) || checksum(body) !== msg[msg.length - 2]) return null;
  const address = addressFromBytes(body);
  const data = body.slice(4);
  if (msg[7] === CMD_DT1) return { type: 'dt1', address, data };
  if (msg[7] === CMD_RQ1 && data.length === 4) return { type: 'rq1', address, size: from7bit(data) };
  return null;
}
