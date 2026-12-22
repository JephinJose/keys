/**
 * The FP-30 address map. This is the only place that knows addresses.
 *
 * `verified: true` entries were confirmed on a real FP-30 by fp30remote.
 * `verified: false` entries come from evanraalte/RolandPiano and may only be
 * written from Lab. To promote one, change its flag here.
 */
import { from7bit, to7bit, type Bytes } from './bytes';
import { buildDt1, buildRq1 } from './sysex';
import { isKnownTone, type Tone } from './tones';

interface ParamBase {
  address: number;
  length: number;
  /** 'r' read only, 'w' write only, 'rw' both at the same address. */
  access: 'r' | 'w' | 'rw';
  verified: boolean;
}

export interface NumberParam extends ParamBase {
  kind: 'number';
  min: number;
  max: number;
  /** raw = value * scale + offset */
  offset: number;
  scale: number;
  /** Read-only here; writes go to this other parameter. */
  writeVia?: string;
}

export interface ToneParam extends ParamBase {
  kind: 'tone';
}

export type ParamDef = NumberParam | ToneParam;

type Extra = Partial<Pick<NumberParam, 'length' | 'access' | 'offset' | 'scale' | 'writeVia' | 'verified'>>;

const num = (address: number, min: number, max: number, extra: Extra = {}): NumberParam => ({
  kind: 'number', address, min, max, length: 1, access: 'rw', offset: 0, scale: 1, verified: true, ...extra,
});
const signed = (address: number, min: number, max: number, extra: Extra = {}) =>
  num(address, min, max, { offset: 0x40, ...extra });
const tone = (address: number): ToneParam => ({ kind: 'tone', address, length: 3, access: 'rw', verified: true });
const unverified = (address: number): NumberParam => num(address, 0, 127, { verified: false });

export const PARAMS = {
  transpose: signed(0x01000101, -6, 5, { access: 'r', writeVia: 'transposeWrite' }),
  recorderPlay: num(0x01000103, 0, 1),
  playbackBar: num(0x01000105, 0, 0x3fff, { length: 2, access: 'r' }),
  metronomeTempo: num(0x01000108, 10, 240, { length: 2, access: 'r', writeVia: 'metronomeTempoWrite' }),
  // No writeVia: the write address is a toggle, so setting it needs the current value.
  metronomeOn: num(0x0100010f, 0, 1, { access: 'r' }),
  speakerMode: num(0x01000110, 0, 1, { access: 'r' }),

  keyboardMode: num(0x01000200, 0, 3),
  splitPoint: num(0x01000201, 35, 95),
  splitLeftShift: signed(0x01000202, -2, 2),
  splitBalance: signed(0x01000203, -9, 9),
  dualTone2Shift: signed(0x01000204, -2, 2),
  dualBalance: signed(0x01000205, -9, 9),
  twinMode: num(0x01000206, 0, 1),
  tone: tone(0x01000207),
  splitLeftTone: tone(0x0100020a),
  dualTone2: tone(0x0100020d),
  masterVolume: num(0x01000213, 0, 100),
  masterTuning: num(0x01000218, 420, 460, { length: 2, scale: 10, offset: -4144 }),
  ambience: num(0x0100021a, 0, 4),
  brilliance: signed(0x0100021c, -1, 1),
  keyTouch: num(0x0100021d, 0, 5),
  metronomeBeat: num(0x0100021f, 0, 5),

  pushNotifications: num(0x01000300, 0, 1, { length: 2, access: 'w' }),
  remoteControl: num(0x01000306, 0, 1, { access: 'w' }),
  transposeWrite: signed(0x01000307, -6, 5, { access: 'w' }),
  metronomeTempoWrite: num(0x01000309, 10, 240, { length: 2, access: 'w' }),
  // fp30remote: "value always 0". Each write flips the metronome.
  metronomeToggle: num(0x01000509, 0, 0, { access: 'w' }),
  // Confirmed on a real FP-30 with WAV files on a USB stick, where writing recorderPlay did nothing. The switch plays or pauses
  // the song. Next and Previous choose one while none plays; on a playing song they only pause it.
  songToggle: num(0x01000505, 0, 0, { access: 'w' }),
  songNext: num(0x0100050b, 0, 0, { access: 'w' }),
  songPrevious: num(0x0100050a, 0, 0, { access: 'w' }),

  // From RolandPiano and the FP-30X notes: 0 for a press, 1 for each repeat while held.
  songRewind: num(0x01000500, 0, 1, { access: 'w', verified: false }),
  songForward: num(0x01000501, 0, 1, { access: 'w', verified: false }),
  songReset: num(0x01000502, 0, 1, { access: 'w', verified: false }),
  splitRightShift: unverified(0x01000216),
  dualTone1Shift: unverified(0x01000217),
  headphones3d: unverified(0x0100021b),
  metronomePattern: unverified(0x01000220),
  metronomeVolume: unverified(0x01000221),
  metronomeTone: unverified(0x01000222),
  metronomeDownbeat: unverified(0x01000223),
} as const satisfies Record<string, ParamDef>;

