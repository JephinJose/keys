import { useEffect, useState } from 'preact/hooks';
import type { KeysApp } from '../app';
import { type CloudEntry, download, syncKey, syncUp } from '../piano/cloud';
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
  const [tab, setTab] = useState<'single' | 'sets' | 'cloud'>(recorder.set ? 'sets' : 'single');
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
            <button type="button" class="sync" aria-label="Cloud sync" title="Cloud sync" aria-pressed={tab === 'cloud'} onClick={() => setTab('cloud')}><CloudSyncIcon /></button>
          </div>
          {tab === 'single' && <Takes key="single" app={app} list={recorder.recordings.filter((r) => !r.folder)} empty="Tap Record and play. Your recordings appear here." />}
          {tab === 'sets' && folder && <Takes key={folder} app={app} folder={folder} back={() => setFolder(null)}
            list={recorder.recordings.filter((r) => r.folder === folder)} empty="No takes yet. Play to start one." />}
          {tab === 'sets' && !folder && <Folders key="sets" app={app} open={setFolder} />}
          {tab === 'cloud' && <Cloud key="cloud" app={app} />}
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
    : connected ? 'Record once, or a whole set: a new take each time you play.' : 'Connect the piano to record. Recordings play on this device until then.';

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
                  ? <button type="button" class="round" aria-label={recorder.paused ? 'Play' : 'Pause'} onClick={() => (recorder.paused ? recorder.resume() : recorder.pause())}>
                      {recorder.paused ? <span class="play-tri" /> : <span class="pause-bars" />}
                    </button>
                  : <button type="button" class="round" aria-label="Play" disabled={recorder.busy} onClick={() => void recorder.play(r)}><span class="play-tri" /></button>}
                {naming === r.id
                  ? <input type="text" aria-label="Recording name" value={r.name ?? ''} placeholder={when(r.at)} autoFocus
                      onBlur={(e) => { recorder.rename(r.id, e.currentTarget.value); setNaming(null); }}
                      onKeyDown={(e) => { if (e.key === 'Enter') e.currentTarget.blur(); if (e.key === 'Escape') setNaming(null); }} />
                  : <span class="row-words">{r.name ?? when(r.at)}<small>{r.name ? `${when(r.at)} · ` : ''}{length(r.ms)}{r.setup?.preset ? ` · ${r.setup.preset}` : ''}{playing && recorder.here ? ' · On this device' : ''}</small></span>}
                {playing
                  ? <button type="button" class="small" onClick={() => recorder.stopPlaying()}>Done</button>
                  : <>
                      <button type="button" class="small" onClick={() => setNaming(r.id)}>Rename</button>
                      <button type="button" class="small" aria-label="Delete recording" onClick={() => recorder.remove(r.id)}>Delete</button>
                    </>}
                {playing && <Scrubber app={app} total={r.ms} />}
              </li>
            );
          })}
        </ul>
      </div>
    </>
  );
}

