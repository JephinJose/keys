import { useEffect, useState } from 'preact/hooks';
import type { KeysApp } from '../app';
import { cloudHistory, restoreCloud, syncPresets, type CloudState, type SyncResult } from '../store/librarySync';
import { useJob } from './hooks';
import { CloudSyncIcon } from './icons';

const count = (n: number) => `${n} preset${n === 1 ? '' : 's'}`;
const when = (at: number) => new Date(at).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' });

const said = ({ pulled, pushed, summary }: SyncResult) =>
  pushed ? `Synced. ${summary ?? 'Saved to the cloud.'}` : pulled ? 'Synced. Updated from the cloud.' : 'Already in sync.';

/** The Presets page's sync button: makes this device and Blend hold the same presets. */
export function PresetsSync({ app }: { app: KeysApp }) {
  const { busy, error, run } = useJob();
  const [done, setDone] = useState('');
  return (
    <>
      <button type="button" class="small sync" aria-label="Sync presets" title="Sync presets with the cloud" disabled={busy || !app.library.loaded}
        data-busy={busy} onClick={() => { setDone(''); run(async () => setDone(said(await syncPresets(app.library)))); }}>
        <CloudSyncIcon />
      </button>
      <span class="sync-status" role="status">{busy ? 'Syncing…' : error ? '' : done}</span>
      {error && <p role="alert" class="sync-error">{error}</p>}
    </>
  );
}

/** Settings: the last two cloud syncs that changed something, each one tap from coming back. */
export function CloudVersions({ app }: { app: KeysApp }) {
  const [states, setStates] = useState<CloudState[] | null>(null);
  const [sure, setSure] = useState<number | null>(null);
  const [message, setMessage] = useState('');
  const { busy, error, run } = useJob();
  const load = () => run(async () => setStates(await cloudHistory()));
  useEffect(load, []);
  return (
    <section>
      <h2>Cloud versions</h2>
      <p class="hint">Presets sync with Blend from the Presets page. The last two syncs that changed something are kept.</p>
      {states?.length === 0 && <p class="hint">Nothing synced yet.</p>}
      {states && states.length > 0 && (
        <ul class="list">
          {states.map((s, i) => (
            <li key={s.rev}>
              <span>{when(s.at)}{i === 0 && ' · Current'}<small>{s.summary} · {count(s.presets)}</small></span>
              {i > 0 && (
                <button type="button" class="small" disabled={busy} onClick={() => {
                  if (sure !== s.rev) return setSure(s.rev);
                  setSure(null);
                  setMessage('');
                  run(async () => {
                    await restoreCloud(app.library, s.rev);
                    setStates(await cloudHistory());
                    setMessage('Restored on every device at its next sync.');
                  });
                }}>{sure === s.rev ? 'Tap again to restore' : 'Restore'}</button>
              )}
            </li>
          ))}
        </ul>
      )}
      {busy && !states && <p class="hint">Loading…</p>}
      {error && <p role="alert">{error} <button type="button" class="small" onClick={load}>Try again</button></p>}
      {message && <p role="status">{message}</p>}
    </section>
  );
}
