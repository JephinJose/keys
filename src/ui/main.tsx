import { render } from 'preact';
import { KeysApp } from '../app';
import { detectHost } from '../host';
import { updates } from '../update';
import { App } from './App';
import './style.css';

const host = detectHost();
const app = new KeysApp(host.webMidi ? 'web-midi' : host.webBluetooth ? 'web-bluetooth' : 'demo');

document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'hidden') app.leave();
});
window.addEventListener('pagehide', () => app.leave());

render(<App app={app} />, document.getElementById('app')!);
void updates.start();
