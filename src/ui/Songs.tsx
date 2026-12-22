import type { ComponentChildren } from 'preact';
import { useEffect, useLayoutEffect, useRef, useState } from 'preact/hooks';
import type { KeysApp } from '../app';
import { isIos } from '../host';
import { MAX_SONGS, stickName, type SongPlayer } from '../piano/songPlayer';
import { convertSong, wavLength } from '../piano/wav';
import { useChanges } from './hooks';
import { ForwardIcon, NextIcon, PlayIcon, PreviousIcon, RewindIcon } from './icons';
import { VolumeSlider } from './PlayControls';
import { useRowPages } from './RowPages';
import { exportFile } from './share';

/** How often the piano is asked whether the song still plays. */
const CHECK_MS = 2000;
/** iOS keeps a copied song from web pages (tried on iOS 27.3 with a WAV and an M4A from Files: its own Paste menu, execCommand and the clipboard API). */
const canPaste = !isIos();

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
          find={() => setFinding(true)} cancel={() => { songs.stayedOn(); setFinding(false); }} />
        <section class="record-files" aria-label="Songs on the stick">
          {editing
            ? <EditList app={app} done={() => setEditing(false)} />
            : <List app={app} connected={connected} asking={asking} found={() => setFinding(false)} edit={() => setEditing(true)} />}
        </section>
      </div>
    </main>
  );
}

function Deck({ app, connected, asking, known, editing, find, cancel }: {
  app: KeysApp; connected: boolean; asking: boolean; known: boolean; editing: boolean; find: () => void; cancel: () => void;
}) {
  const { songs } = app;
  const { at, playing, paused, since, winding } = songs;
  const busy = songs.busy && !songs.onlyWinds; // another tap may cut in on a wind
  const [, tick] = useState(0);
  const [drag, setDrag] = useState<number | null>(null);
  /** Where a drag wants to go while Keys cannot jump yet, and in which song. */
  const [wanted, setWanted] = useState<{ at: number; to: number } | null>(null);
  const offer = connected && !asking && !editing && !songs.measuring && !songs.jump && wanted !== null && wanted.at === at;
  useEffect(() => {
    if (since === null) return;
    const id = setInterval(() => tick((n) => n + 1), 500);
    return () => clearInterval(id);
  }, [since]);
  const state = !connected ? 'Not connected' : songs.measuring ? 'Measuring' : winding ? (winding === 1 ? 'Forward' : 'Rewind') : busy ? 'Working' : playing ? 'Playing' : paused ? 'Paused' : 'Stopped';
  const hint = editing ? `With the stick in this device, ${canPaste ? 'choose or paste' : 'choose'} songs and save each on it, not in a folder, under the name Keys gives, like ${stickName(0)}. For one already there, a title is enough. Choose its file too to see the playhead.`
    : !connected ? 'Connect the piano to play the songs on its USB stick.'
    : asking ? 'On the piano, hold play and press C♯7, near the right end. Without that it plays its own recording. Then tap the song you hear.'
    : songs.measuring ? 'You hear the song skip and stop a few times. Leave the piano alone until it is done.'
    : offer ? 'To move the playhead, Keys first measures how far this piano jumps. It takes about a minute, and you hear the song skip. Only needed once.'
    : null;
  const total = at === null ? null : songs.lengthOf(at);
  /** Null: nobody knows. */
  const place = drag ?? (!connected || asking ? 0 : songs.heading ?? (songs.moved ? null : songs.elapsed()));
  const seek = (to: number) => {
    if (songs.jump) void songs.seek(to);
    else setWanted({ at: at!, to });
  };
  const pause = <button type="button" onClick={() => void songs.pause()}><span class="pause-bars" />Pause</button>;
  return (
    <aside class="record-deck" data-live={connected && playing}>
      <div class="deck-display">
        <span class="deck-state">{state}</span>
        <strong class="deck-title">{asking ? 'Which song?' : at === null ? 'Songs' : songs.name(at)}</strong>
        <span class="deck-time" aria-label="Time played">{place === null || songs.measuring ? '-:--' : length(place)}</span>
        {!asking && !editing && total !== null && (
          <Playhead songs={songs} total={total} at={offer ? wanted.to : place} disabled={!connected || songs.measuring} drag={drag} setDrag={setDrag} seek={seek} />
        )}
      </div>
      {asking || editing ? (
        <div class="deck-buttons">
          {connected && playing && pause}
          {asking && <button type="button" class="plain" disabled={busy} onClick={() => void songs.hunt()}>I hear nothing</button>}
        </div>
      ) : songs.measuring ? (
        <div class="deck-buttons"><button type="button" class="plain" onClick={() => void songs.stop()}>Cancel</button></div>
      ) : offer ? (
        <div class="deck-buttons deck-pair">
          <button type="button" disabled={busy} onClick={() => { setWanted(null); void songs.measure(wanted.to); }}>Measure</button>
          <button type="button" class="plain" onClick={() => setWanted(null)}>Not now</button>
        </div>
      ) : (
        <>
          <div class="deck-buttons deck-pair">
            {connected && playing ? pause
              : <button type="button" disabled={!connected || busy || at === null} onClick={() => void songs.start()}><span class="play-tri" />Play</button>}
            <button type="button" class="plain" disabled={!connected || (!playing && !paused)} onClick={() => void songs.stop()}><span class="deck-square" />Stop</button>
          </div>
          <div class="deck-buttons deck-moves">
            <button type="button" class="plain" aria-label="Previous" disabled={!connected || busy || !at} onClick={() => void songs.step(-1)}><PreviousIcon /></button>
            <WindButton songs={songs} by={-1} disabled={!connected || at === null} />
            <WindButton songs={songs} by={1} disabled={!connected || at === null} />
            <button type="button" class="plain" aria-label="Next" disabled={!connected || busy || at === null || at >= songs.titles.length - 1} onClick={() => void songs.step(1)}><NextIcon /></button>
          </div>
          <VolumeSlider app={app} />
        </>
      )}
      {songs.error && <p role="alert">{songs.error}</p>}
      {hint && <p class="hint">{hint}</p>}
      {editing
        ? songs.titles.length > 0 && <button type="button" class="small plain" onClick={() => songs.removeLast()}>Remove song {songs.titles.length}</button>
          : known && connected && !songs.measuring && !offer && (asking
          ? <button type="button" class="small plain" onClick={cancel}>{songs.sure ? 'Cancel' : `Still on ${songs.name(at!)}`}</button>
          : <button type="button" class="small plain" onClick={find}>Wrong song?</button>)}
    </aside>
  );
}

