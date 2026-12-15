import type { KeysApp } from '../app';
import { SoundList, type SoundChoice } from './SoundList';

/** The right half of the Tone page while choosing: a tap sets the sound picked on the left. */
export function SoundPicker({ app, selected, builtIn, pick }: {
  app: KeysApp;
  selected: SoundChoice | null;
  /** The preset is playing, so a tap can be heard at once. */
  live?: boolean;
  builtIn?: boolean;
  pick: (choice: SoundChoice) => void;
  /** Offered where a preset may keep whatever sound the piano has. */
}) {
  return (
    <div class="picker" role="dialog" aria-label="Choose a sound">
      <SoundList app={app} selected={selected} builtIn={builtIn} pick={pick} />
    </div>
  );
}
