import { useEffect, useRef, useState } from 'preact/hooks';
import type { KeysApp } from '../app';
import { soundName, zonesOf } from '../presets/expanded';
import { familyOf } from '../presets/family';
import { COLORS, type Preset, type PresetValues } from '../presets/preset';
import { toneName } from '../protocol/tones';
import { ExpandedEditor } from './ExpandedEditor';
import { useChanges, useJob } from './hooks';
import { handsOf } from './labels';
import { useFit } from './Pads';
import type { Notice } from './MainScreen';
import { PanelEditor, type Change } from './PanelEditor';
import { TransposeDial, VolumeSlider } from './PlayControls';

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
  const { library } = app;
  const now = library.find(id)!;
  const [name, setName] = useState(now.name);
  const [ref, fit] = useFit();
  const [page, setPage] = useState(0);
  const others = library.presets;
  const size = fit || others.length || 1;
  const pages = Math.max(1, Math.ceil(others.length / size));
  const at = Math.min(page, pages - 1);
  const restore = () => library.update(id, { values: origin.values, expanded: origin.expanded, name: origin.name });
  const asNew = () => {
    const same = library.findSame(now.values, now.expanded, id);
    if (same) {
      setNotice({ text: `Already saved as ${same.name || 'Untitled'}.`, undo: () => {} });
      return close();
    }
    const made = library.add(name.trim() || now.name, now.values, now.expanded);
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
          onKeyDown={(e) => e.key === 'Enter' && asNew()} />
        <button type="button" class="done" onClick={asNew}>Save as new</button>
        <button type="button" class="small" onClick={close}>Cancel</button>
      </div>
      <div class="overlay-head">
        <p class="hint">Or tap one to save over it.</p>
        {pages > 1 && (
          <div class="bank">
            <button type="button" aria-label="Previous page" disabled={at === 0} onClick={() => setPage(at - 1)}>‹</button>
            <span>{at + 1}/{pages}</span>
            <button type="button" aria-label="Next page" disabled={at === pages - 1} onClick={() => setPage(at + 1)}>›</button>
          </div>
        )}
      </div>
      <div class="pads" ref={ref}>
        {others.slice(at * size, at * size + size).map((p) => (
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
  const sound = (
    <section aria-label="Transpose and volume" class="strip tall">
      <TransposeDial app={app} />
      <VolumeSlider app={app} />
    </section>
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
        <button type="button" onClick={() => {
          const copy = library.duplicate(id);
          if (copy) setNotice({ text: `Made ${copy.name}.`, undo: () => library.remove(copy.id) });
          close();
        }}>Duplicate</button>
        <button type="button" class="danger" onClick={() => {
          setNotice({ text: `Deleted ${preset.name || 'Untitled'}.`, undo: library.remove(id) });
          close();
        }}>Delete</button>
      </div>
    </>
  );
  const parts = { app, preset, save, live, head, sound, foot, home, fresh };
  return (
    <main class={`editor f-${familyOf(preset)}`}>
      {expanded ? <ExpandedEditor {...parts} setup={expanded} /> : <PanelEditor {...parts} change={change} />}
    </main>
  );
}