/** Where the song is. Drag anywhere along it, or use the arrow keys for one jump; the song follows when you let go. */
function Playhead({ songs, total, at, disabled, drag, setDrag, seek }: {
  songs: SongPlayer; total: number; at: number | null; disabled: boolean; drag: number | null; setDrag: (ms: number | null) => void; seek: (ms: number) => void;
}) {
  const now = Math.min(drag ?? at ?? 0, total);
  /** The finger moves it from anywhere on the line. On iPhone a slider only follows when its small knob is hit. */
  const place = (e: PointerEvent) => {
    const { left, width } = (e.currentTarget as HTMLElement).getBoundingClientRect();
    return Math.max(0, Math.min(1, (e.clientX - left) / width)) * total;
  };
  const key = (e: KeyboardEvent) => {
    const by = e.key === 'ArrowRight' || e.key === 'ArrowUp' ? 1 : e.key === 'ArrowLeft' || e.key === 'ArrowDown' ? -1 : 0;
    if (!by || !songs.jump || at === null) return;
    e.preventDefault();
    seek(Math.max(0, now + by * (by === 1 ? songs.jump.on : songs.jump.back)));
  };
  return (
    <div class="scrubber deck-progress" data-unknown={drag === null && at === null}>
      <div class="deck-track" data-disabled={disabled}
        onPointerDown={(e) => { if (disabled || e.button !== 0) return; e.currentTarget.setPointerCapture(e.pointerId); setDrag(place(e)); }}
        onPointerMove={(e) => { if (drag !== null) setDrag(place(e)); }}
        onPointerUp={(e) => { if (drag !== null) { setDrag(null); seek(place(e)); } }}
        onPointerCancel={() => setDrag(null)}>
        <input type="range" min={0} max={total} step={100} value={now} disabled={disabled} aria-label="Playhead"
          aria-valuetext={drag === null && at === null ? 'Not known after a jump' : `${length(now)} of ${length(total)}`} style={{ '--p': `${(now / total) * 100}%` }}
          onKeyDown={key} onChange={(e) => seek(Number(e.currentTarget.value))} />
      </div>
      <span aria-label="Length">{length(total)}</span>
    </div>
  );
}

