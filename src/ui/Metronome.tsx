import { useState } from 'preact/hooks';
import type { KeysApp } from '../app';
import { CHOICES } from './labels';
import { useChanges } from './hooks';
import { MetronomeIcon, PlayIcon, StopIcon } from './icons';
import { Dial } from './PlayControls';

const BEATS = CHOICES.metronomeBeat!;

/** Home: a small tray above the bank. The metronome icon sets it up, the other key starts and stops it. */
export function MetronomeTray({ app }: { app: KeysApp }) {
  const { globals, rig: { session } } = app;
  useChanges(globals.onChange, session.onChange, session.state.onChange);
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const ready = session.snapshot.status === 'ready';
  const on = session.state.values.metronomeOn === 1;
  const toggle = async () => {
    setBusy(true);
    await session.setMetronome(!on);
    setBusy(false);
  };
  const { tempo, beat } = globals;
  return (
    <div class="tray" role="group" aria-label="Metronome">
      <button type="button" aria-label="Metronome settings" aria-pressed={open} disabled={!ready} onClick={() => setOpen(!open)}><MetronomeIcon /></button>
      <button type="button" aria-label={on ? 'Stop the metronome' : 'Start the metronome'} aria-pressed={on} disabled={!ready || busy} onClick={() => void toggle()}>
        {on ? <StopIcon /> : <PlayIcon />}
      </button>
      {open && (
        <div class="sheet metronome" role="dialog" aria-label="Metronome">
          <Dial label="Tempo" value={tempo === undefined ? '–' : String(tempo)} disabled={!ready || tempo === undefined}
            down={tempo !== undefined && tempo > 10 ? () => globals.setTempo(tempo - 1) : undefined}
            up={tempo !== undefined && tempo < 240 ? () => globals.setTempo(tempo + 1) : undefined} />
          <div class="choice" role="group" aria-label="Beats per bar">
            <small>Beats per bar</small>
            <div class="chips">
              {BEATS.map((label, i) => (
                <button type="button" key={label} aria-pressed={beat === i} disabled={!ready} onClick={() => globals.setBeat(i)}>{label === '0' ? 'None' : label}</button>
              ))}
            </div>
          </div>
          <button type="button" class="plain" onClick={() => setOpen(false)}>Done</button>
        </div>
      )}
    </div>
  );
}
