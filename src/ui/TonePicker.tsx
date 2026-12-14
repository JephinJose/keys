import { familyOfTone } from '../presets/family';
import { ALL_TONES, toneName, type Tone } from '../protocol/tones';
import { Picker } from './Picker';

const GROUPS: [title: string, tones: Tone[]][] = [
  ['Piano', ALL_TONES.filter((t) => t.category === 0)],
  ['E-piano and clav', ALL_TONES.filter((t) => t.category === 1 && familyOfTone(t) === 'piano')],
  ['Organ', ALL_TONES.filter((t) => familyOfTone(t) === 'organ')],
  ['Other', ALL_TONES.filter((t) => familyOfTone(t) === 'other')],
];

/** The FP-30's own sounds, all on one page. */
export function TonePicker({ selected, live, pick, close }: {
  selected: Tone | undefined;
  live: boolean;
  pick: (tone: Tone | undefined) => void;
  close: () => void;
}) {
  return (
    <Picker live={live} close={close}>
      {GROUPS.map(([title, tones]) => (
        <section key={title}>
          <h2>{title}</h2>
          <div class="tiles">
            {tones.map((t) => (
              <button type="button" key={toneName(t)} onClick={() => pick(t)}
                aria-pressed={selected?.category === t.category && selected.index === t.index}>{toneName(t)}</button>
            ))}
          </div>
        </section>
      ))}
      <section>
        <button type="button" class="plain" aria-pressed={!selected} onClick={() => pick(undefined)}>Leave as is</button>
        <p class="hint">Then this preset doesn't change the sound.</p>
      </section>
    </Picker>
  );
}
