import { useEffect, useRef } from 'preact/hooks';
import type { KeysApp } from '../app';
import { byFamily } from '../presets/family';
import { useChanges } from './hooks';
import type { Notice } from './MainScreen';
import { OrderList } from './OrderList';

export function SetlistEditor({ app, id, close, setNotice }: {
  app: KeysApp;
  id: string;
  close: () => void;
  setNotice: (notice: Notice) => void;
}) {
  const { library } = app;
  useChanges(library.onChange);
  const nameInput = useRef<HTMLInputElement>(null);
  useEffect(() => {
    if (library.findSetlist(id)?.items.length === 0) nameInput.current?.select();
  }, [id]);

  const setlist = library.findSetlist(id);
  if (!setlist) return <main><h1>This setlist is gone</h1><button type="button" onClick={close}>Done</button></main>;
  const entries = library.entries(setlist);

  return (
    <main>
      <label for="setlist-name">Name</label>
      <input id="setlist-name" class="name" ref={nameInput} value={setlist.name} maxLength={200} autocomplete="off"
        onInput={(e) => library.updateSetlist(id, { name: e.currentTarget.value })} />
      <section>
        <h2>Songs</h2>
        {entries.length === 0 && <p>Nothing here yet. Add presets below.</p>}
        <OrderList numbered items={entries.map(({ item, preset }) => ({ id: item.id, name: preset.name, color: preset.color }))}
          move={(itemId, to) => library.moveInSetlist(id, itemId, to)}
          remove={(itemId) => library.updateSetlist(id, { items: setlist.items.filter((x) => x.id !== itemId) })} />
      </section>
      <section>
        <h2>Add a preset</h2>
        {library.presets.length === 0 && <p>Make some presets first.</p>}
        <div class="tiles">
          {byFamily(library.presets).map((p) => (
            <button type="button" key={p.id} aria-label={`Add ${p.name}`} onClick={() => library.addToSetlist(id, p.id)}>＋ {p.name || 'Untitled'}</button>
          ))}
        </div>
      </section>
      <div class="row editor-end">
        <button type="button" onClick={() => { library.duplicateSetlist(id); close(); }}>Duplicate</button>
        <button type="button" class="danger" onClick={() => {
          setNotice({ text: `Deleted ${setlist.name || 'Untitled'}.`, undo: library.removeSetlist(id) });
          close();
        }}>Delete</button>
      </div>
    </main>
  );
}
