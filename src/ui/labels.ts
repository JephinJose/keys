import type { PianoValues } from '../piano/liveState';
import { sectionName } from '../multisplit/setup';
import { followsTouch } from '../multisplit/touch';
import { soundName, zonesOf, type ExpandedSetup } from '../presets/expanded';
import { MODE, valuesToSend, type Preset, type PresetField } from '../presets/preset';
import type { SessionStatus } from '../piano/session';
import type { ParamName } from '../protocol/params';
import { toneName, type Tone } from '../protocol/tones';

export const STATUS: Record<SessionStatus, { text: string; tone: 'off' | 'busy' | 'ready' }> = {
  disconnected: { text: 'Offline', tone: 'off' },
  connecting: { text: 'Connecting', tone: 'busy' },
  identifying: { text: 'Finding piano', tone: 'busy' },
  initializing: { text: 'Reading piano', tone: 'busy' },
  ready: { text: 'Ready', tone: 'ready' },
  degraded: { text: 'No reply', tone: 'busy' },
  reconnecting: { text: 'Reconnecting', tone: 'busy' },
};

export const CHOICES: { [N in ParamName]?: readonly string[] } = {
  keyboardMode: ['Single', 'Split', 'Dual', 'Twin'],
  twinMode: ['Pair', 'Individual'],
  speakerMode: ['Always on', 'Auto'],
  keyTouch: ['Fix', 'Super light', 'Light', 'Medium', 'Heavy', 'Super heavy'],
  metronomeOn: ['Off', 'On'],
  recorderPlay: ['Stopped', 'Playing'],
  metronomeBeat: ['0', '2', '3', '4', '5', '6'],
};
const SIGNED: ParamName[] = [
  'transpose', 'splitLeftShift', 'splitBalance', 'dualTone2Shift', 'dualBalance', 'brilliance',
];
const NOTES = ['C', 'C♯', 'D', 'E♭', 'E', 'F', 'F♯', 'G', 'A♭', 'A', 'B♭', 'B'];

export const signed = (n: number): string => (n > 0 ? `+${n}` : n < 0 ? `−${-n}` : '0');
export const noteName = (note: number): string => `${NOTES[note % 12]}${Math.floor(note / 12) - 1}`;

export function formatValue(name: ParamName, value: number | Tone | undefined): string {
  if (value === undefined) return '–';
  if (typeof value === 'object') return toneName(value);
  if (name === 'splitPoint') return noteName(value);
  if (name === 'masterTuning') return `${value.toFixed(1)} Hz`;
  if (SIGNED.includes(name) && value > 0) return `+${value}`;
  return CHOICES[name]?.[value] ?? String(value);
}

/** The current sound in plain words. */
export function describeSound(v: PianoValues): string {
  if (!v.tone) return '';
  const main = toneName(v.tone);
  if (v.keyboardMode === 1 && v.splitLeftTone) return `Split: ${toneName(v.splitLeftTone)} | ${main}`;
  if (v.keyboardMode === 2 && v.dualTone2) return `Dual: ${main} + ${toneName(v.dualTone2)}`;
  return v.keyboardMode === 3 ? `Twin: ${main}` : main;
}

export const FIELD_NAMES: Record<PresetField, string> = {
  keyboardMode: 'Keyboard mode', tone: 'Tone', splitLeftTone: 'Left tone', dualTone2: 'Second tone',
  splitPoint: 'Split point', splitLeftShift: 'Left octave', splitBalance: 'Split balance',
  dualTone2Shift: 'Second tone octave', dualBalance: 'Dual balance', twinMode: 'Twin mode',
  ambience: 'Ambience', brilliance: 'Brilliance', keyTouch: 'Key touch', transpose: 'Transpose',
  masterVolume: 'Volume', masterTuning: 'Tuning', metronomeTempo: 'Tempo', metronomeBeat: 'Metronome beat',
};
export const fieldList = (fields: PresetField[]): string =>
  fields.map((f) => FIELD_NAMES[f].toLowerCase()).join(', ');

const describeSetup = (setup: ExpandedSetup): string => {
  const zones = setup.multi ? setup.multi.sections.map(sectionName) : zonesOf(setup).map(({ layers }) => layers.map((l) => soundName(l.sound)).join(' + ') || 'no sound');
  if (setup.multi && followsTouch(setup.multi) && zones.length === 1) return `${zones[0]}, by touch`;
  return zones.length === 1 ? zones[0] : `Split: ${zones.join(' | ')}`;
};

/** The piano's own default, F♯3. */
export const DEFAULT_SPLIT = 54;
/** Where the right hand's sound starts, or null when all keys sound the same. */
export const splitOf = ({ values, expanded }: Pick<Preset, 'values' | 'expanded'>): number | null => {
  if (expanded) return expanded.split;
  return values.keyboardMode === MODE.split ? values.splitPoint ?? DEFAULT_SPLIT : null;
};

const tones = (...list: (Tone | undefined)[]): string[] => list.flatMap((t) => (t ? [toneName(t)] : []));

/** The sounds under each hand, for a quick look. `left` is null when there is no split. A multi-split has more than hands: all its sounds, from the low keys up. */
export function handsOf({ values, expanded }: { values: PianoValues | Preset['values']; expanded: ExpandedSetup | null }): { left: string[] | null; right: string[] } {
  if (expanded) {
    const names = (layers: ExpandedSetup['right']) => layers.map((l) => soundName(l.sound));
    if (expanded.multi) return { left: null, right: expanded.multi.sections.flatMap((s) => (s.touch ? [...new Set(names(s.layers))] : names(s.layers))) };
    return { left: expanded.split === null ? null : names(expanded.left), right: names(expanded.right) };
  }
  if (values.keyboardMode === MODE.split) return { left: tones(values.splitLeftTone), right: tones(values.tone) };
  return { left: null, right: tones(values.tone, values.keyboardMode === MODE.dual ? values.dualTone2 : undefined) };
}

/** One line in plain words, such as "Split: Accordion | Strings 1, ambience 2". */
export function summarize(preset: Pick<Preset, 'values' | 'expanded'>): string {
  if (preset.expanded) return describeSetup(preset.expanded);
  const v = valuesToSend(preset);
  const parts: string[] = [];
  const sound = describeSound(v);
  if (sound) parts.push(sound);
  else if (v.keyboardMode !== undefined) parts.push(CHOICES.keyboardMode![v.keyboardMode]);
  if (v.transpose) parts.push(`transpose ${formatValue('transpose', v.transpose)}`);
  if (v.masterVolume !== undefined) parts.push(`volume ${v.masterVolume}`);
  if (v.ambience !== undefined) parts.push(`ambience ${v.ambience}`);
  if (v.metronomeTempo !== undefined) parts.push(`tempo ${v.metronomeTempo}`);
  return parts.join(', ') || (Object.keys(v).length ? 'Small changes only' : 'Changes nothing yet');
}

/** The sounds, main first, joined: "Grand Piano 2 + Strings". */
export function soundLine(preset: Pick<Preset, 'values' | 'expanded'>): string {
  const { left, right } = handsOf(preset);
  return [...right, ...(left ?? [])].join(' + ');
}

/** Other sounds than the saved preset has: it is no longer that preset that plays. */
export const otherSounds = (saved: Pick<Preset, 'values' | 'expanded'>, now: Pick<Preset, 'values' | 'expanded'>): boolean =>
  JSON.stringify(handsOf(saved)) !== JSON.stringify(handsOf(now));
