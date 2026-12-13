import { useState } from 'preact/hooks';
import type { KeysApp } from '../../app';
import { formatEntry } from '../../lab/trafficLog';
import { useChanges } from '../hooks';
import { copyText, exportText } from '../share';

const SHOWN = 200;

export function MidiLog({ app }: { app: KeysApp }) {
  const { log } = app;
  const [paused, setPaused] = useState<string[] | null>(null);
  const [copied, setCopied] = useState('');
  useChanges(log.onChange);
  const lines = paused ?? log.entries.slice(-SHOWN).reverse().map(formatEntry);
  return (
    <>
      <div class="row">
        <button type="button" aria-pressed={!!paused} onClick={() => setPaused(paused ? null : lines)}>Pause</button>
        <button type="button" onClick={async () => setCopied(await copyText(log.toText()) ? 'Copied.' : 'Copying failed. Use Export.')}>Copy</button>
        <button type="button" onClick={() => void exportText(log.toText(), 'keys-midi-log.txt')}>Export</button>
        <button type="button" onClick={() => { log.clear(); setPaused(null); }}>Clear</button>
      </div>
      <p class="hint" role="alert">{copied}</p>
      <p class="hint">
        {log.entries.length} messages, newest first. {log.realtimeCount} clock and keep-alive messages hidden.
      </p>
      <pre data-testid="midi-log">{lines.join('\n')}</pre>
    </>
  );
}
