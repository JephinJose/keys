import { usePager } from './Paged';
import type { KeysApp } from '../app';
import { canPairInApp, detectHost, midiWebLink, openPairingSheet } from '../host';
import { toHex } from '../protocol/bytes';
import type { TransportKind } from '../transport/types';
import { WebMidiTransport } from '../transport/webMidi';
import { useChanges } from './hooks';
import { Intro } from './Intro';
import { STATUS, describeSound } from './labels';

const host = detectHost();

function Ports({ app, transport }: { app: KeysApp; transport: WebMidiTransport }) {
  const names = transport.portNames();
  if (names.length === 0) return <p class="hint">No MIDI devices found. Is the piano on?</p>;
  return (
    <section>
      <h2>Is it one of these?</h2>
      {names.map((name) => (
        <button type="button" class="plain" key={name} onClick={() => {
          transport.choosePort(name);
          void app.connect('web-midi');
        }}>{name}</button>
      ))}
    </section>
  );
}

export function ConnectScreen({ app, openHelp }: { app: KeysApp; openHelp: () => void }) {
  const { session, transport } = app.rig;
  useChanges(session.onChange, session.state.onChange, app.settings.onChange);
  const [ref, pager] = usePager();
  const { status, error, identity, needsIdentityConfirmation } = session.snapshot;
  const idle = status === 'disconnected';
  const missing = idle && error?.code === 'not-found' && transport instanceof WebMidiTransport;

  const connect = (kind: TransportKind, label: string, style = '') => (
    <button type="button" class={style} onClick={() => void app.connect(kind)}>{label}</button>
  );

  if (needsIdentityConfirmation && identity) {
    return (
      <main>
        <h1>Is this your piano?</h1>
        <p>It's a Roland, but not exactly the FP-30 this app was built for. It may be a different firmware.</p>
        <p class="mono">{toHex(identity)}</p>
        <button type="button" onClick={() => session.acceptIdentity()}>Continue anyway</button>
        <button type="button" class="plain" onClick={() => void app.disconnect()}>Stop</button>
      </main>
    );
  }

  if (!idle) {
    return (
      <main>
        <h1>{status === 'ready' ? describeSound(session.state.values) : STATUS[status].text}</h1>
        {transport.name && <p>{transport.name}</p>}
        {error && <p role="alert">{error.message}</p>}
        {status === 'ready' && <p>Connected. This follows the piano when you change its sound.</p>}
        <button type="button" class="plain" onClick={() => void app.disconnect()}>
          {status === 'ready' ? 'Disconnect' : 'Cancel'}
        </button>
      </main>
    );
  }

  // Useless in a browser that cannot connect anyway: there, the way out comes first.
  if (!app.settings.values.introSeen && !app.usedBefore && !error && (host.webMidi || host.webBluetooth)) {
    return <Intro done={() => app.settings.set({ introSeen: true })} />;
  }

  return (
    <main class="paged" ref={ref}>{pager}
      <h1>Connect your FP-30</h1>
      {error && <p role="alert">{error.message}</p>}
      {missing && canPairInApp() && (
        <button type="button" onClick={() => openPairingSheet()}>Connect piano over Bluetooth</button>
      )}
      {missing && <Ports app={app} transport={transport as WebMidiTransport} />}
      {(host.kind === 'ios-unsupported' || host.kind === 'unsupported') && (
        <section>
          <p>This browser can't talk to a piano. On iPhone and iPad, install the free app MIDIWeb Browser, then open Keys in it.</p>
          <a class="button" href={midiWebLink(location.href)}>Open in MIDIWeb</a>
        </section>
      )}
      {host.webMidi && connect('web-midi', missing ? 'Try again' : 'Connect', missing ? 'plain' : '')}
      {host.webBluetooth && connect(
        'web-bluetooth',
        host.webMidi ? 'Connect by Bluetooth instead' : 'Connect',
        host.webMidi ? 'plain' : '',
      )}
      <section>
        <h2>Before you connect</h2>
        <ol>
          <li>Close Roland's app completely. Only one app can control the piano.</li>
          <li><strong>With a cable:</strong> plug it into USB COMPUTER on the piano.</li>
          <li>
            <strong>With Bluetooth:</strong> on the piano, hold FUNCTION and press the lowest A (A0) to turn Bluetooth on.
            Then hold FUNCTION and press the lowest B (B0) to choose MIDI. Page-turn mode won't work.
          </li>
        </ol>
        <button type="button" class="plain" onClick={openHelp}>More help</button>
      </section>
    </main>
  );
}
