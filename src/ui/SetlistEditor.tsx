import { useEffect, useRef, useState } from 'preact/hooks';
import type { KeysApp } from '../app';
import { useChanges } from './hooks';
import type { Deleted } from './LibraryScreen';

export function SetlistEditor({ app, id, close, onDelete }: {
  app: KeysApp;
  id: string;
  close: () => void;
  onDelete: (deleted: Deleted) => void;
}) {
  const { library } = app;
  useChanges(library.onChange);
  const list = useRef<HTMLOListElement>(null);
  const nameInput = useRef<HTMLInputElement>(null);
  /** While dragging: which item, and where it would land. */
  const [drag, setDrag] = useState<{ itemId: string; to: number } | null>(null);
  useEffect(() => {
    if (library.findSetlist(id)?.items.length === 0) nameInput.current?.select();
  }, [id]);

  const setlist = library.findSetlist(id);
  if (!setlist) return <main><h1>This setlist is gone</h1><button type="button" onClick={close}>Done</button></main>;
  const entries = library.entries(setlist);
  const shown = [...entries];
  if (drag) {
    const from = shown.findIndex((e) => e.item.id === drag.itemId);
    if (from >= 0) shown.splice(drag.to, 0, ...shown.splice(from, 1));
  }

  /** The row under the finger. Rows are equally high, so the list does not jitter while it reorders. */
  const rowAt = (y: number): number => {
    const box = list.current!.getBoundingClientRect();
    return Math.max(0, Math.min(entries.length - 1, Math.floor(((y - box.top) / box.height) * entries.length)));
  };

  return (
    <main>
      <h1>Edit setlist</h1>
      <label for="setlist-name">Name</label>
      <input id="setlist-name" ref={nameInput} value={setlist.name} maxLength={200} autocomplete="off"
        onInput={(e) => library.updateSetlist(id, { name: e.currentTarget.value })} />
      <button type="button" onClick={close}>Done</button>

      <section>
        <h2>Songs</h2>
        {entries.length === 0 && <p>Nothing here yet. Add presets below.</p>}
        <ol class="order" ref={list}>
          {shown.map(({ item, preset }, i) => (
            <li key={item.id} class={`c-${preset.color}`} data-dragging={drag?.itemId === item.id}>
              <span class="handle" aria-hidden="true"
                onPointerDown={(e) => {
                  e.preventDefault();
                  e.currentTarget.setPointerCapture(e.pointerId);
                  setDrag({ itemId: item.id, to: i });
                }}
                onPointerMove={(e) => {
                  if (drag?.itemId !== item.id) return;
                  const to = rowAt(e.clientY);
                  if (to !== drag.to) setDrag({ ...drag, to });
                }}
                onPointerUp={() => {
                  if (drag?.itemId === item.id) library.moveInSetlist(id, item.id, drag.to);
                  setDrag(null);
                }}
                onPointerCancel={() => setDrag(null)}>≡</span>
              <span class="song">{i + 1}. {preset.name || 'Untitled'}</span>
              <button type="button" class="small" aria-label={`Move ${preset.name} up`} disabled={i === 0}
                onClick={() => library.moveInSetlist(id, item.id, i - 1)}>↑</button>
              <button type="button" class="small" aria-label={`Move ${preset.name} down`} disabled={i === entries.length - 1}
                onClick={() => library.moveInSetlist(id, item.id, i + 1)}>↓</button>
              <button type="button" class="small" aria-label={`Remove ${preset.name}`}
                onClick={() => library.updateSetlist(id, { items: setlist.items.filter((x) => x.id !== item.id) })}>✕</button>
            </li>
          ))}
        </ol>
      </section>

      <section>
        <h2>Add a preset</h2>
        {library.presets.length === 0 && <p>Make some presets first.</p>}
        <ul class="list">
          {library.presets.map((p) => (
            <li key={p.id}>
              <span>{p.name || 'Untitled'}</span>
              <button type="button" class="small" aria-label={`Add ${p.name}`} onClick={() => library.addToSetlist(id, p.id)}>Add</button>
            </li>
          ))}
        </ul>
      </section>

      <button type="button" class="plain" onClick={() => { library.duplicateSetlist(id); close(); }}>Duplicate</button>
      <button type="button" class="plain danger" onClick={() => {
        onDelete({ name: setlist.name || 'Untitled', undo: library.removeSetlist(id) });
        close();
      }}>Delete</button>
    </main>
  );
}
