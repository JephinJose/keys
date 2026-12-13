import { render } from 'preact';
import { PianoSession } from '../piano/session';
import { DemoTransport } from '../transport/demo';
import { App } from './App';
import './style.css';

render(<App session={new PianoSession(new DemoTransport())} />, document.getElementById('app')!);

if (import.meta.env.PROD && 'serviceWorker' in navigator) {
  navigator.serviceWorker.register('./sw.js').catch((error) => console.warn('Offline mode unavailable', error));
}
