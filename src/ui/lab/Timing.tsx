import { useState } from 'preact/hooks';
import type { KeysApp } from '../../app';
import { roundTrip, tuneGap } from '../../lab/timing';
import { useChanges, useJob } from '../hooks';
import { ms } from './report';

export function Timing({ app }: { app: KeysApp }) {
  const { session, transport, guard } = app.rig;
  useChanges(session.onChange);
  const { busy, error, run } = useJob();
  const [progress, setProgress] = useState('');
  const [chosen, setChosen] = useState(session.queue.gapMs);
  const { roundTrip: trip, gap } = app.findings;
  const link = `${transport.kind}, ${transport.name}`;

  const runTrip = () => run(async () => {
    guard.release();
    app.findings.roundTrip = { ...await roundTrip(session, (n, all) => setProgress(`${n} of ${all}`)), link };
    setProgress('');
  });
  const runGap = () => run(async () => {
    guard.release();
    app.findings.gap = { ...await tuneGap(session, (g) => setProgress(`Trying ${g} ms`)), link };
    setProgress('');
  });

  return (
    <>
      <p>Don't play while a test runs. {progress && <strong>{progress}</strong>}</p>
      {error && <p role="alert">{error}</p>}
      <section>
        <h2>Round trip</h2>
        <p>Asks the piano 100 questions and times the answers. Run it once over Bluetooth and once with the cable.</p>
        <button type="button" disabled={busy} onClick={runTrip}>Measure round trip</button>
        {trip && (
          <>
            <p class="verdict">{trip.verdict}</p>
            <table>
              <thead><tr><th>Message</th><th>Median</th><th>p95</th><th>Worst</th><th>Lost</th></tr></thead>
              <tbody>
                {([['Short, like a note', trip.short], ['Setting', trip.setting]] as const).map(([name, s]) => (
                  <tr key={name}><td>{name}</td><td>{ms(s.median)}</td><td>{ms(s.p95)}</td><td>{ms(s.worst)}</td><td>{s.lost}</td></tr>
                ))}
              </tbody>
            </table>
            <p class="hint">{trip.link}. The verdict uses the short message.</p>
          </>
        )}
      </section>
      <section>
        <h2>Send gap</h2>
        <p>Changes nine settings at four speeds, checks each one, then puts your settings back. Volume and the main tone stay untouched.</p>
        <button type="button" disabled={busy} onClick={runGap}>Test send gaps</button>
        {gap && (
          <>
            {!gap.restored && <p role="alert">Your settings could not be put back. Switch the piano off and on to reset it.</p>}
            <table>
              <thead><tr><th>Gap</th><th>Confirmed</th><th>Time</th><th>Not applied</th></tr></thead>
              <tbody>
                {gap.results.map((r) => (
                  <tr key={r.gapMs}>
                    <td>{r.gapMs} ms</td><td>{r.confirmed} of {r.written}</td><td>{Math.round(r.ms)} ms</td><td>{r.failed.join(', ')}</td>
                  </tr>
                ))}
              </tbody>
            </table>
            <div class="row" role="group" aria-label="Gap to use">
              {gap.results.map((r) => (
                <button type="button" key={r.gapMs} aria-pressed={chosen === r.gapMs} onClick={() => {
                  app.setSendGap(r.gapMs);
                  setChosen(r.gapMs);
                }}>Use {r.gapMs} ms</button>
              ))}
            </div>
          </>
        )}
      </section>
      {app.findings.recalls.length > 0 && (
        <section>
          <h2>Preset recalls</h2>
          <table>
            <thead><tr><th>Preset</th><th>Settings</th><th>Time</th><th>Not applied</th></tr></thead>
            <tbody>
              {app.findings.recalls.map((r, i) => (
                <tr key={i}><td>{r.name}</td><td>{r.count}</td><td>{Math.round(r.ms)} ms</td><td>{r.failed.join(', ')}</td></tr>
              ))}
            </tbody>
          </table>
        </section>
      )}
    </>
  );
}