export type ParamName = keyof typeof PARAMS;
export type ToneParamName = 'tone' | 'splitLeftTone' | 'dualTone2';
export type ParamValue<N extends ParamName = ParamName> = N extends ToneParamName ? Tone : number;

export const PARAM_NAMES = Object.keys(PARAMS) as ParamName[];
export const paramDef = (name: ParamName): ParamDef => PARAMS[name];

/** Areas read at start-up. Complete when every area has answered. */
export const INIT_AREAS = [
  { address: 0x01000100, size: 0x40 },
  { address: 0x01000200, size: 0x7f },
  { address: 0x01000300, size: 0x20 },
  { address: 0x01000500, size: 0x20 },
  { address: 0x01000700, size: 0x20 },
] as const;
export const areaBit = (address: number): number => 1 << ((address >> 8) & 0xf);
export const INIT_COMPLETE = INIT_AREAS.reduce((mask, a) => mask | areaBit(a.address), 0);

export function encodeParam<N extends ParamName>(name: N, value: ParamValue<N>): number[] {
  const def = paramDef(name);
  if (def.kind === 'tone') {
    const t = value as Tone;
    if (!isKnownTone(t)) throw new RangeError(`${name}: no such tone`);
    return [t.category, 0, t.index];
  }
  const v = value as number;
  if (!Number.isFinite(v) || v < def.min || v > def.max) {
    throw new RangeError(`${name}: ${v} is outside ${def.min}..${def.max}`);
  }
  // Rounding absorbs float error in scaled values such as 440.1 * 10.
  const scaled = def.scale === 1 ? v : Math.round(v * def.scale);
  return to7bit(scaled + def.offset, def.length);
}

/** Decodes whatever the piano reports, even values outside the documented range. */
export function decodeParam<N extends ParamName>(name: N, bytes: ArrayLike<number>): ParamValue<N> {
  const def = paramDef(name);
  if (bytes.length !== def.length) throw new RangeError(`${name}: expected ${def.length} byte(s)`);
  const value: Tone | number =
    def.kind === 'tone'
      ? { category: bytes[0], index: from7bit([bytes[1], bytes[2]]) }
      : (from7bit(bytes) - def.offset) / def.scale;
  return value as ParamValue<N>;
}

export function buildParamWrite<N extends ParamName>(
  name: N,
  value: ParamValue<N>,
  options: { lab?: boolean } = {},
): Bytes {
  const def = paramDef(name);
  if (!def.verified && !options.lab) throw new Error(`${name} is unverified and can only be written from Lab`);
  if (def.kind === 'number' && def.writeVia) {
    return buildParamWrite(def.writeVia as ParamName, value as number, options);
  }
  if (def.access === 'r') throw new Error(`${name} is read only`);
  return buildDt1(def.address, encodeParam(name, value));
}

export function buildParamRead(name: ParamName): Bytes {
  const def = paramDef(name);
  if (def.access === 'w') throw new Error(`${name} is write only`);
  return buildRq1(def.address, def.length);
}
