import type { KeysApp } from '../app';
import { canPairInApp, openPairingSheet } from '../host';

/** Says what is wrong with the link and offers the one button that helps. Nothing when all is well. */
export function Connection({ app, fallback }: { app: KeysApp; fallback?: () => void }) {
  const { session, transport } = app.rig;
  const { status, error } = session.snapshot;
  if (status === 'ready') return null;
  const reconnecting = status !== 'disconnected';
  const pair = canPairInApp() && transport.kind === 'web-midi' && error?.code === 'not-found';
  const connect = () => {
    if (pair) openPairingSheet();
    else if (fallback && !app.usedBefore) fallback();
    else void app.connect(app.rig.kind);
  };
  return (
    // The words are in the status beside it; this is only the button that helps.
    // While reconnecting, a tap only helps where the Bluetooth sheet can be opened.
    (!reconnecting || pair) ? <button type="button" class="chip warn" aria-label="Connect piano" title={error?.message} onClick={connect}>Connect</button> : null
  );
}
