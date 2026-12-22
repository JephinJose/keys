import { describe, expect, it } from 'vitest';
import { from7bit, fromHex, to7bit, toHex } from '../src/protocol/bytes';
import { addressAdd, addressBytes, buildDt1, buildRq1, checksum, parseRoland } from '../src/protocol/sysex';
import {
  INIT_COMPLETE, PARAM_NAMES, PARAMS, buildParamRead, buildParamWrite, decodeParam, encodeParam, paramDef,
  type ParamName,
} from '../src/protocol/params';
import { ALL_TONES, toneName } from '../src/protocol/tones';
import { FP30_IDENTITY, parseIdentity } from '../src/protocol/identity';
import { localControl, noteOn, panicMessages, selectSound } from '../src/protocol/channel';
import { buildGs, chorusType, reverbType, insertEffect, partEffect } from '../src/protocol/gs';

const P = 'F0 41 10 00 00 00 28';

describe('SysEx frames against captured traffic', () => {
  // From the brief and fp30remote's README, recorded on a real FP-30.
  it.each([
    [0x01000213, [0x3f], `${P} 12 01 00 02 13 3F 2B F7`],
    [0x01000213, [0x41], `${P} 12 01 00 02 13 41 29 F7`],
    [0x01000300, [0x00, 0x00], `${P} 12 01 00 03 00 00 00 7C F7`],
    [0x01000306, [0x01], `${P} 12 01 00 03 06 01 75 F7`],
    [0x01000300, [0x00, 0x01], `${P} 12 01 00 03 00 00 01 7B F7`],
    [0x01000700, [0, 0, 0, 0, 0, 0, 0, 0], `${P} 12 01 00 07 00 00 00 00 00 00 00 00 00 78 F7`],
  ])('DT1 %#', (address, data, hex) => {
    expect(toHex(buildDt1(address, data))).toBe(hex);
    expect(parseRoland(fromHex(hex))).toEqual({ type: 'dt1', address, data: Uint8Array.from(data) });
  });

  it('RQ1', () => {
    const hex = `${P} 11 01 00 07 00 00 00 00 08 70 F7`;
    expect(toHex(buildRq1(0x01000700, 8))).toBe(hex);
    expect(parseRoland(fromHex(hex))).toEqual({ type: 'rq1', address: 0x01000700, size: 8 });
  });

  it('checksum wraps to zero', () => {
    expect(checksum([0x40, 0x40])).toBe(0);
    expect(checksum([])).toBe(0);
  });

  it.each([
    ['bad checksum', `${P} 12 01 00 02 13 3F 2C F7`],
    ['wrong model', 'F0 41 10 00 00 00 19 12 01 00 02 13 3F 2B F7'],
    ['truncated', `${P} 12 01 00 02 13 3F 2B`],
    ['no data', `${P} 12 01 00 02 13 6A F7`],
    ['status byte inside', `${P} 12 01 00 02 13 90 5A F7`],
    ['note', '90 3C 40'],
  ])('rejects %s', (_name, hex) => expect(parseRoland(fromHex(hex))).toBeNull());

  it('rejects data that is not 7-bit', () => {
    expect(() => buildDt1(0x01000213, [0x80])).toThrow(RangeError);
    expect(() => buildDt1(0x01000213, [])).toThrow(RangeError);
    expect(() => addressBytes(0x01000080)).toThrow(RangeError);
  });

  it('address arithmetic carries at 7 bits', () => {
    expect(addressAdd(0x01000200, 0x13)).toBe(0x01000213);
    expect(addressAdd(0x0100027f, 1)).toBe(0x01000300);
  });

  it('7-bit groups round trip', () => {
    for (const v of [0, 1, 127, 128, 256, 16383]) expect(from7bit(to7bit(v, 2))).toBe(v);
    expect(() => to7bit(16384, 2)).toThrow(RangeError);
    expect(() => to7bit(-1, 1)).toThrow(RangeError);
  });
});

