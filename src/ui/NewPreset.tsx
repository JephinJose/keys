import type { KeysApp } from '../app';
import { layerFor } from '../presets/convert';
import { createOrgan, createSetup, soundName } from '../presets/expanded';
import { familyOfSound, type Family } from '../presets/family';
import { MODE, newId, type Preset, type PresetValues } from '../presets/preset';
import { toneName, type Tone } from '../protocol/tones';
import { useChanges, useJob } from './hooks';
import { SoundList, type SoundChoice } from './SoundList';

const own = (tone: Tone): { name: string; values: PresetValues } => ({ name: toneName(tone), values: { keyboardMode: MODE.single, tone } });
/** The FP-30's own sounds, so they need no cable and no hidden-sound tricks. */
export const starters = [[0, 0], [0, 1], [1, 0], [1, 1], [2, 3], [2, 4], [2, 5], [2, 6]].map(([category, index]) => own({ category, index }));

/** A hidden organ comes with a rotary speaker, and everything else plain. */
function create({ library }: KeysApp, choice: SoundChoice): Preset {
  if ('tone' in choice) {
    const { name, values } = own(choice.tone);
    return library.add(name, values);
  }
  const { sound } = choice;
  return library.add(soundName(sound), {}, familyOfSound(sound) === 'organ' ? createOrgan(newId(), sound) : createSetup([layerFor(sound)]));
}

export function NewPreset({ app, family, edit, done }: {
  app: KeysApp;
  /** Where the player tapped ＋. */
  family?: Family;
  edit: (id: string, isNew: boolean) => void;
  done: () => void;
}) {
  const { library } = app;
  const { session, recaller, player } = app.rig;
  useChanges(session.onChange, player.onChange);
  const { busy, error, run } = useJob();
  const ready = session.snapshot.status === 'ready' && !player.playing;
  return (
    <main class="new">
      <div class="new-head">
      <h1>New preset</h1>
      <p>Tap a sound. You can add a split or a second sound next.</p>
      <div class="chips wrap">
        <button type="button" disabled={!ready || busy} onClick={() => run(async () => {
          const values = await recaller.capture();
          if (!values) throw new Error('The piano did not answer. Nothing was saved. Try again.');
          edit(library.add(values.tone ? toneName(values.tone) : 'New preset', values).id, true);
        })}>Save what's on the piano now</button>
        <button type="button" onClick={() => edit(library.add('New preset', {}).id, true)}>Empty</button>
        <button type="button" onClick={() => { starters.forEach((s) => library.add(s.name, s.values)); done(); }}>Four pianos and four organs</button>
      </div>
      {error && <p role="alert">{error}</p>}
      </div>
      <SoundList app={app} selected={null} start={family === 'organ' ? 'Organ' : 'Piano'} pick={(choice) => edit(create(app, choice).id, true)} />
    </main>
  );
}
