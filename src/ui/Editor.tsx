import { GRAND_ID } from '../presets/preset';
import { useEffect, useRef, useState } from 'preact/hooks';
import type { KeysApp } from '../app';
import { soundName } from '../presets/expanded';
import { familyOf } from '../presets/family';
import { type Preset, type PresetValues } from '../presets/preset';
import { toneName } from '../protocol/tones';
import { Confirm } from './Confirm';
import { ExpandedEditor } from './ExpandedEditor';
import { layoutOf, type Layout, type SwitchLayout } from './LayoutPicker';
import { useChanges } from './hooks';
import { handsOf } from './labels';
import type { Notice } from './MainScreen';
import { PanelEditor, type Change } from './PanelEditor';

const TYPING_MS = 600;

export const mainSound = ({ values, expanded }: Pick<Preset, 'values' | 'expanded'>): string | null =>
  expanded ? (expanded.right[0] ? soundName(expanded.right[0].sound) : null) : values.tone ? toneName(values.tone) : null;

export type Save = (patch: Partial<Pick<Preset, 'values' | 'expanded'>>) => void;

/** What the preset plays: the main sound large, the others small after a +. */
function Playing({ preset }: { preset: Pick<Preset, 'values' | 'expanded'> }) {
  const { left, right } = handsOf(preset);
  const [main, ...rest] = [...right, ...(left ?? [])];
  return (
    <div class="playing" role="status" aria-label="Playing">
      <strong>{main ?? 'As is'}</strong>
      {rest.length > 0 && <span class="others">{rest.map((name, i) => <small key={i}>+ {name}</small>)}</span>}
    </div>
  );
}

/**
 * Save: as a new preset, or over one that exists. The preset opened here is put back as it
 * was, unless it is the one saved over: the changes go only where the player said.
 */
function SaveSheet({ app, id, origin, open, close, setNotice, keep }: {
  keep: () => void;
  app: KeysApp;
  id: string;
  origin: Preset;
  open: (id: string) => void;
  close: () => void;
  setNotice: (notice: Notice) => void;
}) {
  const { library, stage } = app;
  const now = library.find(id)!;
  const [name, setName] = useState(now.name);
  // Where it goes: the bank it is in, else the one that is up.
  const [bankId, setBankId] = useState(() =>
    (library.banksOf(id)[0] ?? library.findSetlist(stage.position.setlistId) ?? library.setlists[0])?.id ?? null);
  const bank = library.findSetlist(bankId);
  const others = bank ? library.entries(bank).map((e) => e.preset) : [];
  const room = bank ? library.hasRoom(bank) : library.setlists.length === 0;
  const restore = () => library.update(id, { values: origin.values, expanded: origin.expanded, name: origin.name });
  const asNew = () => {
    const same = library.findSame(now.values, now.expanded, id);
    if (same) {
      setNotice({ text: `Already saved as ${same.name || 'Untitled'}.`, undo: () => {} });
      return close();
    }
    const made = library.add(name.trim() || now.name, now.values, now.expanded);
    if (!library.placeInBank(made.id, bankId)) {
      library.remove(made.id);
      setNotice({ text: 'Every bank is full. Nothing was saved.', undo: () => {} });
      return close();
    }
    restore();
    setNotice({ text: `Saved ${made.name}.`, undo: () => library.remove(made.id) });
    open(made.id);
  };
  const over = (target: Preset) => {
    if (target.id !== id) {
      const before = { values: target.values, expanded: target.expanded };
      library.update(target.id, { values: now.values, expanded: now.expanded });
      restore();
      setNotice({ text: `Saved over ${target.name || 'Untitled'}.`, undo: () => library.update(target.id, before) });
      return open(target.id);
    }
    keep();
    setNotice({ text: `Saved ${target.name || 'Untitled'}.`, undo: () => {} });
    close();
  };
  return (
    <div class="overlay save-sheet" role="dialog" aria-label="Save">
      <div class="overlay-head">
        <input class="name" aria-label="Name" value={name} maxLength={200} onInput={(e) => setName(e.currentTarget.value)}
          onKeyDown={(e) => e.key === 'Enter' && room && asNew()} />
        <button type="button" class="done" disabled={!room} onClick={asNew}>Save as new</button>
        <button type="button" class="small" onClick={close}>Cancel</button>
      </div>
      <div class="chips save-banks" role="group" aria-label="Bank">
        {library.setlists.map((b) => (
          <button key={b.id} type="button" aria-pressed={b.id === bankId} onClick={() => setBankId(b.id)}>{b.name || 'Untitled'}</button>
        ))}
      </div>
      <p class="hint">{room ? 'Saves as new in this bank, or tap one to save over it.' : 'This bank is full: tap one to save over it.'}</p>
      <div class="pads">
        {others.map((p) => (
          <button key={p.id} type="button" class={`pad f-${familyOf(p)} c-${p.color}`} aria-pressed={p.id === id} onClick={() => over(p)}>
            <strong>{p.name || 'Untitled'}</strong>
          </button>
        ))}
      </div>
    </div>
  );
}

