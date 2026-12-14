import { useEffect, useRef, useState } from 'preact/hooks';
import type { KeysApp } from '../app';
import { zonesOf } from '../presets/expanded';
import { COLORS, isRelevant, isValid, type PresetField, type PresetValues } from '../presets/preset';
import { paramDef, type NumberParam } from '../protocol/params';
import { TONE_CATEGORIES, TONE_NAMES, type Tone } from '../protocol/tones';
import { MAX_FAVORITES } from '../store/library';
import { ExpandedEditor } from './ExpandedEditor';
import { useChanges, useJob } from './hooks';
import { FIELD_NAMES, fieldList, formatValue, summarize } from './labels';
import { RecallResult, type Deleted } from './LibraryScreen';

const LEAVE = 'Leave as is';
const TONES: PresetField[] = ['tone', 'splitLeftTone', 'dualTone2'];
/** Long ranges are typed; everything else is picked from a list. */
const TYPED: PresetField[] = ['masterVolume', 'masterTuning', 'metronomeTempo'];
const GROUPS: [title: string, fields: PresetField[]][] = [
  ['Sound', [
    'keyboardMode', 'tone', 'splitLeftTone', 'splitPoint', 'splitLeftShift', 'splitBalance',
    'dualTone2', 'dualTone2Shift', 'dualBalance', 'twinMode',
  ]],
  ['Feel', ['ambience', 'brilliance', 'transpose', 'keyTouch', 'masterVolume', 'masterTuning']],
  ['Metronome', ['metronomeTempo', 'metronomeBeat']],
];

type SetField = (field: PresetField, value: number | Tone | undefined) => void;

function ToneSelect({ field, value, set }: { field: PresetField; value: Tone | undefined; set: SetField }) {
  return (
    <select id={field} value={value ? `${value.category}/${value.index}` : ''} onChange={(e) => {
      const [category, index] = e.currentTarget.value.split('/').map(Number);
      set(field, e.currentTarget.value ? { category, index } : undefined);
    }}>
      <option value="">{LEAVE}</option>
      {TONE_NAMES.map((names, category) => (
        <optgroup label={TONE_CATEGORIES[category]} key={category}>
          {names.map((name, index) => <option value={`${category}/${index}`} key={name}>{name}</option>)}
        </optgroup>
      ))}
    </select>
  );
}

function NumberSelect({ field, value, set }: { field: PresetField; value: number | undefined; set: SetField }) {
  const { min, max } = paramDef(field) as NumberParam;
  return (
    <select id={field} value={value === undefined ? '' : String(value)} onChange={(e) => {
      const v = e.currentTarget.value;
      set(field, v === '' ? undefined : Number(v));
    }}>
      <option value="">{LEAVE}</option>
      {Array.from({ length: max - min + 1 }, (_, i) => min + i).map((n) => (
        <option value={String(n)} key={n}>{formatValue(field, n)}</option>
      ))}
    </select>
  );
}

function NumberInput({ field, value, set }: { field: PresetField; value: number | undefined; set: SetField }) {
  const { min, max, scale } = paramDef(field) as NumberParam;
  const [text, setText] = useState(value === undefined ? '' : String(value));
  // Follow outside changes such as a new capture, but not our own half-typed text.
  useEffect(() => {
    setText((t) => ((t === '' ? undefined : Number(t)) === value ? t : value === undefined ? '' : String(value)));
  }, [value]);
  const parse = (t: string): number => Math.round(Number(t.replace(',', '.')) * scale) / scale;
  const bad = text !== '' && !isValid(field, parse(text));
  return (
    <>
      <input id={field} type="text" inputMode="decimal" placeholder={LEAVE} value={text} aria-invalid={bad}
        onInput={(e) => {
          const t = e.currentTarget.value.trim();
          setText(t);
          if (t === '') set(field, undefined);
          else if (isValid(field, parse(t))) set(field, parse(t));
        }} />
      {bad && <small class="bad">Use {min} to {max}. Still saved as {value === undefined ? LEAVE.toLowerCase() : value}.</small>}
    </>
  );
}

