import type { KeysApp } from '../app';
import { SoundList, type SoundChoice } from './SoundList';

/** Takes the place of the settings, beside the layouts and keys, so choosing and shaping happen on one page. */
export function SoundPicker({ app, selected, live, builtIn, pick, leave, close, slots = [] }: {
  /** Which sound a tap sets, when there are two. */
  slots?: { label: string; on: boolean; choose: () => void }[];
  app: KeysApp;
  selected: SoundChoice | null;
  /** The preset is playing, so a tap can be heard at once. */
  live: boolean;
  builtIn?: boolean;
  pick: (choice: SoundChoice) => void;
  /** Offered where a preset may keep whatever sound the piano has. */
  leave?: () => void;
  close: () => void;
}) {
  return (
    <div class="picker" role="dialog" aria-label="Choose a sound">
      <div class="picker-top">
        {slots.length > 0 && (
          <div class="slots" role="group" aria-label="Which sound">
            {slots.map((s) => <button type="button" key={s.label} aria-pressed={s.on} onClick={s.choose}>{s.label}</button>)}
          </div>
        )}
        <p class="hint">{live ? 'Tap a sound and play the piano.' : 'To hear sounds while you choose, connect the piano and tap Hear it.'}</p>
        <button type="button" class="small done" onClick={close}>Settings</button>
      </div>
      <SoundList app={app} selected={selected} builtIn={builtIn} pick={pick} />
      {leave && <button type="button" class="plain" aria-pressed={!selected} onClick={leave}>Leave the sound as is</button>}
    </div>
  );
}
