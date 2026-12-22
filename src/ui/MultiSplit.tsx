import { useEffect, useRef, useState } from 'preact/hooks';
import type { KeysApp } from '../app';
import { hiddenReady } from '../link';
import { multiSplitPlayer } from '../multisplit/player';
import { MULTI_SPLITS, createSetup, loadSetups, saveSetups, type MultiLibrary, type MultiSetup, type Sections, type Shelf } from '../multisplit/setup';
import { STARTERS, TOUCH_TONES, createTouch } from '../multisplit/touch';
import { multiSetup } from '../presets/expanded';
import { createPreset } from '../presets/preset';
import { localStore } from '../util/storage';
import { Confirm } from './Confirm';
import { SaveSheet } from './Editor';
import { useChanges } from './hooks';
import type { Notice } from './MainScreen';
import { NoticeBar } from './NoticeBar';
import { SectionsEditor } from './SectionsEditor';

/** Experimental: several split points on one keyboard, each section with its own layers and octave. */
export const MultiSplit = ({ app }: { app: KeysApp }) => <Setups app={app} title="Multi-split" shelf={MULTI_SPLITS} />;

/** Experimental: the sound follows how hard you play. It can have sections as well. */
export const TouchTone = ({ app }: { app: KeysApp }) => <Setups app={app} title="Touch tone" shelf={TOUCH_TONES} starters />;

/** The setups of an experiment, each played and changed on the spot. */
function Setups({ app, title, shelf, starters = false }: {
  app: KeysApp;
  title: string;
  shelf: Shelf;
  /** New asks what to start from. */
  starters?: boolean;
}) {
  const { rig } = app;
  const player = multiSplitPlayer(app);
  useChanges(player.onChange, rig.session.onChange, app.settings.onChange, app.library.onChange);
  const [library, setLibrary] = useState<MultiLibrary>(() => loadSetups(localStore, shelf));
  // Read when a button is tapped, so two quick edits never undo each other.
  const latest = useRef(library);
  const ready = hiddenReady(app);
  const setup = library.setups.find((s) => s.id === library.chosen)!;

  const store = (next: MultiLibrary) => {
    latest.current = next;
    setLibrary(next);
    saveSetups(localStore, next, shelf);
  };
  const now = (): MultiSetup => latest.current.setups.find((s) => s.id === latest.current.chosen)!;
  const play = () => void player.play(now());
  /** Every change is saved and heard straight away. One made while the piano has its own sound stays silent. */
  const change = (edit: <S extends Sections>(setup: S) => S) => {
    const { setups, chosen } = latest.current;
    const active = player.active;
    store({ chosen, setups: setups.map((s) => (s.id === chosen ? edit(s) : s)) });
    if (active) play();
  };

  // Opening the page plays, as opening a preset does. Leaving it gives the keys back.
  // Once for each piano: after Stop or Panic, a link that comes back must not take the keys again.
  const opened = useRef<typeof player | null>(null);
  useEffect(() => {
    if (!ready || opened.current === player) return;
    opened.current = player;
    play();
  }, [player, ready]);
  useEffect(() => {
    const visible = () => { if (document.visibilityState === 'visible') player.resume(); };
    document.addEventListener('visibilitychange', visible);
    window.addEventListener('pageshow', visible);
    return () => {
      document.removeEventListener('visibilitychange', visible);
      window.removeEventListener('pageshow', visible);
      player.stop();
    };
  }, [player]);

  const [asking, setAsking] = useState<'new' | 'rename' | 'delete' | 'preset' | null>(null);
  const [notice, setNotice] = useState<Notice | null>(null);

  const open = (id: string) => {
    const { active } = player;
    store({ ...latest.current, chosen: id });
    setNotice(null);
    if (active || ready) play();
  };
  /** The name, with a number once it is taken. */
  const free = (name: string, n = 2): string => {
    const names = new Set(library.setups.map((s) => s.name));
    if (!names.has(name)) return name;
    while (names.has(`${name} ${n}`)) n++;
    return `${name} ${n}`;
  };
  const add = (made: MultiSetup) => {
    store({ ...latest.current, setups: [...latest.current.setups, made] });
    open(made.id);
  };
  const rename = (name: string) =>
    store({ ...latest.current, setups: latest.current.setups.map((s) => (s.id === setup.id ? { ...s, name } : s)) });
  const remove = () => {
    const rest = latest.current.setups.filter((s) => s.id !== setup.id);
    const setups = rest.length > 0 ? rest : [shelf.first()];
    store({ ...latest.current, setups });
    open(setups[0].id);
    setAsking(null);
  };

  return (
    <main class="multisplit">
      <h1 class="sr-only">{title}</h1>
      <div class="ms-bar">
        <div class="chips" role="group" aria-label="Setups">
          {library.setups.map((s) => <button type="button" key={s.id} aria-pressed={s.id === setup.id} onClick={() => open(s.id)}>{s.name || 'Untitled'}</button>)}
          <button type="button" onClick={() => (starters ? setAsking('new') : add(createSetup(free(`${title} ${library.setups.length + 1}`, 1))))}>New</button>
        </div>
        <button type="button" onClick={() => setAsking('rename')}>Rename</button>
        <button type="button" onClick={() => setAsking('delete')}>Delete</button>
        <button type="button" onClick={() => { setNotice(null); setAsking('preset'); }}>Save as preset</button>
        <button type="button" class="ms-play" disabled={!ready} onClick={() => (player.playing ? player.stop() : play())}>{player.playing ? 'Stop' : 'Play'}</button>
      </div>

      <SectionsEditor key={setup.id} app={app} setup={setup} now={now} change={change}>
        <NoticeBar notice={notice} setNotice={setNotice} />
      </SectionsEditor>

      {asking === 'new' && (
        <div class="overlay" role="dialog" aria-label="New">
          <div class="overlay-head">
            <h2>Start from</h2>
            <button type="button" class="small" onClick={() => setAsking(null)}>Cancel</button>
          </div>
          <div class="pads tt-starters">
            {STARTERS.map(({ name, about, make }) => (
              <button type="button" key={name} class="pad" onClick={() => { add(createTouch(free(name), make)); setAsking(null); }}><strong>{name}</strong><small>{about}</small></button>
            ))}
          </div>
        </div>
      )}
      {asking === 'rename' && (
        <div class="overlay confirm" role="dialog" aria-label="Rename">
          <h2>Rename</h2>
          <input class="name" aria-label="Name" value={setup.name} maxLength={40} autocomplete="off"
            onInput={(e) => rename(e.currentTarget.value)} onKeyDown={(e) => e.key === 'Enter' && setAsking(null)} />
          <div class="row"><button type="button" class="done" onClick={() => setAsking(null)}>Done</button></div>
        </div>
      )}
      {asking === 'delete' && <Confirm title={`Delete ${setup.name || 'Untitled'}?`} text="This cannot be undone." action="Delete" confirm={remove} cancel={() => setAsking(null)} />}
      {/* The preset gets its own copy: what is changed here later stays here. */}
      {asking === 'preset' && (
        <SaveSheet app={app} id={setup.id} now={createPreset(setup.name || title, {}, Date.now(), multiSetup(setup))}
          open={() => setAsking(null)} close={() => setAsking(null)} setNotice={setNotice} />
      )}
    </main>
  );
}
