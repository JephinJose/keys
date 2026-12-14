import { useLayoutEffect, useState } from 'preact/hooks';
import { DEFAULT_PEDAL_KEYS, type SettingsStore, type StepAction } from '../settings';
import { keyId } from '../stage/input';
import { useChanges } from './hooks';
import { noteName } from './labels';

const KEY_NAMES: Record<string, string> = {
  ArrowRight: 'Right arrow', ArrowLeft: 'Left arrow', ArrowUp: 'Up arrow', ArrowDown: 'Down arrow',
  PageUp: 'Page up', PageDown: 'Page down',
};
const label = (key: string) => KEY_NAMES[key] ?? key;
/** The top half octave, and the lowest key. */
const NOTES = [108, 107, 106, 105, 104, 103, 21];

export function HandsFree({ settings }: { settings: SettingsStore }) {
  useChanges(settings.onChange);
  const [learning, setLearning] = useState<StepAction | null>(null);
  const { pedalKeys, trigger } = settings.values;

  // Layout effect: listen before the user can possibly press anything.
  useLayoutEffect(() => {
    if (!learning) return;
    const onKey = (e: KeyboardEvent) => {
      e.preventDefault();
      e.stopPropagation();
      if (e.key !== 'Escape') settings.learnKey(learning, keyId(e));
      setLearning(null);
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, [learning, settings]);

  const row = (action: StepAction, title: string) => (
    <div class="box">
      <p><strong>{title}:</strong> {pedalKeys[action].map(label).join(', ') || 'nothing yet'}</p>
      <button type="button" class="plain" onClick={() => setLearning(learning === action ? null : action)}>
        {learning === action ? 'Press your pedal now. Tap to cancel' : `Learn ${title}`}
      </button>
    </div>
  );
  return (
    <section>
      <h2>Page-turner pedal</h2>
      <p>Pair the pedal in iOS Bluetooth settings. Most work straight away. If yours doesn't, teach Keys its buttons.</p>
      {row('next', 'Next')}
      {row('previous', 'Previous')}
      <button type="button" class="plain" onClick={() => settings.set({ pedalKeys: structuredClone(DEFAULT_PEDAL_KEYS) })}>Reset pedal buttons</button>
      <p class="hint">In MIDIWeb, turn off Musical Typing if the pedal does nothing: it can take the key presses for itself.</p>

      <h2>Next from the piano</h2>
      <label for="trigger">What should step to the next preset</label>
      <select id="trigger" value={trigger.type === 'note' ? String(trigger.note) : trigger.type} onChange={(e) => {
        const v = e.currentTarget.value;
        settings.set({ trigger: v === 'off' || v === 'soft-pedal' ? { type: v } : { type: 'note', note: Number(v) } });
      }}>
        <option value="off">Nothing</option>
        <option value="soft-pedal">Soft pedal (needs a three-pedal unit)</option>
        {NOTES.map((n) => <option value={String(n)} key={n}>{n === 108 ? 'Highest key' : n === 21 ? 'Lowest key' : 'Key'} {noteName(n)}</option>)}
      </select>
      <p class="hint">The key still sounds on normal presets. On hidden-sound presets it stays quiet.</p>
    </section>
  );
}
