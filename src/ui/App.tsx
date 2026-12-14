import { useEffect, useState } from 'preact/hooks';
import type { KeysApp } from '../app';
import type { ScreenAwake } from '../stage/wakeLock';
import { ArrangeScreen } from './ArrangeScreen';
import { ConnectScreen } from './ConnectScreen';
import { Editor } from './Editor';
import { ErrorBoundary } from './ErrorBoundary';
import { Help } from './Help';
import { useChanges } from './hooks';
import { Lab } from './lab/Lab';
import { MainScreen, StatusPill, type Notice } from './MainScreen';
import { NavBar, type Place } from './NavBar';
import { NewPreset } from './NewPreset';
import type { Family } from '../presets/family';
import { SetlistEditor } from './SetlistEditor';
import { SetlistsScreen } from './SetlistsScreen';
import { Settings } from './Settings';
import { EmergencyStage, StageView } from './stage/StageView';

type Screen =
  | { name: 'main' | 'connect' | 'arrange' | 'setlists' | 'settings' | 'lab' }
  | { name: 'new'; family?: Family }
  | { name: 'help'; from: 'connect' | 'settings' }
  | { name: 'setlist' | 'editor'; id: string };

const PARENT: { [N in Screen['name']]?: 'settings' | 'setlists' } = { lab: 'settings', setlist: 'setlists' };

export function App({ app, awake }: { app: KeysApp; awake: ScreenAwake }) {
  // The very first time, connecting comes first. After that, the presets are the app.
  const [screen, setScreen] = useState<Screen>({
    name: app.usedBefore || app.settings.values.introSeen ? 'main' : 'connect',
  });
  const [notice, setNotice] = useState<Notice | null>(null);
  const { stage } = app;
  const { session, guard, recaller } = app.rig;
  useChanges(app.onRigChange, session.onChange, guard.onChange, stage.onChange);

  // Once connected, the connect screen has done its job.
  useEffect(() => session.onChange((s) => {
    if (s.status === 'ready') setScreen((now) => (now.name === 'connect' ? { name: 'main' } : now));
  }), [session]);

  // Presets are played on the main screen and in the editor. Elsewhere the piano is just a piano.
  useEffect(() => {
    stage.setPlayable(screen.name === 'main' || screen.name === 'editor', screen.name === 'main');
  }, [stage, screen.name]);

  // Pedals are handled before any button can react to the key.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => stage.handleKey(e);
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, [stage]);

  const go = (next: Screen) => {
    setScreen(next);
    if (next.name !== 'main' && next.name !== 'setlists') setNotice(null);
    scrollTo(0, 0);
  };
  /** A new preset is played at once, so every change can be heard. */
  const edit = (id: string, isNew = false) => {
    if (isNew) stage.play(id);
    // Changes made while playing come along: in the editor, everything is saved.
    else if (stage.tweaked && stage.current?.id === id) stage.keep();
    go({ name: 'editor', id });
  };

  if (stage.active) {
    const leave = () => { go({ name: 'main' }); stage.unlock(); };
    return (
      <ErrorBoundary key="stage" onError={(e) => app.logError(e)} fallback={(retry) => <EmergencyStage app={app} retry={retry} leave={leave} />}>
        <StageView app={app} awake={awake}
          leave={leave}
          editPreset={(id) => { edit(id); stage.unlock(); }} />
      </ErrorBoundary>
    );
  }

  /** The tab that is lit, also on the screens behind it. */
  const places: { [N in Screen['name']]?: Place } = { main: 'main', editor: 'main', arrange: 'main', new: 'new', setlists: 'setlists', setlist: 'setlists' };
  const parent = screen.name === 'help' ? screen.from : PARENT[screen.name] ?? 'main';
  const back = () => {
    if (screen.name === 'connect') app.settings.set({ introSeen: true }); // once is enough
    go({ name: parent } as Screen);
  };
  const editing = screen.name === 'editor' || screen.name === 'setlist';
  return (
    <>
      {screen.name !== 'main' && (
        <header>
          {/* Home is in the bar, so only a screen behind another one needs a way back. */}
          {editing ? <button type="button" class="back" onClick={back}>Done</button>
            : parent !== 'main' && <button type="button" class="back" aria-label="Back" onClick={back}>‹ Back</button>}
          <StatusPill app={app} />
        </header>
      )}
      {screen.name !== 'main' && guard.active && (
        <div class="banner">
          <span>Keys are playing through the app.</span>
          <button type="button" onClick={() => { stage.letGo(); recaller.letGo(); }}>Back to piano</button>
        </div>
      )}
      <ErrorBoundary key={screen.name} onError={(e) => app.logError(e)} fallback={(retry) => (
        <main>
          <h1>This screen stopped working</h1>
          <p>Your presets are safe. The error is in the Lab report.</p>
          <button type="button" onClick={retry}>Try again</button>
          <button type="button" class="plain" onClick={() => stage.lock()}>Stage view</button>
        </main>
      )}>
        {screen.name === 'main' && (
          <MainScreen app={app} edit={edit} addPreset={(family) => go({ name: 'new', family })}
            goNew={() => go({ name: 'new' })} goConnect={() => go({ name: 'connect' })} goSetlists={() => go({ name: 'setlists' })}
            goArrange={() => go({ name: 'arrange' })}
            notice={notice} setNotice={setNotice} />
        )}
        {screen.name === 'connect' && <ConnectScreen app={app} openHelp={() => go({ name: 'help', from: 'connect' })} />}
        {screen.name === 'new' && <NewPreset app={app} key={screen.family} family={screen.family} edit={edit} done={() => go({ name: 'main' })} />}
        {screen.name === 'editor' && (
          <Editor app={app} key={screen.id} id={screen.id} close={() => setScreen({ name: 'main' })} setNotice={setNotice} />
        )}
        {screen.name === 'arrange' && <ArrangeScreen app={app} />}
        {screen.name === 'setlists' && (
          <SetlistsScreen app={app} notice={notice} setNotice={setNotice} edit={(id) => go({ name: 'setlist', id })}
            show={(id) => { stage.show(id); go({ name: 'main' }); }} play={(id) => stage.open(id)} />
        )}
        {screen.name === 'setlist' && (
          <SetlistEditor app={app} key={screen.id} id={screen.id} close={() => setScreen({ name: 'setlists' })} setNotice={setNotice} />
        )}
        {screen.name === 'settings' && (
          <Settings app={app} openLab={() => go({ name: 'lab' })} openHelp={() => go({ name: 'help', from: 'settings' })}
            openConnect={() => go({ name: 'connect' })} />
        )}
        {screen.name === 'lab' && <Lab app={app} />}
        {screen.name === 'help' && <Help />}
      </ErrorBoundary>
      <NavBar place={places[screen.name] ?? (screen.name === 'connect' ? null : 'settings')} stage={() => stage.lock()}
        go={(place) => {
          if (screen.name === 'connect') app.settings.set({ introSeen: true });
          go({ name: place });
        }} />
    </>
  );
}
