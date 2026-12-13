import { useState } from 'preact/hooks';
import type { KeysApp } from '../app';
import { useChanges } from './hooks';
import { Home } from './Home';
import { STATUS } from './labels';
import { Lab } from './lab/Lab';
import { Settings } from './Settings';

type Screen = 'home' | 'settings' | 'lab';

export function App({ app }: { app: KeysApp }) {
  const [screen, setScreen] = useState<Screen>('home');
  const { session, guard } = app.rig;
  useChanges(app.onRigChange, session.onChange, guard.onChange);
  const { text, tone } = STATUS[session.snapshot.status];
  return (
    <>
      <header>
        {screen === 'home'
          ? <button type="button" class="nav" onClick={() => setScreen('settings')}>Settings</button>
          : <button type="button" class="nav" onClick={() => setScreen(screen === 'lab' ? 'settings' : 'home')}>Back</button>}
        <div class={`pill ${tone}`} role="status">{text}{app.rig.kind === 'demo' && ' (demo)'}</div>
      </header>
      {guard.active && (
        <div class="banner">
          <span>Keys are playing through the app.</span>
          <button type="button" onClick={() => guard.release()}>Back to piano</button>
        </div>
      )}
      {screen === 'home' && <Home app={app} />}
      {screen === 'settings' && <Settings openLab={() => setScreen('lab')} />}
      {screen === 'lab' && <Lab app={app} />}
    </>
  );
}
