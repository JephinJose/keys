import { GS_SOUNDS, type GsSound } from '../data/sounds';
import type { EffectCode } from '../protocol/gs';
import { TEMPERAMENTS, type Temperament, type TemperamentName } from './temperament';

/** A preset played through the app with the piano's hidden (GS) sounds. */

export const MAX_LAYERS = 3;
export const CURVES = ['linear', 'soft', 'hard', 'organ'] as const;
export type Curve = (typeof CURVES)[number];
export type ZoneName = 'left' | 'right';

export const SPEEDS = { slow: 20, medium: 64, fast: 110 } as const;
export type Speed = keyof typeof SPEEDS;
/** Effects whose first control is their speed. `tone`: the parameters for low and high gain. */
export const EFFECTS = {
  rotary: { name: 'Rotary speaker', code: [0x01, 0x22], speeds: ['slow', 'fast'], tone: [14, 15] },
  tremolo: { name: 'Tremolo', code: [0x01, 0x25], speeds: ['slow', 'medium', 'fast'], tone: [6, 7] },
  autoPan: { name: 'Auto pan', code: [0x01, 0x26], speeds: ['slow', 'medium', 'fast'], tone: [6, 7] },
  phaser: { name: 'Phaser', code: [0x01, 0x20], speeds: ['slow', 'medium', 'fast'], tone: [10, 11] },
  chorus: { name: 'Stereo chorus', code: [0x01, 0x42], speeds: ['slow', 'medium', 'fast'], tone: [9, 10] },
} as const satisfies Record<string, { name: string; code: EffectCode; speeds: readonly Speed[]; tone: readonly [low: number, high: number] }>;
export type EffectName = keyof typeof EFFECTS;
export const EFFECT_NAMES = Object.keys(EFFECTS) as EffectName[];

/** The four-band equalizer. It takes the place of an effect, because the piano has room for one. */
export const EQUALIZER = { code: [0x01, 0x00] as EffectCode, low: 2, mid1: 4, mid2: 7, high: 10 };
export const MAX_GAIN = 12;
export interface Eq { low: number; mid: number; high: number }
export const FLAT: Eq = { low: 0, mid: 0, high: 0 };
export const isFlat = (eq: Eq | undefined): boolean => !eq || (eq.low === 0 && eq.mid === 0 && eq.high === 0);

/** Filter and envelope settings go from -50 to 50. Some sounds react only a little. */
export const MAX_SHAPE = 50;

export interface Layer {
  id: string;
  /** Key into GS_SOUNDS, see soundKey(). */
  sound: string;
  volume: number;
  octave: number;
  transpose: number;
  curve: Curve;
  reverb: number;
  chorus: number;
  /** Follow the pedals. */
  pedal: boolean;
  /** Goes through the preset's effect, if it has one. */
  effect: boolean;
  /** Slower or faster than the sound's own, 0 when absent. */
  attack?: number;
  release?: number;
}

export interface ExpandedSetup {
  /** First note of the right zone. Null: no split, and only the right zone plays. */
  split: number | null;
  left: Layer[];
  right: Layer[];
  /** 0..7, or null for "leave as is". */
  reverbType: number | null;
  chorusType: number | null;
  /** The piano has one effect, shared by all layers that use it. */
  effect: { type: EffectName; speed: Speed } | null;
  /** Darker or brighter, for all sounds. The rest is absent when it is left alone. */
  brightness?: number;
  eq?: Eq;
  temperament?: Temperament;
  reverbTime?: number;
}

export const createSetup = (right: Layer[]): ExpandedSetup => ({
  split: null, left: [], right, reverbType: null, chorusType: null, effect: null,
});

export const soundKey = (s: Pick<GsSound, 'pc' | 'msb' | 'lsb'>): string => `${s.pc}/${s.msb}/${s.lsb}`;
const BY_KEY = new Map(GS_SOUNDS.map((s) => [soundKey(s), s]));
export const findSound = (key: string): GsSound | undefined => BY_KEY.get(key);
export const soundName = (key: string): string => findSound(key)?.name ?? 'Unknown sound';

export const createLayer = (id: string, sound: string): Layer => ({
  id, sound, volume: 100, octave: 0, transpose: 0, curve: 'linear', reverb: 40, chorus: 0, pedal: true, effect: true,
});

export const zonesOf = (s: ExpandedSetup): { zone: ZoneName; layers: Layer[] }[] =>
  s.split === null
    ? [{ zone: 'right', layers: s.right }]
    : [{ zone: 'left', layers: s.left }, { zone: 'right', layers: s.right }];

/** An organ is equally loud however hard you play. */
const ORGAN_VELOCITY = 100;
const CURVE_POWER = { linear: 1, soft: 0.6, hard: 1.6 };
export const shapeVelocity = (velocity: number, curve: Curve): number =>
  curve === 'organ' ? ORGAN_VELOCITY : Math.max(1, Math.min(127, Math.round(127 * (velocity / 127) ** CURVE_POWER[curve])));

