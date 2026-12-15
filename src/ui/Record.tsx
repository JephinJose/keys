import type { KeysApp } from '../app';
import { useChanges } from './hooks';
import { usePager } from './Paged';

const length = (ms: number) => {
  const s = Math.round(ms / 1000);
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
};

export function Record({ app }: { app: KeysApp }) {
  const { recorder } = app;
  useChanges(recorder.onChange, app.rig.session.onChange);
  const [ref, pager] = usePager();
  const connected = app.rig.session.snapshot.status === 'ready';
  const recording = recorder.startedAt !== null;
  return (
    <main class="paged settings record" ref={ref}>{pager}
      <h1 class="sr-only">Record</h1>
      <section>
        <button type="button" class={recording ? 'plain danger' : undefined} disabled={!connected && !recording}
          onClick={() => (recording ? recorder.stop() : recorder.start())}>
          {recording ? 'Stop recording' : 'Start recording'}
        </button>
        <p class="hint">{connected ? 'Everything played on the piano is recorded.' : 'Connect the piano to record.'}</p>
        {recorder.error && <p role="alert">{recorder.error}</p>}
      </section>
      <section>
        <h2>Recordings</h2>
        {recorder.recordings.length === 0 && <p class="hint">None yet.</p>}
        <ul class="list">
          {recorder.recordings.map((r) => (
            <li key={r.id}>
              <span>{new Date(r.at).toLocaleString(undefined, { dateStyle: 'short', timeStyle: 'short' })}<small>{length(r.ms)}</small></span>
              {recorder.playing === r.id
                ? <button type="button" class="small" onClick={() => recorder.stopPlaying()}>Stop</button>
                : <button type="button" class="small" disabled={!connected || recording} onClick={() => recorder.play(r)}>Play</button>}
              <button type="button" class="small" aria-label="Delete recording" onClick={() => recorder.remove(r.id)}>Delete</button>
            </li>
          ))}
        </ul>
      </section>
    </main>
  );
}
