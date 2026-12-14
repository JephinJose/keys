import type { KeysApp } from '../app';
import { DEFAULT_ORGAN, DEFAULT_SOUND, createLayer, createOrgan, createSetup, searchSounds, soundKey, soundName } from '../presets/expanded';
import { familyOfTone, type Family } from '../presets/family';
import { MODE, newId, type Preset, type PresetValues } from '../presets/preset';
import { ALL_TONES, toneName } from '../protocol/tones';
import { useChanges, useJob } from './hooks';

const own = (category: number, index: number): { name: string; values: PresetValues } =>
  ({ name: toneName({ category, index }), values: { keyboardMode: MODE.single, tone: { category, index } } });
/** The FP-30's own sounds, so they need no cable and no hidden-sound tricks. */
export const starters = [own(0, 0), own(0, 1), own(1, 0), own(1, 1), own(2, 3), own(2, 4), own(2, 5), own(2, 6)];

/** The usual sound, or the next one that has no pad yet. Pads with the same name are hard to tell apart. */
export function addFor({ library }: KeysApp, family: Family): Preset {
  const taken = (name: string) => library.presets.some((p) => p.name === name);
  if (family === 'organ') {
    const organs = [DEFAULT_ORGAN, ...searchSounds('', (s) => s.category === 'Organ').map(soundKey)];
    const sound = organs.find((key) => !taken(soundName(key))) ?? DEFAULT_ORGAN;
    return library.add(soundName(sound), {}, createOrgan(newId(), sound));
  }
  const tone = ALL_TONES.find((t) => familyOfTone(t) === 'piano' && !taken(toneName(t))) ?? { category: 0, index: 0 };
  const { name, values } = own(tone.category, tone.index);
  return library.add(name, values);
}

export function NewPreset({ app, edit, done }: { app: KeysApp; edit: (id: string, isNew: boolean) => void; done: () => void }) {
  const { library } = app;
  const { session, recaller, player } = app.rig;
  useChanges(session.onChange, player.onChange);
  const { busy, error, run } = useJob();
  const ready = session.snapshot.status === 'ready' && !player.playing;
  const option = (title: string, text: string, make: () => Preset) => (
    <button type="button" class="option" onClick={() => edit(make().id, true)}><strong>{title}</strong><small>{text}</small></button>
  );
  return (
    <main>
      <h1>New preset</h1>
      <button type="button" class="option main" disabled={!ready || busy} onClick={() => run(async () => {
        const values = await recaller.capture();
        if (!values) throw new Error('The piano did not answer. Nothing was saved. Try again.');
        edit(library.add(values.tone ? toneName(values.tone) : 'New preset', values).id, true);
      })}>
        <strong>Save what's on the piano now</strong>
        <small>{player.playing ? 'Not while a hidden sound plays' : ready ? 'Everything you set with its buttons' : 'Connect the piano first'}</small>
      </button>
      {error && <p role="alert">{error}</p>}
      <div class="options">
        {option('Piano', "The FP-30's own pianos, e-pianos and other sounds", () => addFor(app, 'piano'))}
        {option('Organ', '28 hidden organs, with a rotary speaker you can speed up', () => addFor(app, 'organ'))}
        {option('Electric piano', 'Hidden Wurlitzers, tine pianos and more', () =>
          library.add(soundName(DEFAULT_SOUND), {}, createSetup([createLayer(newId(), DEFAULT_SOUND)])))}
        {option('Empty', 'Changes only what you choose, such as the transpose', () => library.add('New preset', {}))}
      </div>
      <button type="button" class="plain" onClick={() => { starters.forEach((s) => library.add(s.name, s.values)); done(); }}>
        Add four pianos and four organs
      </button>
      <p class="hint">Hidden sounds are inside the FP-30, but its own buttons can't reach them. They play through this device, so a USB cable is best.</p>
    </main>
  );
}
