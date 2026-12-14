import { useEffect, useState } from 'preact/hooks';
import type { SoundSet } from '../data/sounds';
import { searchSounds, soundKey } from '../presets/expanded';
import type { LibraryStore } from '../store/libraryStore';
import { useChanges } from './hooks';

const FILTERS: [filter: SoundSet | 'favorites', label: string][] = [
  ['Roland', 'Roland'], ['GM2', 'GM2'], ['Drums', 'Drums'], ['favorites', '★'],
];

/** Covers the editor, so the place in the form is still there afterwards. */
export function SoundPicker({ library, selected, live, pick, close }: {
  library: LibraryStore;
  selected: string;
  /** The preset is playing, so a tap can be heard at once. */
  live: boolean;
  pick: (sound: string) => void;
  close: () => void;
}) {
  useChanges(library.onChange);
  const [filter, setFilter] = useState<SoundSet | 'favorites'>('Roland');
  const [query, setQuery] = useState('');
  const favorites = library.library.favoriteSounds;
  // A search looks everywhere, except when looking through favourites.
  const sounds = searchSounds(query, (s) =>
    filter === 'favorites' ? favorites.includes(soundKey(s)) : query.trim() !== '' || s.set === filter);

  useEffect(() => {
    const before = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => { document.body.style.overflow = before; };
  }, []);

  return (
    <div class="picker" role="dialog" aria-label="Choose a sound">
      <div class="picker-top">
        <button type="button" onClick={close}>Done</button>
        <input type="search" placeholder="Search all sounds" aria-label="Search sounds" value={query}
          onInput={(e) => setQuery(e.currentTarget.value)} />
        <div class="row">
          {FILTERS.map(([f, label]) => (
            <button type="button" key={f} aria-pressed={f === filter} aria-label={f === 'favorites' ? 'Favourite sounds' : label}
              onClick={() => setFilter(f)}>{label}</button>
          ))}
        </div>
        <p class="hint">{live ? 'Tap a sound and play the piano.' : 'To hear sounds while you choose, tap Try it on the piano first.'}</p>
      </div>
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
      {sounds.length === 0 && <p>{filter === 'favorites' && !query ? 'Tap ☆ next to a sound to keep it here.' : 'No sounds match.'}</p>}
    </div>
  );
}
