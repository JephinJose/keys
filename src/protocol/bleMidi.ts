import type { Bytes } from './bytes';
import { MidiStreamParser } from './midiStream';

export const DEFAULT_PACKET_SIZE = 20;

/**
 * Frame one complete MIDI message as BLE-MIDI packets.
 *
 * Every packet starts with a header byte. A timestamp byte precedes each status
 * byte, including the closing F7. SysEx continuation packets carry only the header.
 */
export function encodeBleMidi(msg: Bytes, timeMs: number, packetSize = DEFAULT_PACKET_SIZE): Bytes[] {
  if (packetSize < 5) throw new RangeError('BLE packet size is too small');
  if (msg.length === 0 || !(msg[0] & 0x80)) throw new RangeError('Message must start with a status byte');
  const time = Math.floor(timeMs) & 0x1fff; // 13-bit millisecond clock
  const header = 0x80 | (time >> 7);
  const timestamp = 0x80 | (time & 0x7f);

  if (msg[0] !== 0xf0) return [Uint8Array.of(header, timestamp, ...msg)];
  if (msg[msg.length - 1] !== 0xf7) throw new RangeError('SysEx must end with F7');

  const packets: Bytes[] = [];
  let packet = [header];
  const add = (...unit: number[]) => {
    // A unit (timestamp + status) is never split over two packets.
    if (packet.length + unit.length > packetSize) {
      packets.push(Uint8Array.from(packet));
      packet = [header];
    }
    packet.push(...unit);
  };
  for (const b of msg) {
    if (b & 0x80) add(timestamp, b);
    else add(b);
  }
  packets.push(Uint8Array.from(packet));
  return packets;
}

/** Stateful decoder: feed it characteristic notifications, get complete MIDI messages. */
export class BleMidiDecoder {
  private readonly parser: MidiStreamParser;

  constructor(emit: (msg: Bytes) => void) {
    this.parser = new MidiStreamParser(emit);
  }

  reset(): void {
    this.parser.reset();
  }

  push(packet: Bytes): void {
    if (packet.length < 2 || !(packet[0] & 0x80)) return;
    // Running status never crosses packets. Without this, the tail of a SysEx
    // whose start was lost could be mistaken for notes.
    this.parser.endShortMessage();
    let i = 1;
    while (i < packet.length) {
      const b = packet[i++];
      if (!(b & 0x80)) {
        this.parser.push([b]);
        continue;
      }
      const next = packet[i];
      // A high bit here is a timestamp. Some devices omit it before F7, so accept a
      // bare F7 when it cannot be a timestamp (nothing with a high bit follows it).
      if (b === 0xf7 && this.parser.inSysex && (next === undefined || !(next & 0x80))) {
        this.parser.push([b]);
      } else if (next !== undefined && next & 0x80) {
        this.parser.push([next]);
        i++;
      }
      // Otherwise: timestamp followed by running-status data, handled next time round.
    }
  }
}
