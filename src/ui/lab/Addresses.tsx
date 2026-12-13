import { useEffect, useState } from 'preact/hooks';
import type { KeysApp } from '../../app';
import { INIT_AREAS, PARAM_NAMES, paramDef, type ParamName } from '../../protocol/params';
import { addressAdd } from '../../protocol/sysex';
import { useChanges, useJob } from '../hooks';
import { hexAddress } from './LiveTable';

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
