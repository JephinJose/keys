import { useEffect, useRef, useState } from 'preact/hooks';
import type { KeysApp } from '../../app';
import { INIT_AREAS, PARAM_NAMES, paramDef, type ParamName } from '../../protocol/params';
import { addressAdd } from '../../protocol/sysex';
import { useChanges, useJob } from '../hooks';
import { hexAddress } from './LiveTable';
import { SPEAKER_CANDIDATES, findSpeakerSwitch, hex } from '../../lab/speakerSearch';

const UNVERIFIED = PARAM_NAMES.filter((n) => !paramDef(n).verified);

const ownerOf = (address: number): string =>
  PARAM_NAMES.find((n) => {
    const { address: start, length } = paramDef(n);
    return address >= start && address <= addressAdd(start, length - 1);
  }) ?? 'unknown';

/** Lets long names like metronomeDownbeat wrap between words on a phone. */
const Breakable = ({ name }: { name: string }) => <>{name.split(/(?=[A-Z])/).map((part) => [part, <wbr />])}</>;

function WriteTest({ app, name }: { app: KeysApp; name: ParamName }) {
  const { session } = app.rig;
  const { busy, run } = useJob();
  const [input, setInput] = useState('');
  const [result, setResult] = useState('');
  const address = hexAddress(paramDef(name).address);
  const value = Number(input);
  const valid = input !== '' && Number.isInteger(value) && value >= 0 && value <= 127;

  const write = () => run(async () => {
    const before = await session.readParam(name);
    const after = await session.writeParam(name, value, { lab: true });
    const line = `${name} (${address}): was ${before ?? 'no answer'}, wrote ${value}, reads ${after ?? 'no answer'}`;
    setResult(after === value ? `Accepted. ${line}` : `Not accepted. ${line}`);
    app.findings.notes.push(line);
  });
  return (
    <tr>
      <td><Breakable name={name} /><br /><span class="mono hint">{address}</span></td>
      <td data-testid={name}>{String(session.state.values[name] ?? '–')}</td>
      <td>
        <div class="row">
          <input type="number" inputMode="numeric" min="0" max="127" aria-label={`New value for ${name}`} value={input}
            onInput={(e) => setInput(e.currentTarget.value)} />
          <button type="button" disabled={busy || !valid} onClick={write}>Write</button>
        </div>
        {result && <p class="hint" role="alert">{result}</p>}
      </td>
    </tr>
  );
}

/** Tries the likely places for the speakers setting, one write at a time. */
function SpeakerSearch({ app }: { app: KeysApp }) {
  const { session } = app.rig;
  const { busy, error, run } = useJob();
  const [log, setLog] = useState<string[]>([]);
  const stop = useRef<AbortController | null>(null);
  useEffect(() => () => stop.current?.abort(), []);
  const mode = session.state.values.speakerMode;

  const start = () => run(async () => {
    const abort = (stop.current = new AbortController());
    setLog([]);
    try {
      const result = await findSpeakerSwitch(session, abort.signal, (line) => setLog((lines) => [...lines, line]));
      app.findings.notes.push(`Speaker switch search: ${result.found ? `found at ${hex(result.found.address)} (${result.found.kind})` : 'not found'}. ${result.log.join(' ')}`);
    } finally {
      stop.current = null;
    }
  });
  return (
    <section>
      <h2>Find the speaker switch</h2>
      <p>
        The piano says whether its speakers stay on with headphones, but not where an app can set it. This tries
        {` ${SPEAKER_CANDIDATES.length} `}likely addresses, one at a time, and stops at the first one that changes it. Then it sets the speakers back.
      </p>
      <p class="hint">
        Stay at the piano and do not touch it while this runs. Some addresses are untested, so the piano might do something
        else, such as start a song. Write down anything you see or hear. Speakers now: {mode === undefined ? '–' : mode === 0 ? 'on with headphones' : 'off with headphones'}.
      </p>
      {error && <p role="alert">{error}</p>}
      <div class="row">
        <button type="button" disabled={busy} onClick={start}>Start the search</button>
        <button type="button" disabled={!busy} onClick={() => stop.current?.abort()}>Stop</button>
      </div>
      {log.length > 0 && <ol class="mono search-log" aria-label="Speaker search log">{log.map((line, i) => <li key={i}>{line}</li>)}</ol>}
    </section>
  );
}

export function Addresses({ app }: { app: KeysApp }) {
  const { session } = app.rig;
  const { state } = session;
  useChanges(state.onChange);
  const { busy, error, run } = useJob();
  const [marked, setMarked] = useState(() => new Map(state.rawEntries()));

  const readAll = async () => {
    for (const { address, size } of INIT_AREAS.slice(0, 2)) {
      if (!(await session.read(address, size))) throw new Error('The piano did not answer. Try again.');
    }
  };
  useEffect(() => run(async () => {
    await readAll();
    setMarked(new Map(state.rawEntries()));
  }), []);

  const changes = state.rawEntries().filter(([a, byte]) => marked.get(a) !== byte);
  return (
    <>
      <SpeakerSearch app={app} />
      <section>
        <h2>Watch for changes</h2>
        <p>Tap Start fresh, change one thing on the piano, then tap Read again. Only what moved is listed.</p>
        {error && <p role="alert">{error}</p>}
        <div class="row">
          <button type="button" disabled={busy} onClick={() => setMarked(new Map(state.rawEntries()))}>Start fresh</button>
          <button type="button" disabled={busy} onClick={() => run(readAll)}>Read again</button>
          <button type="button" disabled={changes.length === 0} onClick={() => {
            app.findings.notes.push(`Changed bytes: ${changes.map(([a, b]) =>
              `${hexAddress(a)} (${ownerOf(a)}) ${marked.get(a) ?? '?'} to ${b}`).join('; ')}`);
            setMarked(new Map(state.rawEntries()));
          }}>Add to report</button>
        </div>
        {changes.length === 0 ? <p class="hint">Nothing has changed.</p> : (
          <table>
            <thead><tr><th>Address</th><th>Setting</th><th>Before</th><th>Now</th></tr></thead>
            <tbody>
              {changes.map(([a, b]) => (
                <tr key={a}><td class="mono">{hexAddress(a)}</td><td><Breakable name={ownerOf(a)} /></td><td>{marked.get(a) ?? '?'}</td><td>{b}</td></tr>
              ))}
            </tbody>
          </table>
        )}
      </section>
      <section>
        <h2>Unverified addresses</h2>
        <p>
          These come from other Roland pianos. Try small values, listen, and write the old value back.
          Results go into the report. Once confirmed, an address is switched on in params.ts.
        </p>
        <table>
          <thead><tr><th>Setting</th><th>Now</th><th>Write and read back</th></tr></thead>
          <tbody>{UNVERIFIED.map((name) => <WriteTest key={name} app={app} name={name} />)}</tbody>
        </table>
      </section>
    </>
  );
}
