import { sameBytes, type Bytes } from './bytes';

export const IDENTITY_REQUEST: Bytes = Uint8Array.of(0xf0, 0x7e, 0x10, 0x06, 0x01, 0xf7);
export const FP30_IDENTITY: Bytes = Uint8Array.of(
  0xf0, 0x7e, 0x10, 0x06, 0x02, 0x41, 0x42, 0x00, 0x00, 0x20, 0x00, 0x01, 0x00, 0x00, 0xf7,
);

/** 'fp30' exact match, 'roland' another Roland or firmware, 'other' not a Roland. */
export type IdentityMatch = 'fp30' | 'roland' | 'other';

/** Returns null when the message is not an identity reply. */
export function parseIdentity(msg: Bytes): IdentityMatch | null {
  if (msg.length < 7 || msg[0] !== 0xf0 || msg[1] !== 0x7e || msg[3] !== 0x06 || msg[4] !== 0x02) return null;
  if (sameBytes(msg, FP30_IDENTITY)) return 'fp30';
  return msg[5] === 0x41 ? 'roland' : 'other';
}