describe('parameters', () => {
  it.each(PARAM_NAMES)('%s round trips over its whole range', (name) => {
    const def = paramDef(name);
    if (def.kind === 'tone') {
      for (const t of ALL_TONES) expect(decodeParam(name, encodeParam(name, t as never))).toEqual(t);
      return;
    }
    for (let i = def.min * def.scale; i <= def.max * def.scale; i++) {
      const value = i / def.scale;
      const bytes = encodeParam(name, value as never);
      expect(bytes).toHaveLength(def.length);
      expect(bytes.every((b) => b >= 0 && b <= 127)).toBe(true);
      expect(decodeParam(name, bytes)).toBe(value);
    }
    expect(() => encodeParam(name, (def.min - 1) as never)).toThrow(RangeError);
    expect(() => encodeParam(name, (def.max + 1) as never)).toThrow(RangeError);
    expect(() => encodeParam(name, NaN as never)).toThrow(RangeError);
  });

  it.each([
    ['masterTuning', 440, [0x02, 0x00]],
    ['transposeWrite', 0, [0x40]],
    ['transposeWrite', -6, [0x3a]],
    ['splitBalance', 9, [0x49]],
    ['metronomeTempoWrite', 240, [0x01, 0x70]],
    ['tone', { category: 1, index: 3 }, [1, 0, 3]],
  ] as [ParamName, never, number[]][])('%s = %j encodes to known bytes', (name, value, bytes) => {
    expect(encodeParam(name, value)).toEqual(bytes);
  });

  it('transpose and tempo go to their write addresses', () => {
    expect(parseRoland(buildParamWrite('transpose', 3))).toMatchObject({ address: 0x01000307 });
    expect(parseRoland(buildParamWrite('metronomeTempo', 120))).toMatchObject({ address: 0x01000309 });
  });

  it('refuses writes that make no sense', () => {
    expect(() => buildParamWrite('speakerMode', 1)).toThrow(/read only/);
    expect(() => buildParamWrite('metronomeOn', 1)).toThrow(/read only/);
    expect(() => buildParamWrite('tone', { category: 0, index: 6 })).toThrow(/no such tone/);
    expect(() => buildParamRead('remoteControl')).toThrow(/write only/);
  });

  it('refuses every unverified address outside Lab', () => {
    const unverified = PARAM_NAMES.filter((n) => !PARAMS[n].verified);
    expect(unverified).toHaveLength(10);
    for (const name of unverified) {
      expect(() => buildParamWrite(name, 1 as never)).toThrow(/Lab/);
      expect(() => buildParamWrite(name, 1 as never, { lab: true })).not.toThrow();
    }
  });

  it('decodes out-of-range reports instead of throwing', () => {
    expect(decodeParam('transpose', [0x7f])).toBe(63);
    expect(toneName(decodeParam('tone', [5, 0, 9]))).toBe('Unknown tone 5/9');
  });

  it('matches the init mask fp30remote uses', () => expect(INIT_COMPLETE).toBe(0b10101110));
  it('has 35 panel tones', () => expect(ALL_TONES).toHaveLength(35));
});

describe('identity', () => {
  it('recognises the FP-30, other Rolands and other makers', () => {
    expect(parseIdentity(FP30_IDENTITY)).toBe('fp30');
    expect(parseIdentity(fromHex('F0 7E 10 06 02 41 42 00 00 20 00 02 00 00 F7'))).toBe('roland');
    expect(parseIdentity(fromHex('F0 7E 10 06 02 43 00 41 02 06 00 00 00 01 F7'))).toBe('other');
    expect(parseIdentity(fromHex('F0 7E 10 06 01 F7'))).toBeNull();
    expect(parseIdentity(noteOn(1, 60, 64))).toBeNull();
  });
});

describe('channel and GS messages', () => {
  it('local control', () => {
    expect(toHex(localControl(false))).toBe('B0 7A 00');
    expect(toHex(localControl(true))).toBe('B0 7A 7F');
  });
  it('selects a sound with a 1-based program number', () => {
    expect(selectSound(2, { pc: 5, msb: 25, lsb: 64 }).map(toHex)).toEqual(['B1 00 19', 'B1 20 40', 'C1 04']);
  });
  it('panic restores the keys first, then covers all 16 channels', () => {
    const msgs = panicMessages().map(toHex);
    expect(msgs[0]).toBe('B0 7A 7F');
    for (let ch = 0; ch < 16; ch++) {
      const s = (0xb0 + ch).toString(16).toUpperCase();
      for (const cc of ['7B 00', '78 00', '79 00']) expect(msgs).toContain(`${s} ${cc}`);
    }
  });
  it('rejects bad channels and data', () => {
    expect(() => noteOn(0, 60, 1)).toThrow(RangeError);
    expect(() => noteOn(17, 60, 1)).toThrow(RangeError);
    expect(() => noteOn(1, 128, 1)).toThrow(RangeError);
  });
  it('GS SysEx', () => {
    // The standard GS Reset is the best known reference value for this checksum.
    expect(toHex(buildGs([0x40, 0x00, 0x7f], [0x00]))).toBe('F0 41 10 42 12 40 00 7F 00 41 F7');
    expect(toHex(reverbType(4))).toBe('F0 41 10 42 12 40 01 30 04 0B F7');
    expect(toHex(chorusType(2))).toBe('F0 41 10 42 12 40 01 38 02 05 F7');
    expect(() => reverbType(8)).toThrow(RangeError);
    expect(toHex(insertEffect([1, 0x22]))).toBe('F0 41 10 42 12 40 03 00 01 22 1A F7');
    // Channel 10 is block 0, and the channels after it shift down by one.
    const address = (ch: number) => toHex(partEffect(ch, [1, 0x22], 127, 64, 64)).slice(15, 23);
    expect([1, 9, 10, 11, 16].map(address)).toEqual(['40 41 23', '40 49 23', '40 40 23', '40 4A 23', '40 4F 23']);
  });
});
