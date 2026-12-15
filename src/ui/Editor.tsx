import { useEffect, useRef, useState } from 'preact/hooks';
import type { KeysApp } from '../app';
import { soundName, zonesOf } from '../presets/expanded';
import { familyOf } from '../presets/family';
import { COLORS, type Preset, type PresetValues } from '../presets/preset';
import { PARAMS } from '../protocol/params';
import { toneName } from '../protocol/tones';
import { MAX_FAVORITES } from '../store/library';
import { ExpandedEditor } from './ExpandedEditor';
import { useChanges, useJob } from './hooks';
import { signed, summarize } from './labels';
import type { Notice } from './MainScreen';
import { PanelEditor, type Change } from './PanelEditor';
import { Dial, VolumeSlider } from './PlayControls';
import { SoundState } from './SoundState';

const TYPING_MS = 600;

const mainSound = ({ values, expanded }: Pick<Preset, 'values' | 'expanded'>): string | null =>
  expanded ? (expanded.right[0] ? soundName(expanded.right[0].sound) : null) : values.tone ? toneName(values.tone) : null;

export type Save = (patch: Partial<Pick<Preset, 'values' | 'expanded'>>) => void;

/** Transpose belongs to the keyboard. A preset only has its own when that box is ticked. */
function Transpose({ app, values, change }: { app: KeysApp; values: PresetValues; change: Change }) {
  const { globals } = app;
  useChanges(globals.onChange);
  const { min, max } = PARAMS.transpose;
  const own = values.transpose !== undefined;
  const value = values.transpose ?? globals.sharedTranspose;
  const set = (next: number) => (own ? change({ transpose: next }) : globals.setShared(next));
  return (
    <div>
      <Dial label="Transpose" value={signed(value)} reset={() => set(0)}
        down={value > min ? () => set(value - 1) : undefined} up={value < max ? () => set(value + 1) : undefined} />
      <label class="check">
        <input type="checkbox" checked={own} onChange={(e) => change({ transpose: e.currentTarget.checked ? value : undefined })} />
        Only for this preset
      </label>
    </div>
  );
}

/** Every change is saved and heard straight away, as on a keyboard. */
export function Editor({ app, id, fresh = false, close, home, makeNew, setNotice }: {
  /** Starts another preset from here. */
  makeNew?: () => void;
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
  const [full, setFull] = useState(false);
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
        <label for="name" class="sr-only">Name</label>
        <input id="name" class="name" value={preset.name} maxLength={200} autocomplete="off"
          onInput={(e) => library.update(id, { name: e.currentTarget.value })} />
        {makeNew && <button type="button" class="small new" aria-label="New preset" onClick={makeNew}>＋ New</button>}
      </div>
      <div class="editor-state">
        <div>
          <p class="summary">{summarize(preset)}</p>
          {status && <SoundState status={status} hidden={stage.throughApp} />}
        </div>
        {status?.kind !== 'applied' && status?.kind !== 'sending' && (
          <button type="button" class="small" disabled={!ready || silent} onClick={() => stage.play(id)}>Hear it</button>
        )}
      </div>
    </>
  );
  const sound = (
    <section aria-label="Transpose and volume" class="strip tall">
      <Transpose app={app} values={values} change={change} />
      <VolumeSlider app={app} />
    </section>
  );
  const foot = (
    <>
      {error && <p role="alert">{error}</p>}
      <details class="more">
        <summary>Colour, key and notes</summary>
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
        <button type="button" class="plain" aria-pressed={library.isFavorite(id)} onClick={() =>
          setFull(!library.setFavorite(id, !library.isFavorite(id)))}>
          {library.isFavorite(id) ? '★ Favourite' : '☆ Add to favourites'}
        </button>
        <p class="hint">Favourites are always at hand in Stage view.</p>
        {full && <p role="alert">All {MAX_FAVORITES} favourite places are taken. Remove one first.</p>}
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
