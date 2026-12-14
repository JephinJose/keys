import { GS_SOUNDS, type GsSound } from '../data/sounds';

/** A preset played through the app with the piano's hidden (GS) sounds. */

export const MAX_LAYERS = 3;
export const CURVES = ['linear', 'soft', 'hard'] as const;
export type Curve = (typeof CURVES)[number];
export type ZoneName = 'left' | 'right';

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
}

export interface ExpandedSetup {
  /** First note of the right zone. Null: no split, and only the right zone plays. */
  split: number | null;
  left: Layer[];
  right: Layer[];
  /** 0..7, or null for "leave as is". */
  reverbType: number | null;
  chorusType: number | null;
}

export const soundKey = (s: Pick<GsSound, 'pc' | 'msb' | 'lsb'>): string => `${s.pc}/${s.msb}/${s.lsb}`;
const BY_KEY = new Map(GS_SOUNDS.map((s) => [soundKey(s), s]));
export const findSound = (key: string): GsSound | undefined => BY_KEY.get(key);
export const soundName = (key: string): string => findSound(key)?.name ?? 'Unknown sound';

export const createLayer = (id: string, sound: string): Layer => ({
  id, sound, volume: 100, octave: 0, transpose: 0, curve: 'linear', reverb: 40, chorus: 0, pedal: true,
});

export const zonesOf = (s: ExpandedSetup): { zone: ZoneName; layers: Layer[] }[] =>
  s.split === null
    ? [{ zone: 'right', layers: s.right }]
    : [{ zone: 'left', layers: s.left }, { zone: 'right', layers: s.right }];

const CURVE_POWER: Record<Curve, number> = { linear: 1, soft: 0.6, hard: 1.6 };
export const shapeVelocity = (velocity: number, curve: Curve): number =>
  Math.max(1, Math.min(127, Math.round(127 * (velocity / 127) ** CURVE_POWER[curve])));

/** The note a layer plays for a key, or null when it falls off the keyboard. */
export function layerNote(layer: Layer, key: number): number | null {
  const note = key + layer.octave * 12 + layer.transpose;
  return note >= 0 && note <= 127 ? note : null;
}

const isObject = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);
const int = (v: unknown, min: number, max: number, fallback: number): number =>
  Number.isInteger(v) && (v as number) >= min && (v as number) <= max ? (v as number) : fallback;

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
    }));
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
  };
}

export const DEFAULT_SOUND = '5/25/64'; // Wurly 200

/** Every word must appear in the name or category. */
export function searchSounds(query: string, accept: (s: GsSound) => boolean = () => true): GsSound[] {
  const words = query.toLowerCase().split(/\s+/).filter(Boolean);
  return GS_SOUNDS.filter((s) => accept(s) && words.every((w) => `${s.name} ${s.category}`.toLowerCase().includes(w)));
}
