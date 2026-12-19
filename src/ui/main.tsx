import { render } from 'preact';
import { KeysApp } from '../app';
import { detectHost } from '../host';
import { ScreenAwake } from '../stage/wakeLock';
import type { TransportKind } from '../transport/types';
import { updates } from '../update';
import { App } from './App';
import { ErrorBoundary } from './ErrorBoundary';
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
// iPad Split View and Slide Over: the window is upright while the iPad lies sideways, so turning
// it would not help. The card asks for a wider window instead.
const rotateCard = document.querySelector('.rotate');
const screenSideways = (): boolean => {
  const type = screen.orientation?.type;
  if (type) return type.startsWith('landscape');
  const angle = (window as unknown as { orientation?: number }).orientation;
  return typeof angle === 'number' && Math.abs(angle) === 90;
};
const labelRotateCard = () => {
  if (rotateCard) rotateCard.textContent = screenSideways() ? 'Make Keys wider' : 'Turn to landscape';
};
labelRotateCard();
window.addEventListener('resize', labelRotateCard);
screen.orientation?.addEventListener?.('change', labelRotateCard);

const awake = new ScreenAwake();
/** Outside every screen's own boundary: never a blank page, and never a piano left silent. */
const crashed = (error: unknown) => {
  app.logError(error);
  try {
    app.rig.recaller.letGo();
  } catch (letGoError) {
    app.logError(letGoError);
  }
};
render(
  <ErrorBoundary onError={crashed} fallback={(retry) => (
    <main>
      <h1>Keys stopped working</h1>
      <p>Your presets are safe, and the piano has its own sound.</p>
      <button type="button" onClick={retry}>Try again</button>
      <button type="button" class="plain" onClick={() => location.reload()}>Reload</button>
    </main>
  )}>
    <App app={app} awake={awake} />
  </ErrorBoundary>,
  document.getElementById('app')!,
);
void app.library.load();
// Ask the browser not to clear presets when space runs low. It may say no; backups cover that.
void navigator.storage?.persist?.().catch(() => {});
const supported: TransportKind[] = [];
if (host.webMidi) supported.push('web-midi');
if (host.webBluetooth) supported.push('web-bluetooth');
app.resume(supported);
void updates.start();
