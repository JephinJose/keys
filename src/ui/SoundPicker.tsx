import { useState } from 'preact/hooks';
import { findSound, searchSounds, soundKey } from '../presets/expanded';
import type { LibraryStore } from '../store/libraryStore';
import { useChanges } from './hooks';
import { Picker } from './Picker';

const FILTERS: [label: string, categories: string[]][] = [
  ['Piano', ['Piano']], ['E-piano', ['E. Piano']], ['Organ', ['Organ']], ['Strings', ['Strings']],
  ['Pads', ['Pad', 'Choir', 'Voice']], ['Bass', ['Bass']],
];
const FAVORITES = '★';
const ALL = 'All';

/** The hidden sounds, sorted by instrument. */
export function SoundPicker({ library, selected, live, pick, close }: {
  library: LibraryStore;
  selected: string;
  live: boolean;
  pick: (sound: string) => void;
  close: () => void;
}) {
  useChanges(library.onChange);
  const [filter, setFilter] = useState<string>(() =>
    FILTERS.find(([, c]) => c.includes(findSound(selected)?.category ?? ''))?.[0] ?? ALL);
  const [query, setQuery] = useState('');
  const favorites = library.library.favoriteSounds;
  const categories = FILTERS.find(([label]) => label === filter)?.[1];
  // A search looks everywhere, except when looking through favourites.
  const sounds = searchSounds(query, (s) => {
    if (filter === FAVORITES) return favorites.includes(soundKey(s));
    return query.trim() !== '' || !categories || categories.includes(s.category);
  });

  return (
    <Picker live={live} close={close} top={(
      <>
        <div class="row">
          {[...FILTERS.map(([label]) => label), ALL, FAVORITES].map((label) => (
            <button type="button" key={label} aria-pressed={label === filter} aria-label={label === FAVORITES ? 'Favourite sounds' : label}
              onClick={() => { setFilter(label); setQuery(''); }}>{label}</button>
          ))}
        </div>
        <input type="search" placeholder="Search all sounds" aria-label="Search sounds" value={query}
          onInput={(e) => setQuery(e.currentTarget.value)} />
      </>
    )}>
      <ul class="sounds">
        {sounds.map((s) => {
          const key = soundKey(s);
          const favorite = favorites.includes(key);
          return (
            <li key={key}>
              <button type="button" aria-pressed={key === selected} onClick={() => pick(key)}>
                <span>{s.name}</span><small>{s.category}</small>
              </button>
              <button type="button" class="star" aria-pressed={favorite} aria-label={`Favourite ${s.name}`}
                onClick={() => library.toggleFavoriteSound(key)}>{favorite ? '★' : '☆'}</button>
            </li>
          );
        })}
      </ul>
      {sounds.length === 0 && <p>{filter === FAVORITES && !query ? 'Tap ☆ next to a sound to keep it here.' : 'No sounds match.'}</p>}
    </Picker>
  );
}
