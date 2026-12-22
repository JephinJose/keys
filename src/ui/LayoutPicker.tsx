import { UsbIcon } from './icons';
import type { Preset } from '../presets/preset';
import { MODE } from '../presets/preset';

export const LAYOUTS = ['one', 'two', 'split', 'split2'] as const;
export type Layout = (typeof LAYOUTS)[number];
const NAMES: Record<Layout, string> = { one: 'Solo', two: 'Dual', split: 'Split', split2: 'Split Dual' };
const TITLES: Record<Layout, string> = { one: 'One sound', two: 'Two sounds together', split: 'Split: one sound per hand', split2: 'Split, two sounds on the right' };

/** A little keyboard with a bar for every sound. */
const Picture = ({ layout }: { layout: Layout }) => {
  const split = layout === 'split' || layout === 'split2';
  const two = layout === 'two' || layout === 'split2';
  return (
    <svg viewBox="0 0 48 22" aria-hidden="true">
      {split && <rect class="left" x="0" y="13" width="17" height="8" rx="2" />}
      <rect class="right" x={split ? 20 : 0} y="13" width={split ? 28 : 48} height="8" rx="2" />
      {two && <rect class="right second" x={split ? 20 : 0} y="2" width={split ? 28 : 48} height="8" rx="2" />}
    </svg>
  );
};

/** What the hands play. The FP-30 itself can split or play two sounds, but not both at once. */
export function LayoutPicker({ value, usb, choose }: { value: Layout | undefined; usb: boolean; choose: (layout: Layout) => void }) {
  return (
    <div class="layouts" role="group" aria-label="Keyboard">
      {LAYOUTS.map((layout) => (
        <button type="button" key={layout} aria-pressed={value === layout} disabled={layout === 'split2' && !usb && value !== layout} title={TITLES[layout]} onClick={() => choose(layout)}>
          <Picture layout={layout} />
          <span>{NAMES[layout]}{layout === 'split2' && <UsbIcon />}</span>
        </button>
      ))}
    </div>
  );
}

/** The layout a preset plays: none for one that leaves the keyboard as it is. */
export function layoutOf({ values, expanded }: Pick<Preset, 'values' | 'expanded'>): Layout | undefined {
  if (expanded?.multi) return undefined;
  if (expanded) {
    const split = expanded.split !== null;
    return expanded.right.length > 1 ? (split ? 'split2' : 'two') : split ? 'split' : 'one';
  }
  const mode = values.keyboardMode;
  return mode === MODE.split ? 'split' : mode === MODE.dual ? 'two' : mode === MODE.single ? 'one' : undefined;
}

/** Each layout keeps what was set in it while the editor is open: going back finds it again. */
export type SwitchLayout = (to: Layout, make: () => void) => void;
