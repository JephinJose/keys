import { useRef } from 'preact/hooks';
import type { KeysApp } from '../../app';
import { PARAM_NAMES, paramDef } from '../../protocol/params';
import { useChanges } from '../hooks';
import { formatValue } from '../labels';

export const hexAddress = (address: number): string => address.toString(16).padStart(8, '0').toUpperCase();

const ROWS = PARAM_NAMES.filter((n) => paramDef(n).access !== 'w');

export function LiveTable({ app }: { app: KeysApp }) {
  const { state } = app.rig.session;
  useChanges(state.onChange);
  // Remember when each value last changed, to point out what just moved.
  const seen = useRef(new Map<string, { text: string; at: number }>());
  return (
    <>
      <p>Press buttons on the piano. The matching row should change and light up.</p>
      <table>
        <thead><tr><th>Setting</th><th>Value</th><th>Address</th></tr></thead>
        <tbody>
          {ROWS.map((name) => {
            const def = paramDef(name);
            const text = formatValue(name, state.values[name]);
            const last = seen.current.get(name);
            if (last?.text !== text) seen.current.set(name, { text, at: last ? Date.now() : 0 });
            const fresh = Date.now() - seen.current.get(name)!.at < 10_000;
            return (
              <tr key={name} class={fresh ? 'fresh' : ''}>
                <td>{name}{!def.verified && ' (unverified)'}</td>
                <td data-testid={name}>{text}</td>
                <td class="mono">{hexAddress(def.address)}</td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </>
  );
}