/** Sync to Blend on open; then free this browser, or bring a take back for 3 days. */
function Cloud({ app }: { app: KeysApp }) {
  const { recorder } = app;
  const [ref, pager] = usePager();
  const [hasKey, setHasKey] = useState(!!syncKey.get());
  const [status, setStatus] = useState('');
  const [error, setError] = useState('');
  const [index, setIndex] = useState<CloudEntry[] | null>(null);
  const [getting, setGetting] = useState<string | null>(null);
  const [sure, setSure] = useState(false);
  const sync = async () => {
    setError(''); setStatus('Syncing…');
    try {
      const { sent, index } = await syncUp(recorder);
      setIndex(index);
      setStatus(sent ? `Saved ${takes(sent)} to the cloud.` : 'Everything is in the cloud.');
    } catch (err) {
      setStatus(''); setError((err as Error).message); setHasKey(!!syncKey.get());
    }
  };
  useEffect(() => { if (hasKey) void sync(); }, [hasKey]);
  const get = async (id: string) => {
    setGetting(id); setError('');
    try { recorder.addDownloaded(await download(id)); } catch (err) { setError((err as Error).message); }
    setGetting(null);
  };
  if (!hasKey) {
    return (
      <form class="record-list" onSubmit={(e) => { e.preventDefault(); const v = new FormData(e.currentTarget).get('key'); if (v) { syncKey.set(String(v)); setHasKey(true); } }}>
        <p class="hint">Enter the Blend sync key to save recordings to the cloud.</p>
        {error && <p role="alert">{error}</p>}
        <input type="password" name="key" aria-label="Sync key" autoComplete="off" required />
        <button type="submit" class="small">Connect</button>
      </form>
    );
  }
  const local = new Map(recorder.recordings.map((r) => [r.id, r]));
  const freeable = recorder.recordings.filter((r) => r.cloud && !r.expires).length;
  return (
    <div class="paged record-list" ref={ref}>{pager}
      <div class="record-crumb">
        <span class="hint" role="status">{status}</span>
        <button type="button" class="small" disabled={status === 'Syncing…'} onClick={() => void sync()}>Sync again</button>
        {freeable > 0 && (
          <button type="button" class="small danger" onClick={() => (sure ? (recorder.removeSynced(), setSure(false)) : setSure(true))}>
            {sure ? `Tap again to remove ${takes(freeable)} from this browser` : 'Remove synced from browser'}
          </button>
        )}
      </div>
      {error && <p role="alert">{error}</p>}
      {index?.length === 0 && <p class="hint">Nothing in the cloud yet.</p>}
      <ul>
        {index?.map((r) => {
          const here = local.get(r.id);
          return (
            <li key={r.id} class="take">
              <span class="row-words">{r.name ?? when(r.at)}<small>{r.folder ? `${r.folder} · ` : ''}{length(r.ms)}{r.preset ? ` · ${r.preset}` : ''}{here?.expires ? ` · here until ${when(here.expires)}` : ''}</small></span>
              {here
                ? <small>{here.expires ? 'Downloaded' : 'On this browser'}</small>
                : <button type="button" class="small" disabled={getting === r.id} onClick={() => void get(r.id)}>{getting === r.id ? 'Getting…' : 'Download'}</button>}
            </li>
          );
        })}
      </ul>
    </div>
  );
}

/** The playhead: drag or use the arrow keys to move along the take. The sound follows when you let go. */
function Scrubber({ app, total }: { app: KeysApp; total: number }) {
  const { recorder } = app;
  const [, frame] = useState(0);
  const [drag, setDrag] = useState<number | null>(null);
  useEffect(() => {
    if (recorder.paused || drag !== null) return;
    let id = requestAnimationFrame(function tick() { frame((n) => n + 1); id = requestAnimationFrame(tick); });
    return () => cancelAnimationFrame(id);
  }, [recorder.paused, drag]);
  const at = drag ?? recorder.position;
  const skip = (by: number) => recorder.seek(recorder.position + by);
  return (
    <div class="scrubber">
      <input type="range" min={0} max={total} step={100} value={at} aria-label="Playhead"
        aria-valuetext={`${length(at)} of ${length(total)}`} style={{ '--p': `${(at / Math.max(1, total)) * 100}%` }}
        onInput={(e) => setDrag(Number(e.currentTarget.value))}
        onChange={(e) => { recorder.seek(Number(e.currentTarget.value)); setDrag(null); }} />
      <div class="scrub-times">
        <span>{length(at)}</span>
        <span class="scrub-skip">
          <button type="button" aria-label="Back 15 seconds" onClick={() => skip(-15_000)}><SkipIcon back /></button>
          <button type="button" aria-label="Forward 15 seconds" onClick={() => skip(15_000)}><SkipIcon /></button>
        </span>
        <span>−{length(Math.max(0, total - at))}</span>
      </div>
    </div>
  );
}

function SkipIcon({ back = false }: { back?: boolean }) {
  return (
    <svg viewBox="0 0 28 28" width="30" height="30" aria-hidden="true" style={back ? undefined : { transform: 'scaleX(-1)' }}>
      <path d="M14 5.5a8.5 8.5 0 1 1-8.1 5.9" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" />
      <path d="M14 1.8v7.4L9.6 5.5z" fill="currentColor" />
      <text x="14" y="18.3" text-anchor="middle" font-size="8.5" font-weight="600" fill="currentColor" style={back ? undefined : { transform: 'scaleX(-1)', transformOrigin: '14px 0' }}>15</text>
    </svg>
  );
}
