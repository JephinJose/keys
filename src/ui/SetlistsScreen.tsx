import type { KeysApp } from '../app';
import { useChanges } from './hooks';
import type { Notice } from './MainScreen';
import { NoticeBar } from './NoticeBar';

export function SetlistsScreen({ app, edit, show, play, notice, setNotice }: {
  app: KeysApp;
  edit: (id: string) => void;
  show: (id: string) => void;
  play: (id: string) => void;
  notice: Notice | null;
  setNotice: (notice: Notice | null) => void;
}) {
  const { library } = app;
  useChanges(library.onChange);
  return (
    <main>
      <h1>Setlists</h1>
      <p>Optional. A setlist puts some of your presets in the order of a gig.</p>
      <NoticeBar notice={notice} setNotice={setNotice} />
      <ul class="plain-list">
        {library.setlists.map((setlist) => {
          const count = library.entries(setlist).length;
          return (
            <li key={setlist.id} class="box setlist">
              <h2>{setlist.name || 'Untitled'}</h2>
              <p class="hint">{count} song{count === 1 ? '' : 's'}</p>
              <div class="row">
                <button type="button" disabled={count === 0} aria-label={`Show ${setlist.name}`} onClick={() => show(setlist.id)}>Show pads</button>
                <button type="button" disabled={count === 0} aria-label={`Play ${setlist.name} on stage`} onClick={() => play(setlist.id)}>Play on stage</button>
                <button type="button" aria-label={`Edit ${setlist.name}`} onClick={() => edit(setlist.id)}>Edit</button>
              </div>
            </li>
          );
        })}
      </ul>
      <button type="button" class="plain" onClick={() => edit(library.addSetlist('New setlist').id)}>New setlist</button>
    </main>
  );
}
