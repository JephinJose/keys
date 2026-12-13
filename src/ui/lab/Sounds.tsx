import { useEffect, useState } from 'preact/hooks';
import type { KeysApp } from '../../app';
import { GS_SOUNDS, type SoundSet } from '../../data/sounds';
import { useChanges } from '../hooks';

const SETS: SoundSet[] = ['Roland', 'GM2', 'Drums'];

export function Sounds({ app }: { app: KeysApp }) {
  const { audition } = app.rig;
  useChanges(audition.onChange);
  const [set, setSet] = useState<SoundSet>('Roland');
  const [query, setQuery] = useState('');
  useEffect(() => () => audition.stop(), [audition]);

  const words = query.toLowerCase().split(/\s+/).filter(Boolean);
  const sounds = GS_SOUNDS.filter(
    (s) => s.set === set && words.every((w) => `${s.name} ${s.category}`.toLowerCase().includes(w)),
  );
  const { current } = audition;
  return (
    <>
      <p>Tap a sound, then play the piano. Leaving this screen gives the keys back.</p>
      <div class="row">
        {SETS.map((s) => <button type="button" key={s} aria-pressed={s === set} onClick={() => setSet(s)}>{s}</button>)}
      </div>
      <input type="search" placeholder="Search sounds" aria-label="Search sounds" value={query}
        onInput={(e) => setQuery(e.currentTarget.value)} />
      {current && <button type="button" onClick={() => audition.stop()}>Stop</button>}
      <ul class="sounds">
        {sounds.map((s) => (
          <li key={`${s.pc}/${s.msb}/${s.lsb}`}>
            <button type="button" aria-pressed={s === current} onClick={() => audition.play(s)}>
              <span>{s.name}</span><small>{s.category}, {s.pc}/{s.msb}/{s.lsb}</small>
            </button>
          </li>
        ))}
      </ul>
      {sounds.length === 0 && <p>No sounds match.</p>}
    </>
  );
}
