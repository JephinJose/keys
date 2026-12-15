import { MODE, type PresetValues } from '../presets/preset';
import { toneName, type Tone } from '../protocol/tones';

const own = (tone: Tone): { name: string; values: PresetValues } => ({ name: toneName(tone), values: { keyboardMode: MODE.single, tone } });
/** The FP-30's own sounds, so they need no cable and no hidden-sound tricks. */
export const starters = [[0, 0], [0, 1], [1, 0], [1, 1], [2, 3], [2, 4], [2, 5], [2, 6]].map(([category, index]) => own({ category, index }));

