import { useEffect, useLayoutEffect, useRef, useState } from 'preact/hooks';
import type { KeysApp } from '../app';
import { MAX_SONGS, stickName } from '../piano/songPlayer';
import { convertSong } from '../piano/wav';
import { useChanges } from './hooks';
import { PlayIcon } from './icons';
import { usePager } from './Paged';
import { exportFile } from './share';

/** How often the piano is asked whether the song still plays. */
const CHECK_MS = 2000;

const length = (ms: number) => {
  const s = Math.max(0, Math.floor(ms / 1000));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
};

/** The songs on the USB stick in the piano: your titles, and a tap plays one. */
export function Songs({ app }: { app: KeysApp }) {
  const { songs } = app;
  useChanges(songs.onChange, app.onRigChange, app.rig.session.onChange);
  const [editing, setEditing] = useState(songs.titles.length === 0);
  const [finding, setFinding] = useState(false);
  const connected = app.rig.session.snapshot.status === 'ready';
  /** Until the piano is known to be on the stick, and on which song, a tap says "this is the one I hear". */
  const asking = connected && !editing && songs.titles.length > 0 && (finding || songs.at === null || !songs.sure);

  useEffect(() => {
    if (!connected) return;
    void songs.check();
    const id = setInterval(() => void songs.check(), CHECK_MS);
    return () => clearInterval(id);
  }, [connected, songs]);

  return (
    <main class="record songs">
      <h1 class="sr-only">Songs</h1>
      <div class="record-split">
        <Deck app={app} connected={connected} asking={asking} known={songs.at !== null} editing={editing}
          find={() => { setEditing(false); setFinding(true); }} cancel={() => { songs.stayedOn(); setFinding(false); }} />
        <section class="record-files" aria-label="Songs on the stick">
          <div class="record-crumb">
            <h2>{asking ? 'Tap the song you hear' : editing ? 'Titles' : 'USB stick'}</h2>
            {editing && songs.titles.length > 0 && <button type="button" class="small plain" onClick={() => songs.removeLast()}>Remove song {songs.titles.length}</button>}
            {editing && <button type="button" class="small" disabled={songs.titles.length >= MAX_SONGS} onClick={() => songs.add()}>Add a song</button>}
            {!asking && songs.titles.length > 0 && <button type="button" class="small" onClick={() => setEditing(!editing)}>{editing ? 'Done' : 'Edit list'}</button>}
          </div>
          {editing ? <EditList app={app} /> : <List app={app} connected={connected} asking={asking} found={() => setFinding(false)} />}
        </section>
      </div>
    </main>
  );
}

function Deck({ app, connected, asking, known, editing, find, cancel }: {
  app: KeysApp; connected: boolean; asking: boolean; known: boolean; editing: boolean; find: () => void; cancel: () => void;
}) {
  const { songs } = app;
  const { at, playing, busy, since } = songs;
  const [, tick] = useState(0);
  useEffect(() => {
    if (since === null) return;
    const id = setInterval(() => tick((n) => n + 1), 500);
    return () => clearInterval(id);
  }, [since]);
  const live = connected && playing;
  const state = !connected ? 'Not connected' : busy ? 'Working' : playing ? 'Playing' : 'Stopped';
  const hint = editing ? `Plug the stick into this device. Choose a file for each song, then save it on the stick, not in a folder. Keep the name Keys gives it, ${stickName(0)} for song 1. Files already on the stick only need a title.`
    : !connected ? 'Connect the piano to play the songs on its USB stick.'
    : asking ? 'On the piano, hold the play button and press C♯7, the C♯ near the right end. Without that it plays its own recording. Then tap the song you hear.'
    : null;
  return (
    <aside class="record-deck" data-live={live}>
      <div class="deck-display">
        <span class="deck-state">{state}</span>
        <strong class="deck-title">{asking ? 'Which song?' : at === null ? 'Songs' : songs.name(at)}</strong>
        <span class="deck-time" aria-label="Time played">{length(live && since !== null ? Date.now() - since : 0)}</span>
      </div>
      <div class="deck-buttons">
        {playing
          ? <button type="button" class="stop" disabled={!connected} onClick={() => void songs.stop()}><span class="deck-square" />Stop</button>
          : !asking && <button type="button" disabled={!connected || busy || at === null} onClick={() => void songs.start()}><span class="play-tri" />Play</button>}
        {asking ? (
          <button type="button" class="plain" disabled={!connected || busy} onClick={() => void songs.hunt()}>I hear nothing</button>
        ) : !editing && (
          <div class="deck-pair">
            <button type="button" class="plain" disabled={!connected || busy || !at} onClick={() => void songs.step(-1)}>Previous</button>
            <button type="button" class="plain" disabled={!connected || busy || at === null || at >= songs.titles.length - 1} onClick={() => void songs.step(1)}>Next</button>
          </div>
        )}
      </div>
      {songs.error && <p role="alert">{songs.error}</p>}
      {hint && <p class="hint">{hint}</p>}
      {known && !editing && (asking
        ? <button type="button" class="small plain" onClick={cancel}>{songs.sure ? 'Cancel' : `Still on ${songs.name(at!)}`}</button>
        : <button type="button" class="small plain" disabled={!connected} onClick={find}>Wrong song?</button>)}
    </aside>
  );
}

