import { usePager } from '../Paged';
import type { ComponentType } from 'preact';
import { useState } from 'preact/hooks';
import type { KeysApp } from '../../app';
import { useChanges } from '../hooks';
import { Addresses } from './Addresses';
import { KeysTest } from './KeysTest';
import { LiveTable } from './LiveTable';
import { MidiLog } from './MidiLog';
import { Overview } from './Overview';
import { Sounds } from './Sounds';
import { Timing } from './Timing';

export interface LabProps {
  app: KeysApp;
  /** Turns to the page with the element that matches. */
  show: (selector: string) => void;
}

const TABS = {
  Overview, 'Live state': LiveTable, Timing, 'Local Control': KeysTest, 'GS sounds': Sounds, Addresses, 'MIDI log': MidiLog,
};
type Tab = keyof typeof TABS;

export function Lab({ app }: { app: KeysApp }) {
  const [tab, setTab] = useState<Tab>('Overview');
  useChanges(app.onRigChange, app.rig.session.onChange);
  const Content: ComponentType<LabProps> = TABS[tab];
  const [ref, pager, show] = usePager();
  const ready = app.rig.session.snapshot.status === 'ready';
  return (
    <main class="lab paged" ref={ref}>{pager}
      <h1>Lab</h1>
      <nav aria-label="Lab sections">
        {(Object.keys(TABS) as Tab[]).map((name) => (
          <button type="button" key={name} aria-pressed={name === tab} onClick={() => setTab(name)}>{name}</button>
        ))}
      </nav>
      {!ready && tab !== 'Overview' && tab !== 'MIDI log'
        ? <p>Connect to the piano first.</p>
        : <Content app={app} show={show} key={app.rig.kind} />}
    </main>
  );
}
