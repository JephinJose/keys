import { useState } from 'preact/hooks';
import type { KeysApp } from '../../app';
import { DemoTransport } from '../../transport/demo';
import { useChanges } from '../hooks';
import { copyText } from '../share';
import { connectionInfo, reportText } from './report';

/** Both sides of the usual split. */
const CHORD = [41, 60, 64, 67];

function DemoControls({ transport }: { transport: DemoTransport }) {
  const { piano } = transport;
  const [silent, setSilent] = useState(piano.silent);
  const [chord, setChord] = useState(false);
  const [stuck, setStuck] = useState(piano.stuck.has('ambience'));
  return (
    <section>
      <h2>Demo piano controls</h2>
      <div class="row">
        <button type="button" onClick={() => piano.panelSet('ambience', (piano.get('ambience') + 1) % 5)}>Change ambience</button>
        <button type="button" onClick={() => piano.panelSet('recorderPlay', piano.get('recorderPlay') ? 0 : 1)}>Play or stop a song</button>
        <button type="button" onClick={() => piano.panelSet('tone', { category: 1, index: (piano.get('tone').index + 1) % 7 })}>Change tone</button>
        <button type="button" onClick={() => { piano.keyDown(60); setTimeout(() => piano.keyUp(60), 400); }}>Press a key</button>
        <button type="button" aria-pressed={chord} onClick={() => {
          for (const note of CHORD) chord ? piano.keyUp(note) : piano.keyDown(note);
          setChord(!chord);
        }}>Hold a chord</button>
        <button type="button" onClick={() => transport.drop()}>Drop the link</button>
        <button type="button" aria-pressed={silent} onClick={() => { piano.silent = !silent; setSilent(!silent); }}>Stop answering</button>
        <button type="button" aria-pressed={stuck} onClick={() => {
          if (stuck) piano.stuck.delete('ambience');
          else piano.stuck.add('ambience');
          setStuck(!stuck);
        }}>Refuse ambience</button>
      </div>
    </section>
  );
}

export function Overview({ app }: { app: KeysApp }) {
  const { session, transport } = app.rig;
  useChanges(session.onChange);
  const [copied, setCopied] = useState<string | null>(null);
  const idle = session.snapshot.status === 'disconnected';
  return (
    <>
      <dl>
        {connectionInfo(app).map(([label, value]) => [<dt key={label}>{label}</dt>, <dd>{value}</dd>])}
      </dl>
      <button type="button" onClick={async () => setCopied(await copyText(reportText(app)) ? 'Copied.' : 'Copying failed. Select the text below.')}>
        Copy report
      </button>
      {copied && <p role="alert">{copied}</p>}
      {copied && copied !== 'Copied.' && <pre>{reportText(app)}</pre>}
      <p class="hint">The report includes your latest timing and address results.</p>
      {idle && <button type="button" class="plain" onClick={() => void app.connect('demo')}>Use the demo piano</button>}
      {transport instanceof DemoTransport && !idle && <DemoControls transport={transport} />}
    </>
  );
}
