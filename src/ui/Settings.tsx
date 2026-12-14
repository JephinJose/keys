import type { KeysApp } from '../app';
import { updates } from '../update';
import { Backup } from './Backup';
import { HandsFree } from './HandsFree';
import { useChanges } from './hooks';

const REPO = 'https://github.com/JephinJose/keys';

export function Settings({ app, openLab, openHelp, openConnect }: {
  app: KeysApp;
  openLab: () => void;
  openHelp: () => void;
  openConnect: () => void;
}) {
  useChanges(updates.onChange);
  return (
    <main>
      <h1>Settings</h1>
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
      <HandsFree settings={app.settings} />
      <section>
        <h2>Connection tests</h2>
        <button type="button" class="plain" onClick={openLab}>Open Lab</button>
      </section>
      <section>
        <h2>About</h2>
        <p>Keys {__VERSION__}. Free software under the GPL-3.0 licence. <a href={REPO}>Source code</a></p>
        <p>
          Built on the work of fp30remote (bluebrother), FP30playground (JJulio), the FP-30 Sound Explorer research by
          picman ("Yummy Mudcake") and RolandPiano (evanraalte, MIT). Not affiliated with Roland.
        </p>
      </section>
    </main>
  );
}
