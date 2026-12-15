import { UsbIcon } from './icons';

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
