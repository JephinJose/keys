import { render } from 'preact';
import { KeysApp } from '../app';
import { detectHost } from '../host';
import { ScreenAwake } from '../stage/wakeLock';
import type { TransportKind } from '../transport/types';
import { updates } from '../update';
import { App } from './App';
import './style.css';

const host = detectHost();
const app = new KeysApp(host.webMidi ? 'web-midi' : host.webBluetooth ? 'web-bluetooth' : 'demo');

/** Hidden pages may never run again, so treat this as the last chance. */
function closing(): void {
  app.leave();
  app.library.keepUnsaved();
}
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'hidden') closing();
  else app.returned();
});
window.addEventListener('pagehide', closing);
window.addEventListener('pageshow', () => document.visibilityState === 'visible' && app.returned());

window.addEventListener('error', (e) => app.logError(e.error ?? e.message));
window.addEventListener('unhandledrejection', (e) => app.logError(e.reason));

// iOS shows a button as pressed only if the page listens to touches.
document.addEventListener('touchstart', () => {}, { passive: true });

// Landscape only. Browsers that can lock do; the rest get a turn-the-device card (style.css).
void (screen.orientation as unknown as { lock?: (o: string) => Promise<void> })?.lock?.('landscape')?.catch(() => {});

render(<App app={app} awake={new ScreenAwake()} />, document.getElementById('app')!);
void app.library.load();
// Ask the browser not to clear presets when space runs low. It may say no; backups cover that.
void navigator.storage?.persist?.().catch(() => {});
const supported: TransportKind[] = [];
if (host.webMidi) supported.push('web-midi');
if (host.webBluetooth) supported.push('web-bluetooth');
app.resume(supported);
void updates.start();
