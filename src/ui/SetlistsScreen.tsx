import type { KeysApp } from '../app';
import type { Setlist } from '../store/library';
import { useChanges } from './hooks';
import type { Deleted } from './LibraryScreen';

const songs = (n: number) => `${n} song${n === 1 ? '' : 's'}`;

export function SetlistsScreen({ app, edit, play, deleted, clearDeleted }: {
  app: KeysApp;
  edit: (id: string) => void;
  play: (setlistId: string | null, index?: number) => void;
  deleted: Deleted | null;
  clearDeleted: () => void;
}) {
  const { library, stage } = app;
  useChanges(library.onChange, stage.onChange);
  const { currentSetlistId } = library.library;
  const current = library.findSetlist(currentSetlistId);
  const ordered = [...(current ? [current] : []), ...library.setlists.filter((s) => s !== current)];

  const row = (setlist: Setlist) => {
    const count = library.entries(setlist).length;
    const place = stage.position.setlistId === setlist.id ? stage.index : 0;
    return (
      <li key={setlist.id} class="box setlist">
        <h2>{setlist.name || 'Untitled'}</h2>
        <p class="hint">{songs(count)}{setlist === current && ', current gig'}</p>
        {place > 0 && place < count && (
          <button type="button" onClick={() => play(setlist.id, place)}>Continue at {place + 1} of {count}</button>
        )}
        <button type="button" class={place > 0 ? 'plain' : ''} disabled={count === 0} onClick={() => play(setlist.id)}>
          Start from the top
        </button>
        <div class="row">
          <button type="button" aria-label={`Edit ${setlist.name}`} onClick={() => edit(setlist.id)}>Edit</button>
          {setlist !== current && (
            <button type="button" onClick={() => library.setCurrentSetlist(setlist.id)}>Make current gig</button>
          )}
        </div>
      </li>
    );
  };

  return (
    <main>
      <h1>Setlists</h1>
      {deleted && (
        <div class="box undo">
          <span>Deleted {deleted.name}.</span>
          <button type="button" class="small" onClick={() => { deleted.undo(); clearDeleted(); }}>Undo</button>
        </div>
      )}
      {library.setlists.length === 0 && <p>A setlist puts your presets in gig order, so Next always brings the right sound.</p>}
      <ul class="plain-list">{ordered.map(row)}</ul>
      <button type="button" class={library.setlists.length ? 'plain' : ''} onClick={() => edit(library.addSetlist('New setlist').id)}>New setlist</button>
      {library.presets.length > 0 && (
        <button type="button" class="plain" onClick={() => play(null)}>Play all presets on stage</button>
      )}
    </main>
  );
}
