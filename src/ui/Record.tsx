import { useEffect, useState } from 'preact/hooks';
import type { KeysApp } from '../app';
import type { Recording } from '../piano/recorder';
import { useChanges } from './hooks';
import { CloudSyncIcon, RecordIcon } from './icons';
import { Keybed } from './MainScreen';
import { usePager } from './Paged';

const length = (ms: number) => {
  const s = Math.floor(ms / 1000);
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
};
const when = (at: number) => new Date(at).toLocaleString(undefined, { dateStyle: 'short', timeStyle: 'short' });
const takes = (n: number) => `${n} take${n === 1 ? '' : 's'}`;

export function Record({ app }: { app: KeysApp }) {
  const { recorder } = app;
  useChanges(recorder.onChange, app.rig.session.onChange);
  const [tab, setTab] = useState<'single' | 'sets'>(recorder.set ? 'sets' : 'single');
  const [folder, setFolder] = useState<string | null>(null);
  const openSets = (f: string | null = null) => { setTab('sets'); setFolder(f); };
  return (
    <main class="record">
      <h1 class="sr-only">Record</h1>
      <div class="record-split">
        <Deck app={app} startedSet={() => openSets(recorder.set)} />
        <section class="record-files" aria-label="Recordings">
          <div class="chips" role="group" aria-label="Show">
            <button type="button" aria-pressed={tab === 'single'} onClick={() => setTab('single')}>Recordings</button>
            <button type="button" aria-pressed={tab === 'sets'} onClick={() => openSets()}>Sets</button>
            {/* Cloud sync is to come: the button is here so it has its place. */}
            <button type="button" class="sync" aria-label="Cloud sync" title="Cloud sync (coming soon)" onClick={() => {}}><CloudSyncIcon /></button>
          </div>
          {tab === 'single' && <Takes key="single" app={app} list={recorder.recordings.filter((r) => !r.folder)} empty="Tap Record and play. Your recordings appear here." />}
          {tab === 'sets' && folder && <Takes key={folder} app={app} folder={folder} back={() => setFolder(null)}
            list={recorder.recordings.filter((r) => r.folder === folder)} empty="No takes yet. Play to start one." />}
          {tab === 'sets' && !folder && <Folders key="sets" app={app} open={setFolder} />}
        </section>
      </div>
      <Keybed app={app} chord />
    </main>
  );
}

/** The left side: what is happening now, and the buttons that change it. */
function Deck({ app, startedSet }: { app: KeysApp; startedSet: () => void }) {
  const { recorder } = app;
  const { set, startedAt } = recorder;
  const connected = app.rig.session.snapshot.status === 'ready';
  const [, tick] = useState(0);
  useEffect(() => {
    if (startedAt === null) return;
    const id = setInterval(() => tick((n) => n + 1), 500);
    return () => clearInterval(id);
  }, [startedAt]);

  const state = startedAt !== null ? 'Recording' : set ? 'Waiting' : connected ? 'Ready' : 'Not connected';
  const title = set ?? (startedAt !== null ? 'Single recording' : 'Record');
  const hint = set
    ? startedAt !== null ? '30 s without playing ends this take.' : 'Play to start the next take.'
    : startedAt !== null ? 'Everything played on the piano is recorded.'
    : connected ? 'Record once, or a whole set: a new take each time you play.' : 'Connect the piano to record.';

  return (
    <aside class="record-deck" data-live={startedAt !== null}>
      <div class="deck-display">
        <span class="deck-state">{set && <RecordIcon />}{state}</span>
        <strong class="deck-title">{title}</strong>
        <span class="deck-time" aria-label="Time">{startedAt !== null ? length(Date.now() - startedAt) : '0:00'}</span>
      </div>
      <div class="deck-buttons">
        {recorder.busy
          ? <button type="button" class="stop" onClick={() => recorder.stop()}><span class="deck-square" />{set ? 'Stop set' : 'Stop recording'}</button>
          : <>
              <button type="button" disabled={!connected} onClick={() => recorder.start()}><span class="deck-dot" />Record</button>
              <button type="button" class="plain" disabled={!connected} onClick={() => { recorder.startSet(); startedSet(); }}><RecordIcon />Record set</button>
            </>}
      </div>
      <p class="hint">{hint}</p>
      {recorder.error && <p role="alert">{recorder.error}</p>}
    </aside>
  );
}

function Folders({ app, open }: { app: KeysApp; open: (folder: string) => void }) {
  const { recorder } = app;
  const [ref, pager] = usePager();
  const folders = recorder.set && !recorder.folders.includes(recorder.set) ? [recorder.set, ...recorder.folders] : recorder.folders;
  return (
    <div class="paged record-list" ref={ref}>{pager}
      {folders.length === 0 && <p class="hint">No sets yet. Record set makes a folder for the day, with a take each time you play.</p>}
      <ul>
        {folders.map((f) => (
          <li key={f}>
            <button type="button" class="folder" onClick={() => open(f)}>
              <span class="folder-icon" aria-hidden="true" />
              <span class="row-words">{f}<small>{f === recorder.set ? 'Recording now · ' : ''}{takes(recorder.recordings.filter((r) => r.folder === f).length)}</small></span>
              <span aria-hidden="true" class="chev">›</span>
            </button>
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
    <>
      {folder && (
        <div class="record-crumb">
          <button type="button" class="small" onClick={back}>‹ Sets</button>
          <h2>{folder}</h2>
          {folder !== recorder.set && (
            <button type="button" class="small danger" onClick={() => (sure ? recorder.removeFolder(folder) : setSure(true))}>
              {sure ? 'Tap again to delete' : 'Delete set'}
            </button>
          )}
        </div>
      )}
      <div class="paged record-list" ref={ref}>{pager}
        {list.length === 0 && <p class="hint">{empty}</p>}
        <ul>
          {list.map((r) => {
            const playing = recorder.playing === r.id;
            return (
              <li key={r.id} class="take" data-playing={playing}>
                {playing
                  ? <button type="button" class="round" aria-label="Stop" onClick={() => recorder.stopPlaying()}><span class="deck-square" /></button>
                  : <button type="button" class="round" aria-label="Play" disabled={!connected || recorder.busy} onClick={() => recorder.play(r)}><span class="play-tri" /></button>}
                {naming === r.id
                  ? <input type="text" aria-label="Recording name" value={r.name ?? ''} placeholder={when(r.at)} autoFocus
                      onBlur={(e) => { recorder.rename(r.id, e.currentTarget.value); setNaming(null); }}
                      onKeyDown={(e) => { if (e.key === 'Enter') e.currentTarget.blur(); if (e.key === 'Escape') setNaming(null); }} />
                  : <span class="row-words">{r.name ?? when(r.at)}<small>{r.name ? `${when(r.at)} · ` : ''}{length(r.ms)}</small></span>}
                <button type="button" class="small" onClick={() => setNaming(r.id)}>Rename</button>
                <button type="button" class="small" aria-label="Delete recording" onClick={() => recorder.remove(r.id)}>Delete</button>
              </li>
            );
          })}
        </ul>
      </div>
    </>
  );
}