export function Editor({ app, id, isNew, close, onDelete }: {
  app: KeysApp;
  id: string;
  isNew: boolean;
  close: () => void;
  onDelete: (deleted: Deleted) => void;
}) {
  const { library } = app;
  const { session, recaller } = app.rig;
  useChanges(library.onChange, recaller.onChange, session.onChange, session.state.onChange);
  const { busy, error, run } = useJob();
  const [full, setFull] = useState(false);
  const nameInput = useRef<HTMLInputElement>(null);
  useEffect(() => {
    if (isNew) nameInput.current?.select();
  }, [id]);

  const preset = library.find(id);
  if (!preset) return <main><h1>This preset is gone</h1><button type="button" onClick={close}>Done</button></main>;
  const { values, expanded } = preset;
  const silent = expanded !== null && zonesOf(expanded).every((z) => z.layers.length === 0);
  const ready = session.snapshot.status === 'ready';
  const recall = recaller.last?.presetId === id ? recaller.last : null;

  const set: SetField = (field, value) => {
    // Read the latest version: two quick edits must not undo each other.
    const next: Record<string, unknown> = { ...library.find(id)?.values };
    if (value === undefined) delete next[field];
    else next[field] = value;
    library.update(id, { values: next as PresetValues });
  };
  const control = (field: PresetField) => {
    const props = { field, set };
    const value = values[field];
    if (TONES.includes(field)) return <ToneSelect {...props} value={value as Tone | undefined} />;
    if (TYPED.includes(field)) return <NumberInput {...props} value={value as number | undefined} />;
    return <NumberSelect {...props} value={value as number | undefined} />;
  };

  return (
    <main>
      <h1>Edit preset</h1>
      <label for="name">Name</label>
      <input id="name" ref={nameInput} value={preset.name} maxLength={200} autocomplete="off"
        onInput={(e) => library.update(id, { name: e.currentTarget.value })} />
      <p class="hint">{summarize(preset)}</p>
      <button type="button" onClick={close}>Done</button>
      <button type="button" class="plain" disabled={!ready || busy || silent} onClick={() => void app.recall(preset)}>Try it on the piano</button>
      {recall && <p role="alert"><RecallResult recall={recall} playing={recaller.playingId === id} changed={fieldList(recaller.changedSince())} /></p>}
      {!expanded && <button type="button" class="plain" disabled={!ready || busy} onClick={() => run(async () => {
        const captured = await recaller.capture(values);
        if (!captured) throw new Error('The piano did not answer. Nothing was changed. Try again.');
        library.update(id, { values: captured });
      })}>Capture again from piano</button>}
      {error && <p role="alert">{error}</p>}

      {expanded && <ExpandedEditor app={app} id={id} setup={expanded} />}
      {!expanded && GROUPS.map(([title, fields]) => (
        <section key={title}>
          <h2>{title}</h2>
          {fields.filter((f) => isRelevant(f, values.keyboardMode)).map((field) => (
            <div class="field" key={field}>
              <label for={field}>{FIELD_NAMES[field]}</label>
              <div>{control(field)}</div>
            </div>
          ))}
        </section>
      ))}

      <section>
        <h2>On stage</h2>
        <button type="button" class="plain" aria-pressed={library.isFavorite(id)} onClick={() =>
          setFull(!library.setFavorite(id, !library.isFavorite(id)))}>
          {library.isFavorite(id) ? '★ Favourite' : '☆ Add to favourites'}
        </button>
        {full && <p role="alert">All {MAX_FAVORITES} favourite places are taken. Remove one first.</p>}
      </section>

      <section>
        <h2>Song</h2>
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
        <p class="hint">
          {preset.lastUsedAt ? `Last used ${new Date(preset.lastUsedAt).toLocaleString()}` : 'Not used yet'}
        </p>
      </section>
      <button type="button" class="plain" onClick={() => {
        library.duplicate(id);
        close();
      }}>Duplicate</button>
      <button type="button" class="plain danger" onClick={() => {
        onDelete({ name: preset.name || 'Untitled', undo: library.remove(id) });
        close();
      }}>Delete</button>
    </main>
  );
}
