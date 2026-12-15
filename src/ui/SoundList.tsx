import { usePager } from './Paged';
import { useLayoutEffect, useState } from 'preact/hooks';
import type { KeysApp } from '../app';
import { findSound, searchSounds, soundKey } from '../presets/expanded';
import { ALL_TONES, toneName, type Tone } from '../protocol/tones';
import { useChanges } from './hooks';
import { UsbIcon } from './icons';
import { hiddenReady } from '../link';

/** One of the FP-30's own sounds, or the key of a hidden one. */
export type SoundChoice = { tone: Tone } | { sound: string };

const FILTERS: { label: string; categories: string[]; tones: (t: Tone) => boolean }[] = [
  { label: 'Piano', categories: ['Piano'], tones: (t) => t.category === 0 },
  { label: 'E-piano', categories: ['E. Piano'], tones: (t) => t.category === 1 && t.index <= 3 },
  { label: 'Organ', categories: ['Organ'], tones: (t) => t.category === 2 && t.index >= 3 && t.index <= 6 },
  { label: 'Strings', categories: ['Strings'], tones: (t) => t.category === 2 && [0, 1, 2, 15].includes(t.index) },
  { label: 'Pads', categories: ['Pad', 'Choir', 'Voice'], tones: (t) => t.category === 2 && [8, 10, 11, 12, 16, 17].includes(t.index) },
  { label: 'Bass', categories: ['Bass'], tones: (t) => t.category === 2 && t.index >= 18 && t.index <= 20 },
];
const FAVORITES = '★';
const ALL = 'All';
/** Up front, the ones played most; the rest behind ›. */
const MAIN = ['Piano', 'Organ', 'Bass', 'Strings'];

export const filterOf = (choice: SoundChoice | null): string =>
  (choice && FILTERS.find((f) => ('tone' in choice ? f.tones(choice.tone) : f.categories.includes(findSound(choice.sound)?.category ?? '')))?.label) ?? ALL;

/**
 * Every sound in one list: the FP-30's own first, then the hidden ones with a USB
 * sign. Those are grey until the piano is connected with a cable.
 */
export function SoundList({ app, selected, start, builtIn = true, pick }: {
  app: KeysApp;
  selected: SoundChoice | null;
  /** The instrument to show first. */
  start?: string;
  builtIn?: boolean;
  pick: (choice: SoundChoice) => void;
}) {
  const { library, settings, rig } = app;
  useChanges(library.onChange, settings.onChange, rig.session.onChange);
  const [filter, setFilter] = useState(start ?? filterOf(selected));
  const [more, setMore] = useState(!MAIN.includes(start ?? filterOf(selected)));
  const usb = hiddenReady(app);
  const favorites = library.library.favoriteSounds;
  const group = FILTERS.find((f) => f.label === filter);
  const tones = !builtIn || filter === FAVORITES ? [] : ALL_TONES.filter((t) => !group || group.tones(t));
  const sounds = searchSounds('', (s) => (filter === FAVORITES ? favorites.includes(soundKey(s)) : !group || group.categories.includes(s.category)));
  const isTone = (t: Tone) => selected !== null && 'tone' in selected && selected.tone.category === t.category && selected.tone.index === t.index;

  const [ref, pager, show] = usePager<HTMLDivElement>();
  // A new group opens where its chosen sound is, else at its first page.
  useLayoutEffect(() => show('[aria-pressed="true"]'), [filter]);
  return (
    <>
      <div class="sound-side">
      <div class="sound-filters">
        <div class="chips">
          {/* Back to the main ones on the left, on to more on the right. */}
          {more && <button type="button" class="more" aria-label="Main sounds" onClick={() => setMore(false)}>‹</button>}
          {(more ? [...FILTERS.map((f) => f.label).filter((l) => !MAIN.includes(l)), ALL] : MAIN).map((label) => (
            <button type="button" key={label} aria-pressed={label === filter} aria-label={label}
              onClick={() => setFilter(label)}>{label}</button>
          ))}
          {!more && <button type="button" class="more" aria-label="More sounds" onClick={() => setMore(true)}>›</button>}
        </div>
      </div>
      </div>
      <div class="sound-list paged" ref={ref}>
      <ul class="sounds">
        {tones.map((t) => (
          <li key={toneName(t)}>
            <button type="button" aria-pressed={isTone(t)} onClick={() => pick({ tone: t })}><span>{toneName(t)}</span><small>Built in</small></button>
          </li>
        ))}
        {sounds.map((s) => {
          const key = soundKey(s);
          return (
            <li key={key}>
              <button type="button" disabled={!usb} aria-pressed={selected !== null && 'sound' in selected && selected.sound === key}
                onClick={() => pick({ sound: key })}>
                <span>{s.name}</span><small>{s.category}<UsbIcon /></small>
              </button>
            </li>
          );
        })}
      </ul>
      {tones.length + sounds.length === 0 && <p>No sounds here.</p>}
      </div>
      {pager}
    </>
  );
}
