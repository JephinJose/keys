import { useEffect, useState } from 'preact/hooks';
import type { KeysApp } from '../app';
import type { ScreenAwake } from '../stage/wakeLock';
import { Editor } from './Editor';
import { ErrorBoundary } from './ErrorBoundary';
import { useChanges } from './hooks';
import { Help } from './Help';
import { Home } from './Home';
import { STATUS } from './labels';
import { Lab } from './lab/Lab';
import { LibraryScreen, type Deleted } from './LibraryScreen';
import { SetlistEditor } from './SetlistEditor';
import { SetlistsScreen } from './SetlistsScreen';
import { Settings } from './Settings';
import { EmergencyStage, StageView } from './stage/StageView';

type Screen =
  | { name: 'piano' | 'presets' | 'setlists' | 'settings' | 'lab' | 'help' }
  | { name: 'setlist'; id: string }
  | { name: 'editor'; id: string; isNew: boolean };

const TABS = [['presets', 'Presets'], ['setlists', 'Setlists'], ['piano', 'Piano'], ['settings', 'Settings']] as const;
const TAB_OF = {
  piano: 'piano', presets: 'presets', editor: 'presets', setlists: 'setlists', setlist: 'setlists', settings: 'settings', lab: 'settings', help: 'settings',
} as const;

export function App({ app, awake }: { app: KeysApp; awake: ScreenAwake }) {
  const [screen, setScreen] = useState<Screen>({ name: 'piano' });
  const [deleted, setDeleted] = useState<Deleted | null>(null);
  const { stage } = app;
  const { session, guard } = app.rig;
  useChanges(app.onRigChange, session.onChange, guard.onChange, stage.onChange);

  // Once connected, the connect screen has done its job.
  useEffect(() => session.onChange((s) => {
    if (s.status === 'ready') setScreen((now) => (now.name === 'piano' ? { name: 'presets' } : now));
  }), [session]);

  // Pedals are handled before any button can react to the key.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => stage.handleKey(e);
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, [stage]);

  const go = (next: Screen) => {
    setScreen(next);
    if (next.name !== 'presets' && next.name !== 'setlists') setDeleted(null);
    scrollTo(0, 0);
  };

  if (stage.active) {
    return (
      <ErrorBoundary key="stage" onError={(e) => app.logError(e)} fallback={(retry) => <EmergencyStage app={app} retry={retry} />}>
        <StageView app={app} awake={awake}
          leave={() => { go({ name: 'setlists' }); stage.leave(); }}
          editPreset={(id) => { go({ name: 'editor', id, isNew: false }); stage.leave(); }} />
      </ErrorBoundary>
    );
  }

  const { text, tone } = STATUS[session.snapshot.status];
  return (
    <>
      <header>
        <nav aria-label="Main">
          {TABS.map(([name, label]) => (
            <button type="button" key={name} aria-current={TAB_OF[screen.name] === name ? 'page' : undefined}
              onClick={() => go({ name })}>{label}</button>
          ))}
        </nav>
        <div class={`pill ${tone}`} role="status">{text}{app.rig.kind === 'demo' && ' (demo)'}</div>
      </header>
      {guard.active && (
        <div class="banner">
          <span>Keys are playing through the app.</span>
          <button type="button" onClick={() => app.rig.recaller.letGo()}>Back to piano</button>
        </div>
      )}
      <ErrorBoundary key={screen.name} onError={(e) => app.logError(e)} fallback={(retry) => (
        <main>
          <h1>This screen stopped working</h1>
          <p>Your presets are safe. The error is in the Lab report.</p>
          <button type="button" onClick={retry}>Try again</button>
        </main>
      )}>
        {screen.name === 'piano' && <Home app={app} openHelp={() => go({ name: 'help' })} />}
        {screen.name === 'presets' && (
          <LibraryScreen app={app} deleted={deleted} clearDeleted={() => setDeleted(null)}
            goConnect={() => go({ name: 'piano' })} edit={(id, isNew = false) => go({ name: 'editor', id, isNew })} />
        )}
        {screen.name === 'editor' && (
          <Editor app={app} key={screen.id} id={screen.id} isNew={screen.isNew}
            close={() => go({ name: 'presets' })} onDelete={setDeleted} />
        )}
        {screen.name === 'setlists' && (
          <SetlistsScreen app={app} deleted={deleted} clearDeleted={() => setDeleted(null)}
            edit={(id) => go({ name: 'setlist', id })} play={(id, index) => stage.open(id, index)} />
        )}
        {screen.name === 'setlist' && (
          <SetlistEditor app={app} key={screen.id} id={screen.id} close={() => go({ name: 'setlists' })} onDelete={setDeleted} />
        )}
        {screen.name === 'settings' && <Settings app={app} openLab={() => go({ name: 'lab' })} openHelp={() => go({ name: 'help' })} />}
        {screen.name === 'lab' && <Lab app={app} />}
        {screen.name === 'help' && <Help />}
      </ErrorBoundary>
    </>
  );
}
