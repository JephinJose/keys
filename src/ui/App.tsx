import { useEffect, useState } from 'preact/hooks';
import type { KeysApp } from '../app';
import type { ScreenAwake } from '../stage/wakeLock';
import { ConnectScreen } from './ConnectScreen';
import { Editor } from './Editor';
import { ErrorBoundary } from './ErrorBoundary';
import { Help } from './Help';
import { useChanges } from './hooks';
import { Lab } from './lab/Lab';
import { MainScreen, type Notice } from './MainScreen';
import { TopBar } from './TopBar';
import { NavBar, type Place } from './NavBar';
import { starters } from './NewPreset';
import { PresetsScreen } from './PresetsScreen';
import type { Family } from '../presets/family';
import { GRAND_ID } from '../presets/preset';
import { Settings } from './Settings';
import { Record } from './Record';
import { Sleep } from './Sleep';
import { Songs } from './Songs';
import { MultiSplit, TouchTone } from './MultiSplit';
import { Utilities } from './Utilities';
import { LazyPractice } from './practice/LazyPractice';

type Screen =
  | { name: 'main' | 'connect' | 'presets' | 'record' | 'songs' | 'multisplit' | 'touchtone' | 'utilities' | 'settings' | 'lab' | 'practice' }
  | { name: 'help'; from: 'connect' | 'settings' }
  | { name: 'editor'; id: string; from: 'main' | 'presets' | 'new'; fresh?: boolean };

export function App({ app, awake }: { app: KeysApp; awake: ScreenAwake }) {
  // The very first time, connecting comes first. After that, the presets are the app.
  const [screen, setScreen] = useState<Screen>({
    name: app.usedBefore || app.settings.values.introSeen ? 'main' : 'connect',
  });
  const [notice, setNotice] = useState<Notice | null>(null);
  const { stage } = app;
  const { session, guard } = app.rig;
  useChanges(app.onRigChange, session.onChange, guard.onChange, stage.onChange);

  // Once connected, the connect screen has done its job, and with nothing chosen the Grand Piano plays.
  // Stage view is gone; a lock saved by an older version must not hide the app.
  useEffect(() => { if (stage.active) stage.unlock(); }, [stage]);
  useEffect(() => {
    // The Grand Piano on the first connection only: after that, what was chosen stays.
    let first = true;
    const ready = () => { if (first && session.snapshot.status === 'ready') { first = false; if (!stage.selected) stage.play(GRAND_ID); } };
    ready();
    return session.onChange((s) => {
      if (s.status === 'ready') setScreen((now) => (now.name === 'connect' ? { name: 'main' } : now));
      ready();
    });
  }, [session, stage]);

  // Presets are played on these screens. Elsewhere the piano is just a piano.
  useEffect(() => {
    const list = screen.name === 'main' || screen.name === 'presets';
    stage.setPlayable(list || screen.name === 'editor', list);
  }, [stage, screen.name]);

  // Pedals are handled before any button can react to the key.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => stage.handleKey(e);
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, [stage]);

  const go = (next: Screen) => {
    setScreen(next);
    if (next.name !== 'main' && next.name !== 'presets') setNotice(null);
    scrollTo(0, 0);
  };
  /** A new preset is played at once, so every change can be heard. */
  const edit = (id: string, isNew = false, from: 'main' | 'presets' | 'new' = screen.name === 'presets' ? 'presets' : 'main') => {
    // What plays carries on, with what was changed in it; anything else starts sounding.
    if (!stage.selected || stage.current?.id !== id) stage.play(id);
    go({ name: 'editor', id, from, fresh: isNew });
  };
  /** A new preset, already sounding, with the sounds open beside it. */
  const fresh = (family: Family = 'piano') => {
    const { name, values } = starters[family === 'organ' ? 4 : 0];
    const made = app.library.addToBank(name, values, null, stage.position.setlistId);
    if (made) edit(made.id, true, 'new');
  };
  /** Tone: the last preset played, sounding and ready to change. Only with no presets at all is a new one made. */
  const tone = () => edit(stage.selected && stage.current ? stage.current.id : GRAND_ID, true, 'new');

  /** The tab that is lit, also on the screens behind it. */
  const places: { [N in Screen['name']]?: Place } = { main: 'main', presets: 'presets', record: 'record' };
  const parent = screen.name === 'help' ? screen.from : screen.name === 'editor' ? (screen.from === 'new' ? 'main' : screen.from) : screen.name === 'lab' || screen.name === 'practice' ? 'settings' : screen.name === 'songs' || screen.name === 'multisplit' || screen.name === 'touchtone' || screen.name === 'settings' ? 'utilities' : 'main';
  const back = () => {
    if (screen.name === 'connect') app.settings.set({ introSeen: true }); // once is enough
    go({ name: parent } as Screen);
  };
  const editing = screen.name === 'editor';
  return (
    <>
      <TopBar app={app} goConnect={() => go({ name: 'connect' })}
        back={!editing && parent !== 'main' && screen.name !== 'main' ? back : undefined} />
      <ErrorBoundary key={screen.name} onError={(e) => app.logError(e)} fallback={(retry) => (
        <main>
          <h1>This screen stopped working</h1>
          <p>Your presets are safe. The error is in the Lab report.</p>
          <button type="button" onClick={retry}>Try again</button>
        </main>
      )}>
        {screen.name === 'main' && (
          <MainScreen app={app} edit={edit}
            goNew={() => fresh()}
            notice={notice} setNotice={setNotice} />
        )}
        {screen.name === 'connect' && <ConnectScreen app={app} openHelp={() => go({ name: 'help', from: 'connect' })} />}
        {screen.name === 'editor' && (
          <Editor app={app} key={screen.id} id={screen.id} fresh={screen.fresh} open={(next) => { stage.play(next); setScreen({ name: 'editor', id: next, from: screen.from }); }} close={() => setScreen({ name: screen.from === 'new' ? 'main' : screen.from })} home={() => go({ name: 'main' })} setNotice={setNotice} />
        )}
        {screen.name === 'presets' && (
          <PresetsScreen app={app} edit={edit} notice={notice} setNotice={setNotice} />
        )}
        {screen.name === 'settings' && (
          <Settings app={app} openLab={() => go({ name: 'lab' })} openPractice={() => go({ name: 'practice' })} openHelp={() => go({ name: 'help', from: 'settings' })}
            openConnect={() => go({ name: 'connect' })} />
        )}
        {screen.name === 'record' && <Record app={app} />}
        {screen.name === 'utilities' && <Utilities openSongs={() => go({ name: 'songs' })} openSettings={() => go({ name: 'settings' })} openMultiSplit={() => go({ name: 'multisplit' })} openTouchTone={() => go({ name: 'touchtone' })} />}
        {screen.name === 'songs' && <Songs app={app} />}
        {screen.name === 'multisplit' && <MultiSplit app={app} />}
        {screen.name === 'touchtone' && <TouchTone app={app} />}
        {screen.name === 'lab' && <Lab app={app} />}
        {screen.name === 'practice' && <LazyPractice app={app} />}
        {screen.name === 'help' && <Help />}
      </ErrorBoundary>
      <NavBar place={(screen.name === 'editor' ? screen.from : places[screen.name]) ?? (screen.name === 'connect' ? null : 'utilities')}
        go={(place) => {
          if (screen.name === 'connect') app.settings.set({ introSeen: true });
          if (place === 'new') tone();
          else go({ name: place });
        }} />
      {/* Practice is read and thought over, not played through a set: it never goes black. */}
      <Sleep app={app} awake={awake} paused={screen.name === 'practice'} />
    </>
  );
}
