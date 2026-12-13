import { useEffect, useState } from 'preact/hooks';
import type { KeysApp } from '../../app';
import { useChanges } from '../hooks';

const SECONDS = 8;

export function KeysTest({ app }: { app: KeysApp }) {
  const { guard } = app.rig;
  useChanges(guard.onChange);
  const [left, setLeft] = useState(0);
  const [asked, setAsked] = useState(false);

  useEffect(() => {
    if (left === 0) return;
    const timer = setTimeout(() => {
      setLeft(left - 1);
      if (left === 1) guard.release();
    }, 1000);
    return () => clearTimeout(timer);
  }, [left, guard]);
  // Leaving this screen must never leave the keys off.
  useEffect(() => () => guard.release(), [guard]);

  const start = () => {
    if (guard.take(() => { setLeft(0); setAsked(true); })) setLeft(SECONDS);
  };
  const note = (text: string) => {
    app.findings.notes.push(`Local Control test: ${text}`);
    setAsked(false);
  };

  return (
    <>
      <p>The piano goes silent for {SECONDS} seconds, then comes back by itself. Play during the test.</p>
      {left > 0
        ? <p class="countdown" role="timer">{left}</p>
        : <button type="button" onClick={start}>Start the test</button>}
      {left > 0 && <button type="button" onClick={() => guard.release()}>Bring the keys back now</button>}
      {asked && (
        <section>
          <h2>What happened?</h2>
          <button type="button" class="plain" onClick={() => note('silent, then came back')}>Silent, then it came back</button>
          <button type="button" class="plain" onClick={() => note('kept sounding')}>It kept sounding</button>
          <button type="button" class="plain" onClick={() => note('did not come back')}>It stayed silent</button>
        </section>
      )}
      <p class="hint">If the piano ever stays silent, switch it off and on again.</p>
    </>
  );
}
