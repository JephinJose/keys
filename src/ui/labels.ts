import type { PianoValues } from '../piano/liveState';
import type { SessionStatus } from '../piano/session';
import type { ParamName } from '../protocol/params';
import { toneName, type Tone } from '../protocol/tones';

export const STATUS: Record<SessionStatus, { text: string; tone: 'off' | 'busy' | 'ready' }> = {
  disconnected: { text: 'Not connected', tone: 'off' },
  connecting: { text: 'Connecting', tone: 'busy' },
  identifying: { text: 'Looking for the piano', tone: 'busy' },
  initializing: { text: 'Reading the piano', tone: 'busy' },
  ready: { text: 'Ready', tone: 'ready' },
  degraded: { text: 'Piano not answering', tone: 'busy' },
  reconnecting: { text: 'Reconnecting', tone: 'busy' },
};

const CHOICES: { [N in ParamName]?: readonly string[] } = {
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
