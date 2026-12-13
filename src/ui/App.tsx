import { useEffect, useState } from 'preact/hooks';
import type { PianoSession, SessionStatus } from '../piano/session';
import { toneName } from '../protocol/tones';

const STATUS: Record<SessionStatus, { text: string; tone: string }> = {
  disconnected: { text: 'Not connected', tone: '' },
  connecting: { text: 'Connecting', tone: 'busy' },
  identifying: { text: 'Looking for the piano', tone: 'busy' },
  initializing: { text: 'Reading the piano', tone: 'busy' },
  ready: { text: 'Ready', tone: 'ready' },
  degraded: { text: 'Piano not answering', tone: 'busy' },
  reconnecting: { text: 'Reconnecting', tone: 'busy' },
};

/** Placeholder until the real connect screen arrives in M1: proves the core runs in a browser. */
export function App({ session }: { session: PianoSession }) {
  const [snapshot, setSnapshot] = useState(session.snapshot);
  const [values, setValues] = useState(session.state.values);
  useEffect(() => {
    const stop = [session.onChange(setSnapshot), session.state.onChange(setValues)];
    return () => stop.forEach((f) => f());
  }, [session]);

  const { text, tone } = STATUS[snapshot.status];
  const idle = snapshot.status === 'disconnected';
  return (
    <main>
      <h1>Keys</h1>
      <p>Foundations build. It only talks to a simulated piano for now.</p>
      <div class={`status ${tone}`} role="status">{text}</div>
      {snapshot.error && <p role="alert">{snapshot.error.message}</p>}
      {snapshot.status === 'ready' && values.tone && (
        <dl>
          <dt>Tone</dt><dd>{toneName(values.tone)}</dd>
          <dt>Volume</dt><dd>{values.masterVolume}</dd>
          <dt>Tempo</dt><dd>{values.metronomeTempo}</dd>
        </dl>
      )}
      <button type="button" onClick={() => void (idle ? session.connect() : session.disconnect())}>
        {idle ? 'Connect demo piano' : 'Disconnect'}
      </button>
    </main>
  );
}
