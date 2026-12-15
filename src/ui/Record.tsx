import { useState } from 'preact/hooks';
import type { KeysApp } from '../app';
import type { Recording } from '../piano/recorder';
import { useChanges } from './hooks';
import { Keybed } from './MainScreen';
import { usePager } from './Paged';

const length = (ms: number) => {
  const s = Math.round(ms / 1000);
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
};
const when = (at: number) => new Date(at).toLocaleString(undefined, { dateStyle: 'short', timeStyle: 'short' });
const takes = (n: number) => `${n} take${n === 1 ? '' : 's'}`;

export function Record({ app }: { app: KeysApp }) {
  const { recorder } = app;
  useChanges(recorder.onChange, app.rig.session.onChange);
  const [tab, setTab] = useState<'single' | 'sets'>(recorder.set ? 'sets' : 'single');
  const [folder, setFolder] = useState<string | null>(null);
  const connected = app.rig.session.snapshot.status === 'ready';
  const { set, startedAt } = recorder;

  const status = set
    ? startedAt !== null ? `Recording a take for ${set}.` : `Set ${set}: waiting for the keys. 30 s without playing ends a take.`
    : startedAt !== null ? 'Recording everything played on the piano.'
    : connected ? 'Record once, or a set: a take each time you play.' : 'Connect the piano to record.';

  return (
    <main class="record">
      <h1 class="sr-only">Record</h1>
      <Keybed app={app} chord />
      <div class="record-bar">
        {recorder.busy
          ? <button type="button" class="plain danger" onClick={() => recorder.stop()}>{set ? 'Stop set' : 'Stop recording'}</button>
          : <>
              <button type="button" disabled={!connected} onClick={() => recorder.start()}>Record</button>
              <button type="button" class="plain" disabled={!connected} onClick={() => { recorder.startSet(); setTab('sets'); setFolder(null); }}>Record set</button>
            </>}
        <p class="hint" role="status">{status}</p>
      </div>
      {recorder.error && <p role="alert">{recorder.error}</p>}
      <div class="chips" role="group" aria-label="Show">
        <button type="button" aria-pressed={tab === 'single'} onClick={() => setTab('single')}>Recordings</button>
        <button type="button" aria-pressed={tab === 'sets'} onClick={() => { setTab('sets'); setFolder(null); }}>Sets</button>
      </div>
      {tab === 'single' && <Takes key="single" app={app} list={recorder.recordings.filter((r) => !r.folder)} empty="No recordings yet." />}
      {tab === 'sets' && folder && <Takes key={folder} app={app} folder={folder} back={() => setFolder(null)}
        list={recorder.recordings.filter((r) => r.folder === folder)} empty="No takes yet. Play to start one." />}
      {tab === 'sets' && !folder && <Folders key="sets" app={app} open={setFolder} />}
    </main>
  );
}

function Folders({ app, open }: { app: KeysApp; open: (folder: string) => void }) {
  const { recorder } = app;
  const [ref, pager] = usePager();
  const folders = recorder.set && !recorder.folders.includes(recorder.set) ? [recorder.set, ...recorder.folders] : recorder.folders;
  return (
    <div class="paged settings" ref={ref}>{pager}
      {folders.length === 0 && <p class="hint">No sets yet.</p>}
      <ul class="list">
        {folders.map((f) => (
          <li key={f}>
            <span>{f}{f === recorder.set && ' (recording)'}<small>{takes(recorder.recordings.filter((r) => r.folder === f).length)}</small></span>
            <button type="button" class="small" onClick={() => open(f)}>Open</button>
          </li>
        ))}
      </ul>
    </div>
  );
}

function Takes({ app, list, empty, folder, back }: { app: KeysApp; list: Recording[]; empty: string; folder?: string; back?: () => void }) {
  const { recorder } = app;
  const [ref, pager] = usePager();
  const [naming, setNaming] = useState<string | null>(null);
  const [sure, setSure] = useState(false);
  const connected = app.rig.session.snapshot.status === 'ready';
  return (
    <div class="paged settings" ref={ref}>{pager}
      {folder && (
        <div class="record-folder">
          <button type="button" class="small" onClick={back}>‹ Sets</button>
          <h2>{folder}</h2>
          {folder !== recorder.set && (
            <button type="button" class="small danger" onClick={() => (sure ? recorder.removeFolder(folder) : setSure(true))}>
              {sure ? 'Tap again to delete' : 'Delete set'}
            </button>
          )}
        </div>
      )}
      {list.length === 0 && <p class="hint">{empty}</p>}
      <ul class="list">
        {list.map((r) => (
          <li key={r.id}>
            {naming === r.id
              ? <input type="text" aria-label="Recording name" value={r.name ?? ''} placeholder={when(r.at)} autoFocus
                  onBlur={(e) => { recorder.rename(r.id, e.currentTarget.value); setNaming(null); }}
                  onKeyDown={(e) => { if (e.key === 'Enter') e.currentTarget.blur(); if (e.key === 'Escape') setNaming(null); }} />
              : <span>{r.name ?? when(r.at)}<small>{r.name ? `${when(r.at)}, ` : ''}{length(r.ms)}</small></span>}
            <button type="button" class="small" onClick={() => setNaming(r.id)}>Rename</button>
            {recorder.playing === r.id
              ? <button type="button" class="small" onClick={() => recorder.stopPlaying()}>Stop</button>
              : <button type="button" class="small" disabled={!connected || recorder.busy} onClick={() => recorder.play(r)}>Play</button>}
            <button type="button" class="small" aria-label="Delete recording" onClick={() => recorder.remove(r.id)}>Delete</button>
          </li>
        ))}
      </ul>
    </div>
  );
}
