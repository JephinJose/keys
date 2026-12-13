import { describe, expect, it } from 'vitest';
import { fromHex, toHex } from '../src/protocol/bytes';
import { BleMidiDecoder, encodeBleMidi } from '../src/protocol/bleMidi';
import { MidiStreamParser } from '../src/protocol/midiStream';
import { buildDt1 } from '../src/protocol/sysex';

const decode = (...packets: string[]): string[] => {
  const out: string[] = [];
  const decoder = new BleMidiDecoder((m) => out.push(toHex(m)));
  for (const p of packets) decoder.push(fromHex(p));
  return out;
};

describe('BLE-MIDI encoding', () => {
  it('frames a note as header, timestamp, message', () => {
    // 1000 ms = 0b0000111_1101000
    expect(encodeBleMidi(fromHex('90 3C 40'), 1000).map(toHex)).toEqual(['87 E8 90 3C 40']);
  });

  it('wraps the 13-bit clock', () => {
    expect(toHex(encodeBleMidi(fromHex('FE'), 8192)[0])).toBe('80 80 FE');
    expect(toHex(encodeBleMidi(fromHex('FE'), 8191.9)[0])).toBe('BF FF FE');
  });

  it('splits SysEx: timestamp on the first packet and before F7 only', () => {
    const packets = encodeBleMidi(fromHex('F0 41 10 00 00 00 28 12 01 00 02 13 3F 2B F7'), 0, 10).map(toHex);
    expect(packets).toEqual(['80 80 F0 41 10 00 00 00 28 12', '80 01 00 02 13 3F 2B 80 F7']);
  });

  it('round trips every SysEx length at several packet sizes', () => {
    for (const size of [5, 20, 23, 185]) {
      for (let n = 1; n <= 130; n++) {
        const msg = buildDt1(0x01000200, Array.from({ length: n }, (_, i) => i & 0x7f));
        // A timestamp of 0x77 encodes as F7, the awkward case for decoders.
        for (const time of [0, 0x77, 4242]) {
          const packets = encodeBleMidi(msg, time, size);
          expect(packets.every((p) => p.length <= size)).toBe(true);
          expect(decode(...packets.map(toHex))).toEqual([toHex(msg)]);
        }
      }
    }
  });
});

describe('BLE-MIDI decoding', () => {
  it('several messages in one packet', () =>
    expect(decode('80 80 90 3C 40 81 80 3C 00')).toEqual(['90 3C 40', '80 3C 00']));
  it('running status, with and without timestamps', () =>
    expect(decode('80 80 90 3C 40 3E 41 82 40 42')).toEqual(['90 3C 40', '90 3E 41', '90 40 42']));
  it('one-byte program change', () => expect(decode('80 80 C0 04')).toEqual(['C0 04']));
  it('SysEx over three packets', () =>
    expect(decode('80 80 F0 41 10', '80 01 02', '80 03 81 F7')).toEqual(['F0 41 10 01 02 03 F7']));
  it('F7 alone in its own packet', () => expect(decode('80 80 F0 41', '80 81 F7')).toEqual(['F0 41 F7']));
  it('F7 without its timestamp', () => expect(decode('80 80 F0 41 F7')).toEqual(['F0 41 F7']));
  it('active sensing in the middle of a SysEx', () =>
    expect(decode('80 80 F0 41', '80 81 FE', '80 10 82 F7')).toEqual(['FE', 'F0 41 10 F7']));
  it('SysEx followed by a note in the same packet', () =>
    expect(decode('80 80 F0 41 81 F7 81 90 3C 40')).toEqual(['F0 41 F7', '90 3C 40']));
  it('SysEx tail with a lost start is never mistaken for notes', () =>
    expect(decode('80 80 90 3C 40', '80 01 02 03 04 81 F7')).toEqual(['90 3C 40']));
  it('a lost SysEx end does not swallow what follows', () =>
    expect(decode('80 80 F0 41 10', '80 80 90 3C 40', '80 80 F0 42 81 F7')).toEqual(['90 3C 40', 'F0 42 F7']));
  it('junk packets', () => expect(decode('80', '00 01 02', '80 80')).toEqual([]));
});

describe('MIDI stream parser', () => {
  const parse = (...chunks: string[]) => {
    const out: string[] = [];
    const p = new MidiStreamParser((m) => out.push(toHex(m)));
    for (const c of chunks) p.push(fromHex(c));
    return out;
  };
  it('joins split messages and separates merged ones', () =>
    expect(parse('F0 41', '10 F7 90 3C', '40 C0 01')).toEqual(['F0 41 10 F7', '90 3C 40', 'C0 01']));
  it('real-time bytes do not disturb a message', () =>
    expect(parse('90 F8 3C FE 40')).toEqual(['F8', 'FE', '90 3C 40']));
  it('drops a runaway SysEx', () => {
    const out: string[] = [];
    const p = new MidiStreamParser((m) => out.push(toHex(m)));
    p.push([0xf0, ...new Array(5000).fill(1), 0xf7, 0x90, 1, 2]);
    expect(out).toEqual(['90 01 02']);
  });
});
