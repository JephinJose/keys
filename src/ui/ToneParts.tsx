import type { ComponentChildren } from 'preact';

export type Side = 'touch' | 'sounds' | 'settings';

/** The right half of the Tone page: the sounds to choose from, or how the preset is shaped. */
export function SideTabs({ side, choose, touch = false }: { side: Side; choose: (side: Side) => void; touch?: boolean }) {
  return (
    <div class="side-tabs" role="group" aria-label="Show">
      {touch && <button type="button" aria-pressed={side === 'touch'} onClick={() => choose('touch')}>Touch</button>}
      <button type="button" aria-pressed={side === 'sounds'} onClick={() => choose('sounds')}>Sounds</button>
      <button type="button" aria-pressed={side === 'settings'} onClick={() => choose('settings')}>Settings</button>
    </div>
  );
}

/** A small − value ＋, for the strips beside each sound. */
export function Mini({ label, value, down, up }: { label: string; value: string; down?: () => void; up?: () => void }) {
  return (
    <div class="mini" role="group" aria-label={label}>
      <small>{label}</small>
      <button type="button" aria-label={`${label} down`} disabled={!down} onClick={down}>−</button>
      <output>{value}</output>
      <button type="button" aria-label={`${label} up`} disabled={!up} onClick={up}>＋</button>
    </div>
  );
}

/** One sound of the preset: tap the name to choose it in the list, and its level and octave beside it. */
export function Strip({ side, label, name, on, choose, children }: {
  side: '' | 'left' | 'right';
  label: string;
  name: string;
  on: boolean;
  choose: () => void;
  children?: ComponentChildren;
}) {
  return (
    <div class={`layer-strip ${side}`}>
      <button type="button" class="layer-name" aria-pressed={on} onClick={choose}><small>{label}</small><span>{name}</span></button>
      {children}
    </div>
  );
}