/** The note a layer plays for a key, or null when it falls off the keyboard. */
export function layerNote(layer: Layer, key: number): number | null {
  const note = key + layer.octave * 12 + layer.transpose;
  return note >= 0 && note <= 127 ? note : null;
}

const isObject = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);
const int = (v: unknown, min: number, max: number, fallback: number): number =>
  Number.isInteger(v) && (v as number) >= min && (v as number) <= max ? (v as number) : fallback;

/** A setting that is only written down when it does something. */
const unless = <K extends string, V>(usual: V, key: K, value: V): { [P in K]?: V } =>
  (value === usual ? {} : { [key]: value }) as { [P in K]?: V };

function sanitizeLayers(raw: unknown, newId: () => string): Layer[] {
  if (!Array.isArray(raw)) return [];
  return raw
    .filter(isObject)
    .filter((l) => typeof l.sound === 'string' && BY_KEY.has(l.sound))
    .slice(0, MAX_LAYERS)
    .map((l) => ({
      id: typeof l.id === 'string' && l.id ? l.id.slice(0, 100) : newId(),
      sound: l.sound as string,
      volume: int(l.volume, 0, 127, 100),
      octave: int(l.octave, -3, 3, 0),
      transpose: int(l.transpose, -11, 11, 0),
      curve: CURVES.includes(l.curve as Curve) ? (l.curve as Curve) : 'linear',
      reverb: int(l.reverb, 0, 127, 40),
      chorus: int(l.chorus, 0, 127, 0),
      pedal: l.pedal !== false,
      effect: l.effect !== false,
      ...unless(0, 'attack', int(l.attack, -MAX_SHAPE, MAX_SHAPE, 0)),
      ...unless(0, 'release', int(l.release, -MAX_SHAPE, MAX_SHAPE, 0)),
    }));
}

function sanitizeEq(raw: unknown): { eq?: Eq } {
  if (!isObject(raw)) return {};
  const gain = (v: unknown) => int(v, -MAX_GAIN, MAX_GAIN, 0);
  const eq = { low: gain(raw.low), mid: gain(raw.mid), high: gain(raw.high) };
  return isFlat(eq) ? {} : { eq };
}

function sanitizeTemperament(raw: unknown): { temperament?: Temperament } {
  if (!isObject(raw) || !Object.hasOwn(TEMPERAMENTS, String(raw.type)) || raw.type === 'equal') return {};
  return { temperament: { type: raw.type as TemperamentName, key: int(raw.key, 0, 11, 0) } };
}

function sanitizeEffect(raw: unknown): ExpandedSetup['effect'] {
  if (!isObject(raw) || !EFFECT_NAMES.includes(raw.type as EffectName)) return null;
  const type = raw.type as EffectName;
  const speeds: readonly Speed[] = EFFECTS[type].speeds;
  return { type, speed: speeds.includes(raw.speed as Speed) ? (raw.speed as Speed) : speeds[0] };
}

/** Clean up data from a file or storage. Null means this is a normal panel preset. */
export function sanitizeExpanded(raw: unknown, newId: () => string): ExpandedSetup | null {
  if (!isObject(raw)) return null;
  const split = int(raw.split, 22, 108, -1);
  const reverb = int(raw.reverbType, 0, 7, -1);
  const chorus = int(raw.chorusType, 0, 7, -1);
  return {
    split: split < 0 ? null : split,
    left: sanitizeLayers(raw.left, newId),
    right: sanitizeLayers(raw.right, newId),
    reverbType: reverb < 0 ? null : reverb,
    chorusType: chorus < 0 ? null : chorus,
    effect: sanitizeEffect(raw.effect),
    ...unless(0, 'brightness', int(raw.brightness, -MAX_SHAPE, MAX_SHAPE, 0)),
    ...sanitizeEq(raw.eq),
    ...sanitizeTemperament(raw.temperament),
    ...unless(-1, 'reverbTime', int(raw.reverbTime, 0, 127, -1)),
  };
}

export const DEFAULT_SOUND = '5/25/64'; // Wurly 200
export const DEFAULT_ORGAN = '17/0/69'; // Full Stops

/** Quieter and rounder, for the left hand of an organ split. */
export const LOWER_ORGAN = '17/0/66';

/** An organ that behaves like one: even touch, and a rotary speaker to switch while playing. */
export const createOrgan = (id: string, sound = DEFAULT_ORGAN): ExpandedSetup => ({
  ...createSetup([{ ...createLayer(id, sound), curve: 'organ' }]), effect: { type: 'rotary', speed: 'slow' },
});

/** Every word must appear in the name or category. */
export function searchSounds(query: string, accept: (s: GsSound) => boolean = () => true): GsSound[] {
  const words = query.toLowerCase().split(/\s+/).filter(Boolean);
  return GS_SOUNDS.filter((s) => accept(s) && words.every((w) => `${s.name} ${s.category}`.toLowerCase().includes(w)));
}