/** Every change is saved and heard straight away, as on a keyboard. */
export function Editor({ app, id, fresh = false, draft = false, close, home, open, setNotice }: {
  /** Made for this visit only: gone on leaving unless saved as new. */
  draft?: boolean;
  /** Goes on with another preset, after a save. */
  open: (id: string) => void;
  app: KeysApp;
  id: string;
  /** Just made from a sound: the sounds stay open, so choosing goes on where it started. */
  fresh?: boolean;
  close: () => void;
  home: () => void;
  setNotice: (notice: Notice) => void;
}) {
  const { library, stage } = app;
  const { session } = app.rig;
  useChanges(library.onChange, stage.onChange, session.onChange);
  const [saving, setSaving] = useState(false);
  const memory = useRef(new Map<Layout, Pick<Preset, 'values' | 'expanded'>>());
  const [deleting, setDeleting] = useState(false);
  const [renaming, setRenaming] = useState(false);
  // As it was when opened: Save as new leaves it so.
  const [origin] = useState(() => library.find(id));
  // What is saved. Changes are heard at once, but only Save keeps them: leaving puts this back.
  const kept = useRef(origin);
  const renamed = useRef(false);
  useEffect(() => () => {
    const sounding = stage.current?.id === id;
    if (draft) {
      library.discard(id);
      if (sounding) stage.play(GRAND_ID);
      return;
    }
    const before = kept.current;
    const now = library.find(id);
    if (!before || !now) return;
    if (JSON.stringify([now.values, now.expanded]) === JSON.stringify([before.values, before.expanded]) && (renamed.current || now.name === before.name)) return;
    library.update(id, { values: before.values, expanded: before.expanded, ...(!renamed.current && { name: before.name }) });
    if (sounding) stage.refresh();
  }, [id]);
  const typing = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const refresh = () => {
    clearTimeout(typing.current);
    typing.current = undefined;
    if (stage.current?.id === id) stage.refresh();
  };
  useEffect(() => () => { if (typing.current) refresh(); }, [id]);

  const preset = library.find(id);
  if (!preset) return <main><h1>This preset is gone</h1><button type="button" onClick={close}>Done</button></main>;
  const { expanded } = preset;
  const ready = session.snapshot.status === 'ready';
  const chosen = stage.selected && stage.current?.id === id;

  const write: Save = (patch) => {
    const before = library.find(id);
    if (!before) return;
    // A preset still named after its sound keeps following it.
    const name = mainSound({ ...before, ...patch });
    library.update(id, { ...patch, ...(name && before.name === mainSound(before) && { name }) });
  };
  const save: Save = (patch) => {
    write(patch);
    refresh();
  };
  const change: Change = (patch, soon = false) => {
    // Read the latest version: two quick edits must not undo each other.
    const next: Record<string, unknown> = { ...library.find(id)?.values, ...patch };
    for (const key of Object.keys(next)) if (next[key] === undefined) delete next[key];
    write({ values: next as PresetValues });
    if (!soon) return refresh();
    clearTimeout(typing.current);
    typing.current = setTimeout(refresh, TYPING_MS);
  };
  const live = ready && chosen;

  const head = (
    <>
      <div class="name-row">
        <Playing preset={preset} />
        <button type="button" class="small save" onClick={() => setSaving(true)}>Save</button>
      </div>
      {saving && origin && <SaveSheet app={app} id={id} origin={origin} open={open} close={() => setSaving(false)} setNotice={setNotice}
        keep={() => { kept.current = library.find(id); }} />}
    </>
  );
  const foot = (
    <>
      <div class="row editor-end">
        <button type="button" onClick={() => setRenaming(true)}>Rename</button>
        <button type="button" class="danger" onClick={() => setDeleting(true)}>Delete</button>
      </div>
      {renaming && (
        <div class="overlay confirm" role="dialog" aria-label="Rename">
          <h2>Rename</h2>
          <input class="name" aria-label="Name" value={preset.name} maxLength={200} autocomplete="off"
            ref={(el) => { if (el && !el.dataset.seen) { el.dataset.seen = '1'; el.focus(); el.select(); } }}
            onInput={(e) => { renamed.current = true; library.update(id, { name: e.currentTarget.value }); }} onKeyDown={(e) => e.key === 'Enter' && setRenaming(false)} />
          <div class="row"><button type="button" class="done" onClick={() => setRenaming(false)}>Done</button></div>
        </div>
      )}
      {deleting && (
        <Confirm title={`Delete ${preset.name || 'Untitled'}?`} text="It leaves every bank it is in." action="Delete"
          cancel={() => setDeleting(false)} confirm={() => {
            setNotice({ text: `Deleted ${preset.name || 'Untitled'}.`, undo: library.remove(id) });
            close();
          }} />
      )}
    </>
  );
  const switchLayout: SwitchLayout = (to, make) => {
    const now = library.find(id);
    if (!now) return;
    const from = layoutOf(now);
    if (from === to) return;
    if (from) memory.current.set(from, { values: now.values, expanded: now.expanded });
    const kept = memory.current.get(to);
    if (kept) save(kept);
    else make();
  };
  const parts = { app, preset, save, live, head, foot, home, fresh, switchLayout };
  return (
    <main class={`editor f-${familyOf(preset)}`}>
      {expanded ? <ExpandedEditor {...parts} setup={expanded} /> : <PanelEditor {...parts} change={change} />}
    </main>
  );
}
