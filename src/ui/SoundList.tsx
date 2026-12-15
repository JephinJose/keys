import { usePager } from './Paged';
import { useState } from 'preact/hooks';
import type { KeysApp } from '../app';
import { findSound, searchSounds, soundKey } from '../presets/expanded';
import { ALL_TONES, toneName, type Tone } from '../protocol/tones';
import { useChanges } from './hooks';
import { UsbIcon } from './icons';
import { hiddenReady, linkType } from '../link';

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
  const [query, setQuery] = useState('');
  const usb = hiddenReady(app);
  const favorites = library.library.favoriteSounds;
  const group = FILTERS.find((f) => f.label === filter);
  const words = query.toLowerCase().split(/\s+/).filter(Boolean);
  // A search looks everywhere, except when looking through favourites.
  const tones = !builtIn || filter === FAVORITES ? [] : ALL_TONES.filter((t) =>
    words.length ? words.every((w) => toneName(t).toLowerCase().includes(w)) : !group || group.tones(t));
  const sounds = searchSounds(query, (s) => {
    if (filter === FAVORITES) return favorites.includes(soundKey(s));
    return words.length > 0 || !group || group.categories.includes(s.category);
  });
  const isTone = (t: Tone) => selected !== null && 'tone' in selected && selected.tone.category === t.category && selected.tone.index === t.index;
  const overBluetooth = rig.session.snapshot.status === 'ready' && linkType(rig.transport) === 'Bluetooth';

  const [ref, pager] = usePager<HTMLDivElement>();
  return (
    <>
      <div class="sound-side">
      <div class="sound-filters">
        <div class="chips">
          {[...FILTERS.map((f) => f.label), ALL, FAVORITES].map((label) => (
            <button type="button" key={label} aria-pressed={label === filter} aria-label={label === FAVORITES ? 'Favourite sounds' : label}
              onClick={() => { setFilter(label); setQuery(''); }}>{label}</button>
          ))}
        </div>
        <input type="search" placeholder="Search all sounds" aria-label="Search sounds" value={query}
          onInput={(e) => setQuery(e.currentTarget.value)} />
      </div>
      {!usb && (
        <div class="notice calm">
          <span>Sounds with <UsbIcon /> need the piano on a USB cable.</span>
          {overBluetooth && <button type="button" onClick={() => settings.set({ hiddenAnyway: true })}>Use them anyway</button>}
        </div>
      )}
      </div>
      <div class="sound-list paged" ref={ref}>{pager}
      <ul class="sounds">
        {tones.map((t) => (
          <li key={toneName(t)}>
            <button type="button" aria-pressed={isTone(t)} onClick={() => pick({ tone: t })}><span>{toneName(t)}</span><small>Built in</small></button>
          </li>
        ))}
        {sounds.map((s) => {
          const key = soundKey(s);
          const favorite = favorites.includes(key);
          return (
            <li key={key}>
              <button type="button" disabled={!usb} aria-pressed={selected !== null && 'sound' in selected && selected.sound === key}
                onClick={() => pick({ sound: key })}>
                <span>{s.name}</span><small>{s.category}<UsbIcon /></small>
              </button>
              <button type="button" class="star" aria-pressed={favorite} aria-label={`Favourite ${s.name}`}
                onClick={() => library.toggleFavoriteSound(key)}>{favorite ? '★' : '☆'}</button>
            </li>
          );
        })}
      </ul>
      {tones.length + sounds.length === 0 && <p>{filter === FAVORITES && !query ? 'Tap ☆ next to a sound to keep it here.' : 'No sounds match.'}</p>}
      </div>
    </>
  );
}
