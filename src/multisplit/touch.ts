import { layerFor } from '../presets/convert';
import { HARDEST, MAX_SHAPE, POINT_GAP, SOFTEST, evenPoints, type Layer, type Section, type Sections, type Touch } from '../presets/expanded';
import { newId } from '../presets/preset';
import type { MultiSetup, Shelf } from './setup';

/** Experimental: sounds that follow how hard you play. Sections as in a multi-split, whose layers are levels from soft to hard. */

const [GRAND, WURLY, STRINGS, BRASS, BASS] = ['1/0/68', '5/25/64', '50/0/71', '62/121/0', '33/0/67'];
const BLEND = 24;

const level = (sound: string, patch: Partial<Layer> = {}): Layer => ({ ...layerFor(sound), ...patch });
export const touchSection = (layers: Layer[] = [level(GRAND)], touch: Partial<Touch> = {}): Section => ({
  id: newId(), octave: 0, layers, touch: { points: evenPoints(layers.length), blend: BLEND, add: false, ...touch },
});

/** One grand from mellow to bright. The same sound at every level, so nothing but its colour changes. */
const grand = () => touchSection(
  [level(GRAND, { brightness: -30 }), level(GRAND), level(GRAND, { brightness: 20 })], { points: [50, 90], blend: 36 });

/** Starting points, each showing something else that touch can do. */
export const STARTERS: readonly { name: string; about: string; make: () => Sections }[] = [
  { name: 'Living grand', about: 'Mellow when soft, bright when hard', make: () => ({ sections: [grand()], splits: [] }) },
  {
    name: 'Biting e-piano', about: 'Round when soft, with an edge when hard',
    make: () => ({ sections: [touchSection([level(WURLY, { brightness: -20 }), level(WURLY, { brightness: 30 })], { points: [82] })], splits: [] }),
  },
  {
    name: 'Strings and brass', about: 'Play harder to add brass',
    make: () => ({ sections: [touchSection([level(STRINGS), level(BRASS, { volume: 84 })], { points: [84], blend: 30, add: true })], splits: [] }),
  },
  { name: 'Bass and grand', about: 'Split: bass on the left, the living grand on the right', make: () => ({ sections: [touchSection([level(BASS)]), grand()], splits: [48] }) },
];

export const createTouch = (name: string, make = STARTERS[0].make): MultiSetup => ({ id: newId(), name, ...make() });

export const TOUCH_TONES: Shelf = { key: 'keys.touchtone', first: () => createTouch(STARTERS[0].name) };

export const followsTouch = ({ sections }: Sections): boolean => sections.some((s) => s.touch);

/** Moves the velocity where a level comes in, but never past the points beside it. */
export function movePoint(touch: Touch, index: number, to: number): Touch {
  const { points } = touch;
  const min = index === 0 ? SOFTEST : points[index - 1] + POINT_GAP;
  const max = index === points.length - 1 ? HARDEST : points[index + 1] - POINT_GAP;
  return { ...touch, points: points.map((p, i) => (i === index ? Math.max(min, Math.min(max, Math.round(to))) : p)) };
}

/** A new hardest level: the same sound, a little brighter, so it is heard at once. */
export function addLevel(section: Section, id = newId()): Section {
  const { layers, touch } = section;
  if (!touch) return section;
  const last = layers[layers.length - 1];
  const made: Layer = { ...last, id, brightness: Math.min(MAX_SHAPE, (last.brightness ?? 0) + 20) };
  const top = touch.points[touch.points.length - 1];
  const at = top === undefined ? 80 : Math.round((top + 127) / 2);
  const points = at > HARDEST || at - (top ?? 0) < POINT_GAP ? evenPoints(layers.length + 1) : [...touch.points, at];
  return { ...section, layers: [...layers, made], touch: { ...touch, points } };
}

/** The level below it takes its place, or for the softest one, the level above. */
export function removeLevel(section: Section, index: number): Section {
  const { layers, touch } = section;
  if (layers.length < 2) return section;
  const without = <T,>(list: readonly T[], at: number) => list.filter((_, i) => i !== at);
  return { ...section, layers: without(layers, index), ...(touch && { touch: { ...touch, points: without(touch.points, Math.max(0, index - 1)) } }) };
}

/** Plain words for the levels of a section. */
export const levelNames = (count: number, add: boolean): string[] =>
  count === 1 ? ['All strengths'] : add ? ['Always', '+ Harder', '+ Hardest'].slice(0, count) : count === 2 ? ['Soft', 'Hard'] : ['Soft', 'Medium', 'Hard'];
