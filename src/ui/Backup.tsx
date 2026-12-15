import { useState } from 'preact/hooks';
import type { LibraryStore } from '../store/libraryStore';
import { useChanges, useJob } from './hooks';
import { exportText } from './share';

const count = (n: number) => `${n} preset${n === 1 ? '' : 's'}`;

export async function exportBackup(library: LibraryStore): Promise<void> {
  const name = `keys-backup-${new Date().toISOString().slice(0, 10)}.json`;
  if (await exportText(library.exportJson(), name, 'application/json')) library.markExported();
}

export function Backup({ library }: { library: LibraryStore }) {
  useChanges(library.onChange);
  const { busy, error, run } = useJob();
  const [file, setFile] = useState<{ name: string; json: string } | null>(null);
  const [message, setMessage] = useState('');

  const load = (mode: 'add' | 'replace') => run(async () => {
    const r = library.importJson(file!.json, mode);
    setFile(null);
    setMessage(mode === 'replace'
      ? `Done. You now have ${count(library.presets.length)}.`
      : `${count(r.added)} added, ${r.updated} updated, ${r.unchanged} already up to date.`);
  });

  return (
    <>
      <section>
        <h2>Backup</h2>
        <p class="hint">Presets live only in this browser. A backup keeps them safe and moves them.</p>
        <button type="button" class="plain" disabled={busy || library.presets.length === 0}
          onClick={() => run(() => exportBackup(library))}>Export backup</button>
        <label class="button plain">
          Import backup
          <input type="file" accept=".json,application/json,text/plain" onChange={(e) => {
            const input = e.currentTarget;
            const chosen = input.files?.[0];
            if (!chosen) return;
            setMessage('');
            run(async () => {
              setFile({ name: chosen.name, json: await chosen.text() });
              input.value = ''; // lets the same file be chosen again
            });
          }} />
        </label>
        {file && (
          <div class="box">
            <p>What should happen with {file.name}?</p>
            <button type="button" onClick={() => load('add')}>Add to my presets</button>
            <button type="button" class="plain" onClick={() => load('replace')}>Replace all my presets</button>
            <button type="button" class="plain" onClick={() => setFile(null)}>Cancel</button>
          </div>
        )}
        {error && <p role="alert">{error}</p>}
        {message && <p role="alert">{message}</p>}
      </section>
      {library.versions.length > 0 && (
        <section>
          <h2>Older versions</h2>
          <p class="hint">Going back keeps your current presets here too.</p>
          <ul class="list">
            {library.versions.map((v) => (
              <li key={`${v.savedAt}${v.reason}`}>
                <span>{new Date(v.savedAt).toLocaleString(undefined, { dateStyle: "short", timeStyle: "short" })}<small>{v.reason}, {count(v.library.presets.length)}</small></span>
                <button type="button" class="small" onClick={() => {
                  library.restore(v);
                  setMessage('Older version restored.');
                }}>Restore</button>
              </li>
            ))}
          </ul>
        </section>
      )}
    </>
  );
}