/** Winds for as long as it is held; a tap is one jump. */
function WindButton({ songs, by, disabled }: { songs: SongPlayer; by: 1 | -1; disabled: boolean }) {
  const release = () => { if (songs.winding === by) songs.release(); };
  useEffect(() => release, []);
  return (
    <button type="button" class="plain" aria-label={by === 1 ? 'Forward' : 'Rewind'} disabled={disabled} data-held={songs.winding === by}
      onPointerDown={(e) => { if (e.button === 0) void songs.wind(by); }}
      onPointerUp={release} onPointerCancel={release} onPointerLeave={release} onContextMenu={(e) => e.preventDefault()}
      onClick={(e) => { if (e.detail === 0) { void songs.wind(by); release(); } }}>
      {by === 1 ? <ForwardIcon /> : <RewindIcon />}
    </button>
  );
}

const Head = ({ title, children }: { title: string; children: ComponentChildren }) => <div class="record-crumb"><h2>{title}</h2>{children}</div>;

function List({ app, connected, asking, found, edit }: { app: KeysApp; connected: boolean; asking: boolean; found: () => void; edit: () => void }) {
  const { songs } = app;
  const { ref, pager, visible } = useRowPages(songs.titles.length, songs.at);
  return (
    <>
      <Head title={asking ? 'Tap the song you hear' : 'USB stick'}>
        {pager}
        {!asking && <button type="button" class="small" onClick={edit}>Edit list</button>}
      </Head>
      <ol class="record-list rows" ref={ref}>
        {songs.titles.map((_, i) => {
          const chosen = !asking && songs.at === i;
          const playing = chosen && connected && songs.playing;
          return (
            <li key={i} class="take" data-playing={playing} hidden={!visible(i)}>
              <button type="button" class="song" aria-current={chosen ? 'true' : undefined} disabled={!connected}
                aria-label={asking ? `I hear ${songs.name(i)}` : `${playing ? 'Pause' : 'Play'} ${songs.name(i)}`}
                onClick={() => { if (asking) { songs.here(i); found(); } else void (playing ? songs.pause() : songs.play(i)); }}>
                <span class="song-number">{i + 1}</span>
                <span class="row-words">{songs.name(i)}</span>
                {!asking && (playing ? <span class="pause-bars" /> : <PlayIcon />)}
              </button>
            </li>
          );
        })}
      </ol>
    </>
  );
}

/** Titles go with the number in the file's name, so songs are added and removed at the end only. */
function EditList({ app, done }: { app: KeysApp; done: () => void }) {
  const { songs } = app;
  const count = songs.titles.length;
  // A new song goes at the end: turn to it.
  const before = useRef(count);
  const [newest, setNewest] = useState<number | null>(null);
  useLayoutEffect(() => {
    if (count > before.current) setNewest(count - 1);
    before.current = count;
  }, [count]);
  const { ref, pager, visible } = useRowPages(count, newest);
  const [error, setError] = useState('');
  /** Files that came in from outside a row, waiting for the row to take them. */
  const [incoming, setIncoming] = useState<Record<number, File>>({});

  /** The first file for one song, any others as new songs. */
  const take = (files: File[], index?: number) => {
    setError('');
    const next: Record<number, File> = {};
    for (const [i, file] of files.entries()) {
      if (i === 0 && index !== undefined) next[index] = file;
      else if (songs.titles.length < MAX_SONGS) {
        songs.add();
        next[songs.titles.length - 1] = file;
      }
    }
    setIncoming((now) => ({ ...now, ...next }));
  };
  /** The song whose Paste was tapped, and whether the browser then gave anything. */
  const pasting = useRef<{ index: number; answered: boolean } | null>(null);
  useEffect(() => {
    const onPaste = (e: ClipboardEvent) => {
      const asked = pasting.current;
      if (asked) asked.answered = true;
      const files = [...(e.clipboardData?.files ?? [])];
      if (files.length === 0) {
        if (asked) setError('No song file was copied. Copy one first, then paste it here.');
        return; // text goes into a title, as always
      }
      e.preventDefault();
      const row = e.target instanceof Element ? e.target.closest<HTMLElement>('[data-song]') : null;
      take(files, asked?.index ?? (row ? Number(row.dataset.song) : undefined));
    };
    document.addEventListener('paste', onPaste);
    return () => document.removeEventListener('paste', onPaste);
  }, []);
  const paste = (index: number) => {
    setError('');
    pasting.current = { index, answered: false };
    // The only way to a copied file: the newer clipboard API gives text and pictures only.
    try { document.execCommand('paste'); } catch { /* same as refused */ }
    if (!pasting.current.answered) setError('This browser did not let Keys paste. With a keyboard, press ⌘V or Ctrl+V. Otherwise use Choose file.');
    pasting.current = null;
  };

  return (
    <>
      <Head title="Titles">
        {pager}
        <button type="button" class="small" disabled={count >= MAX_SONGS} onClick={() => songs.add()}>Add a song</button>
        {count > 0 && <button type="button" class="small" onClick={done}>Done</button>}
      </Head>
      {error && <p role="alert">{error}</p>}
      {count === 0 && <p class="hint">Tap Add a song, then {canPaste ? 'choose or paste' : 'choose'} any songs on this device. Keys makes files of them that the piano can play.</p>}
      <ol class="record-list rows" ref={ref}>
        {songs.titles.map((_, i) => <TitleRow key={i} app={app} index={i} hidden={!visible(i)} incoming={incoming[i]} choose={(files) => take(files, i)} paste={() => paste(i)} fail={setError} />)}
      </ol>
    </>
  );
}

