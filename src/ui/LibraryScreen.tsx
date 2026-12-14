import { useState } from 'preact/hooks';
import type { KeysApp } from '../app';
import type { Preset } from '../presets/preset';
import type { Recall } from '../presets/recaller';
import { toneName } from '../protocol/tones';
import { exportBackup } from './Backup';
import { useChanges, useJob } from './hooks';
import { fieldList, summarize } from './labels';

export interface Deleted {
  name: string;
  undo: () => void;
}

export function RecallResult({ recall, changed }: { recall: Recall; changed: string }) {
  const seconds = `${(recall.ms / 1000).toFixed(1)} s`;
  switch (recall.status) {
    case 'sending': return <span class="result">Sending</span>;
    case 'verified':
      return changed
        ? <span class="result">Changed on the piano: {changed}</span>
        : <span class="result good">✓ Applied in {seconds}</span>;
    case 'partial': return <span class="result warn">Partly applied. Not changed: {fieldList(recall.failed)}</span>;
    case 'failed': return <span class="result bad">✕ Not applied</span>;
  }
}

export function LibraryScreen({ app, edit, deleted, clearDeleted, goConnect }: {
  app: KeysApp;
  edit: (id: string, isNew?: boolean) => void;
  deleted: Deleted | null;
  clearDeleted: () => void;
  goConnect: () => void;
}) {
  const { library } = app;
  const { session, recaller } = app.rig;
  useChanges(library.onChange, recaller.onChange, session.onChange, session.state.onChange);
  const { busy, error, run } = useJob();
  const [later, setLater] = useState(false);
  const ready = session.snapshot.status === 'ready';

  const capture = () => run(async () => {
    const values = await recaller.capture();
    if (!values) throw new Error('The piano did not answer. Nothing was captured. Try again.');
    edit(library.add(values.tone ? toneName(values.tone) : 'New preset', values).id, true);
  });

  const row = (p: Preset) => {
    const recall = recaller.last?.presetId === p.id ? recaller.last : null;
    return (
      <li key={p.id}>
        <button type="button" class={`preset c-${p.color}`} disabled={!ready} onClick={() => void app.recall(p)}>
          <strong>{p.name || 'Untitled'}{p.songKey && <em>{p.songKey}</em>}</strong>
          <small>{summarize(p.values)}</small>
          {recall && <RecallResult recall={recall} changed={fieldList(recaller.changedSince())} />}
        </button>
        <button type="button" class="small" aria-label={`Edit ${p.name}`} onClick={() => edit(p.id)}>Edit</button>
      </li>
    );
  };

  return (
    <main>
      <h1>Presets</h1>
      {library.problem && <p role="alert">{library.problem}</p>}
      {library.needsBackup && !later && (
        <div class="box">
          <p>You have changes from over a week ago that aren't backed up.</p>
          <div class="row">
            <button type="button" onClick={() => run(() => exportBackup(library))}>Export backup</button>
            <button type="button" onClick={() => setLater(true)}>Later</button>
          </div>
        </div>
      )}
      {deleted && (
        <div class="box undo">
          <span>Deleted {deleted.name}.</span>
          <button type="button" class="small" onClick={() => { deleted.undo(); clearDeleted(); }}>Undo</button>
        </div>
      )}
      {ready
        ? <button type="button" disabled={busy} onClick={capture}>Capture from piano</button>
        : <button type="button" onClick={goConnect}>Connect the piano</button>}
      {error && <p role="alert">{error}</p>}
      {library.loaded && library.presets.length === 0 && (
        <p>No presets yet. Set up a sound on the piano, then tap Capture from piano and give it a name.</p>
      )}
      {library.presets.length > 0 && !ready && <p class="hint">Connect to use your presets. You can edit them any time.</p>}
      <ul class="presets">{library.presets.map(row)}</ul>
      <button type="button" class="plain" onClick={() => edit(library.add('New preset', {}).id, true)}>New empty preset</button>
    </main>
  );
}
