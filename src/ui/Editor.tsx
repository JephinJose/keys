import { useEffect, useRef, useState } from 'preact/hooks';
import type { KeysApp } from '../app';
import { soundName, zonesOf } from '../presets/expanded';
import { familyOf } from '../presets/family';
import { COLORS, type Preset, type PresetValues } from '../presets/preset';
import { toneName } from '../protocol/tones';
import { ExpandedEditor } from './ExpandedEditor';
import { useChanges, useJob } from './hooks';
import { handsOf } from './labels';
import type { Notice } from './MainScreen';
import { PanelEditor, type Change } from './PanelEditor';

const TYPING_MS = 600;

const mainSound = ({ values, expanded }: Pick<Preset, 'values' | 'expanded'>): string | null =>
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
function SaveSheet({ app, id, origin, open, close, setNotice }: {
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
export function Editor({ app, id, fresh = false, close, home, open, setNotice }: {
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
  const { session, recaller } = app.rig;
  useChanges(library.onChange, stage.onChange, session.onChange);
  const { busy, error, run } = useJob();
  const [saving, setSaving] = useState(false);
  const [deleting, setDeleting] = useState(false);
  // As it was when opened: Save as new leaves it so.
  const [origin] = useState(() => library.find(id));
  const typing = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const refresh = () => {
    clearTimeout(typing.current);
    typing.current = undefined;
    if (stage.current?.id === id) stage.refresh();
  };
  useEffect(() => () => { if (typing.current) refresh(); }, [id]);

  const preset = library.find(id);
  if (!preset) return <main><h1>This preset is gone</h1><button type="button" onClick={close}>Done</button></main>;
  const { values, expanded } = preset;
  const silent = expanded !== null && zonesOf(expanded).every((z) => z.layers.length === 0);
  const ready = session.snapshot.status === 'ready';
  const chosen = stage.selected && stage.current?.id === id;
  const status = chosen ? stage.soundStatus() : null;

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
        {status?.kind !== 'applied' && status?.kind !== 'sending' && (
          <button type="button" class="small" disabled={!ready || silent} onClick={() => stage.play(id)}>Hear it</button>
        )}
        <button type="button" class="small save" onClick={() => setSaving(true)}>Save</button>
      </div>
      {saving && origin && <SaveSheet app={app} id={id} origin={origin} open={open} close={() => setSaving(false)} setNotice={setNotice} />}
    </>
  );
  const foot = (
    <>
      {error && <p role="alert">{error}</p>}
      <details class="more">
        <summary>Name, colour, key and notes</summary>
        <label for="name">Name</label>
        <input id="name" value={preset.name} maxLength={200} autocomplete="off"
          onInput={(e) => library.update(id, { name: e.currentTarget.value })} />
        <fieldset class="colors">
          <legend>Colour</legend>
          {COLORS.map((c) => (
            <button type="button" key={c} class={`swatch c-${c}`} aria-label={c} aria-pressed={preset.color === c}
              onClick={() => library.update(id, { color: c })} />
          ))}
        </fieldset>
        <label for="songKey">Song key</label>
        <input id="songKey" value={preset.songKey} maxLength={40} autocomplete="off"
          onInput={(e) => library.update(id, { songKey: e.currentTarget.value })} />
        <label for="notes">Notes</label>
        <textarea id="notes" rows={3} maxLength={5000} value={preset.notes}
          onInput={(e) => library.update(id, { notes: e.currentTarget.value })} />
      </details>

      <div class="row editor-end">
        {!expanded && <button type="button" disabled={!ready || busy} onClick={() => run(async () => {
          const captured = await recaller.capture(values);
          if (!captured) throw new Error('The piano did not answer. Nothing was changed. Try again.');
          save({ values: captured });
        })}>Copy from piano</button>}
        <button type="button" class="danger" onClick={() => setDeleting(true)}>Delete</button>
      </div>
      {deleting && (
        <div class="overlay confirm" role="alertdialog" aria-label="Delete preset">
          <h2>Delete {preset.name || 'Untitled'}?</h2>
          <p class="hint">It leaves every bank it is in.</p>
          <div class="row">
            <button type="button" class="danger" onClick={() => {
              setNotice({ text: `Deleted ${preset.name || 'Untitled'}.`, undo: library.remove(id) });
              close();
            }}>Delete</button>
            <button type="button" onClick={() => setDeleting(false)}>Cancel</button>
          </div>
        </div>
      )}
    </>
  );
  const parts = { app, preset, save, live, head, foot, home, fresh };
  return (
    <main class={`editor f-${familyOf(preset)}`}>
      {expanded ? <ExpandedEditor {...parts} setup={expanded} /> : <PanelEditor {...parts} change={change} />}
    </main>
  );
}