/** A song's file on its way to the stick. */
type Conversion = { state: 'none' | 'working' } | { state: 'ready' | 'saved'; wav: ArrayBuffer };

function TitleRow({ app, index, hidden, incoming, choose, paste, fail }: {
  app: KeysApp; index: number; hidden: boolean; incoming: File | undefined; choose: (files: File[]) => void; paste: () => void; fail: (message: string) => void;
}) {
  const { songs } = app;
  // Its own copy: the page redraws while you type, and the stored title has no spaces at its ends.
  const [text, setText] = useState(songs.titles[index]);
  const [file, setFile] = useState<Conversion>({ state: 'none' });
  const rename = (title: string) => { setText(title); songs.rename(index, title); };
  const convert = async (chosen: File | undefined) => {
    if (!chosen) return;
    fail('');
    setFile({ state: 'working' });
    try {
      const wav = await convertSong(chosen);
      setFile({ state: 'ready', wav });
      songs.setLength(index, wavLength(wav));
      if (!songs.titles[index]) rename(chosen.name.replace(/\.[^.]+$/, ''));
    } catch (e) {
      setFile({ state: 'none' });
      fail(`${chosen.name}: ${(e as Error).message}`);
    }
  };
  useEffect(() => void convert(incoming), [incoming]);
  // A tap of its own: the share sheet only opens straight from one, and converting takes a while.
  const save = async (wav: ArrayBuffer) => {
    if (await exportFile(wav, stickName(index), ['audio/wav'])) setFile({ state: 'saved', wav });
  };
  return (
    <li class="take" data-song={index} hidden={hidden}>
      <span class="song-number">{index + 1}</span>
      <input type="text" aria-label={`Title of song ${index + 1}`} value={text} placeholder={stickName(index)} autoComplete="off"
        onInput={(e) => rename(e.currentTarget.value)} onKeyDown={(e) => { if (e.key === 'Enter') e.currentTarget.blur(); }} />
      {'wav' in file
        ? <button type="button" class={`small ${file.state === 'ready' ? 'save' : ''}`} aria-label={`Save ${stickName(index)}`} onClick={() => void save(file.wav)}>{file.state === 'ready' ? 'Save' : 'Save again'}</button>
        : file.state === 'working' ? <span class="converting" role="status">Converting…</span> : (
          <>
            <label class="button small">
              Choose file
              <input type="file" multiple accept="audio/*,.mp3,.m4a,.aac,.wav,.aif,.aiff,.flac" class="sr-only" aria-label={`File for song ${index + 1}`}
                onChange={(e) => { choose([...(e.currentTarget.files ?? [])]); e.currentTarget.value = ''; }} />
            </label>
            {canPaste && <button type="button" class="small" aria-label={`Paste file for song ${index + 1}`} onClick={paste}>Paste</button>}
          </>
        )}
    </li>
  );
}
