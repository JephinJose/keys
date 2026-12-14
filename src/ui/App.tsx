import { useEffect, useState } from 'preact/hooks';
import type { KeysApp } from '../app';
import { Editor } from './Editor';
import { useChanges } from './hooks';
import { Home } from './Home';
import { STATUS } from './labels';
import { Lab } from './lab/Lab';
import { LibraryScreen, type Deleted } from './LibraryScreen';
import { Settings } from './Settings';

type Screen =
  | { name: 'piano' | 'presets' | 'settings' | 'lab' }
  | { name: 'editor'; id: string; isNew: boolean };

const TABS = [['presets', 'Presets'], ['piano', 'Piano'], ['settings', 'Settings']] as const;
const TAB_OF = { piano: 'piano', presets: 'presets', editor: 'presets', settings: 'settings', lab: 'settings' } as const;

export function App({ app }: { app: KeysApp }) {
  const [screen, setScreen] = useState<Screen>({ name: 'piano' });
  const [deleted, setDeleted] = useState<Deleted | null>(null);
  const { session, guard } = app.rig;
  useChanges(app.onRigChange, session.onChange, guard.onChange);
  const { status } = session.snapshot;
  const { text, tone } = STATUS[status];

  // Once connected, the connect screen has done its job.
  useEffect(() => session.onChange((s) => {
    if (s.status === 'ready') setScreen((now) => (now.name === 'piano' ? { name: 'presets' } : now));
  }), [session]);

  const go = (next: Screen) => {
    setScreen(next);
    if (next.name !== 'presets') setDeleted(null);
    scrollTo(0, 0);
  };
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
          <button type="button" onClick={() => guard.release()}>Back to piano</button>
        </div>
      )}
      {screen.name === 'piano' && <Home app={app} />}
      {screen.name === 'presets' && (
        <LibraryScreen app={app} deleted={deleted} clearDeleted={() => setDeleted(null)}
          goConnect={() => go({ name: 'piano' })} edit={(id, isNew = false) => go({ name: 'editor', id, isNew })} />
      )}
      {screen.name === 'editor' && (
        <Editor app={app} key={screen.id} id={screen.id} isNew={screen.isNew}
          close={() => go({ name: 'presets' })} onDelete={setDeleted} />
      )}
      {screen.name === 'settings' && <Settings app={app} openLab={() => go({ name: 'lab' })} />}
      {screen.name === 'lab' && <Lab app={app} />}
    </>
  );
}
