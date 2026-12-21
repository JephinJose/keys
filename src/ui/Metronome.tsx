import { useState } from 'preact/hooks';
import type { KeysApp } from '../app';
import { CHOICES } from './labels';
import { useChanges } from './hooks';
import { MetronomeIcon, PlayIcon, SpeakerIcon, StopIcon } from './icons';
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

/**
 * Home: whether the speakers keep playing when headphones are plugged in. The FP-30
 * reports this setting but does not take it from an app, so the sheet says which keys set it.
 */
export function SpeakerTray({ app }: { app: KeysApp }) {
  const { session } = app.rig;
  useChanges(session.onChange, session.state.onChange);
  const [open, setOpen] = useState(false);
  const ready = session.snapshot.status === 'ready';
  const mode = session.state.values.speakerMode;
  const on = mode === 0;
  const show = () => {
    // Look again: the piano may not announce a change made with its own keys.
    if (!open && ready) void session.readParam('speakerMode');
    setOpen(!open);
  };
  const state = mode === undefined ? 'Speakers with headphones: not known yet'
    : on ? 'Speakers stay on with headphones' : 'Speakers go quiet with headphones';
  return (
    <div class="tray" role="group" aria-label="Speakers">
      <button type="button" aria-label={state} aria-pressed={open} disabled={!ready} onClick={show}><SpeakerIcon on={mode !== 1} /></button>
      {open && (
        <div class="sheet speakers" role="dialog" aria-label="Speakers with headphones">
          <p class="state" role="status">{state}.</p>
          <p>The piano sets this itself. Hold FUNCTION, then press:</p>
          <table>
            <tbody>
              <tr data-now={mode === 0}><td>Speakers on with headphones</td><td><strong>Highest F♯ (F♯7)</strong></td></tr>
              <tr data-now={mode === 1}><td>Speakers off with headphones</td><td><strong>Highest F (F7)</strong></td></tr>
            </tbody>
          </table>
          <button type="button" class="plain" onClick={() => setOpen(false)}>Done</button>
        </div>
      )}
    </div>
  );
}
