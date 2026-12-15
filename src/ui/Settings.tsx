import { usePager } from './Paged';
import type { KeysApp } from '../app';
import { updates } from '../update';
import { Backup } from './Backup';
import { useChanges } from './hooks';

const REPO = 'https://github.com/JephinJose/keys';

export function Settings({ app, openLab, openHelp, openConnect }: {
  app: KeysApp;
  openLab: () => void;
  openHelp: () => void;
  openConnect: () => void;
}) {
  useChanges(updates.onChange, app.settings.onChange);
  const [ref, pager] = usePager();
  return (
    <main class="paged settings" ref={ref}>{pager}
      <h1 class="sr-only">Settings</h1>
      {updates.available && (
        <section>
          <p>A new version is ready.</p>
          <button type="button" onClick={() => updates.apply()}>Update now</button>
        </section>
      )}
      <div class="tiles">
        <button type="button" onClick={openConnect}>Piano connection</button>
        <button type="button" onClick={openHelp}>Help</button>
      </div>
      <Backup library={app.library} />
      <section>
        <h2>Hidden sounds</h2>
        <p class="hint">Offered only on a USB cable: every note goes to this device and back.</p>
        <label class="check">
          <input type="checkbox" checked={app.settings.values.hiddenAnyway}
            onChange={(e) => app.settings.set({ hiddenAnyway: e.currentTarget.checked })} />
          Over Bluetooth too (notes may be late)
        </label>
      </section>
      {/* Page turning by pedal or key is set up in HandsFree; not offered for now. See docs/page-turner.md. */}
      <section>
        <h2>Connection tests</h2>
        <button type="button" class="plain" onClick={openLab}>Open Lab</button>
        <button type="button" class="plain" onClick={() => app.playTestScale()}>Play test scale</button>
      </section>
      <section>
        <h2>About</h2>
        <p>Keys {__VERSION__}. Free software under the GPL-3.0 licence. <a href={REPO}>Source code</a></p>
        <p class="hint">
          Built on fp30remote (bluebrother), FP30playground (JJulio), FP-30 Sound Explorer (picman, "Yummy Mudcake")
          and RolandPiano (evanraalte, MIT). Not affiliated with Roland.
        </p>
      </section>
    </main>
  );
}