function List({ app, connected, asking, found }: { app: KeysApp; connected: boolean; asking: boolean; found: () => void }) {
  const { songs } = app;
  const [ref, pager] = usePager();
  return (
    <div class="paged record-list" ref={ref}>{pager}
      <ol>
        {songs.titles.map((_, i) => {
          const chosen = !asking && songs.at === i;
          const playing = chosen && connected && songs.playing;
          return (
            <li key={i} class="take" data-playing={playing}>
              <button type="button" class="song" aria-current={chosen ? 'true' : undefined} disabled={!connected}
                aria-label={asking ? `I hear ${songs.name(i)}` : `${playing ? 'Stop' : 'Play'} ${songs.name(i)}`}
                onClick={() => { if (asking) { songs.here(i); found(); } else void (playing ? songs.stop() : songs.play(i)); }}>
                <span class="song-number">{i + 1}</span>
                <span class="row-words">{songs.name(i)}</span>
                {!asking && (playing ? <span class="deck-square" /> : <PlayIcon />)}
              </button>
            </li>
          );
        })}
      </ol>
    </div>
  );
}

/** Titles go with the number in the file's name, so songs are added and removed at the end only. */
function EditList({ app }: { app: KeysApp }) {
  const { titles } = app.songs;
  const [ref, pager, show] = usePager();
  // A new song may land on the next page: turn to it.
  const count = useRef(titles.length);
  useLayoutEffect(() => {
    if (titles.length > count.current) show('li:last-child');
    count.current = titles.length;
  }, [titles.length]);
  return (
    <div class="paged record-list" ref={ref}>{pager}
      {titles.length === 0 && <p class="hint">Tap Add a song, then choose any song on this device. Keys makes a file of it that the piano can play.</p>}
      <ol>{titles.map((_, i) => <TitleRow key={i} app={app} index={i} />)}</ol>
    </div>
  );
}

/** A song's file on its way to the stick. */
type Conversion = { state: 'none' | 'working' } | { state: 'ready' | 'saved'; wav: ArrayBuffer };

function TitleRow({ app, index }: { app: KeysApp; index: number }) {
  const { songs } = app;
  // Its own copy: the page redraws while you type, and the stored title has no spaces at its ends.
  const [text, setText] = useState(songs.titles[index]);
  const [file, setFile] = useState<Conversion>({ state: 'none' });
  const [error, setError] = useState('');
  const rename = (title: string) => { setText(title); songs.rename(index, title); };
  const convert = async (chosen: File | undefined) => {
    if (!chosen) return;
    setError('');
    setFile({ state: 'working' });
    try {
      const wav = await convertSong(chosen);
      setFile({ state: 'ready', wav });
      if (!songs.titles[index]) rename(chosen.name.replace(/\.[^.]+$/, ''));
    } catch (e) {
      setFile({ state: 'none' });
      setError((e as Error).message);
    }
  };
  // A tap of its own: the share sheet only opens straight from one, and converting takes a while.
  const save = async (wav: ArrayBuffer) => {
    if (await exportFile(wav, stickName(index), ['audio/wav'])) setFile({ state: 'saved', wav });
  };
  return (
    <li class="take">
      <span class="song-number">{index + 1}</span>
      <input type="text" aria-label={`Title of song ${index + 1}`} value={text} placeholder={stickName(index)} autoComplete="off"
        onInput={(e) => rename(e.currentTarget.value)} onKeyDown={(e) => { if (e.key === 'Enter') e.currentTarget.blur(); }} />
      {'wav' in file
        ? <button type="button" class={`small ${file.state === 'ready' ? 'save' : ''}`} aria-label={`Save ${stickName(index)}`} onClick={() => void save(file.wav)}>{file.state === 'ready' ? 'Save' : 'Save again'}</button>
        : (
          <label class="button small" aria-busy={file.state === 'working'}>
            {file.state === 'working' ? 'Converting…' : 'Choose file'}
            <input type="file" accept="audio/*,.mp3,.m4a,.aac,.wav,.aif,.aiff,.flac" class="sr-only" aria-label={`File for song ${index + 1}`} disabled={file.state === 'working'}
              onChange={(e) => { void convert(e.currentTarget.files?.[0]); e.currentTarget.value = ''; }} />
          </label>
        )}
      {error && <p role="alert">{error}</p>}
    </li>
  );
}
