import { useEffect } from 'preact/hooks';
import type { KeysApp } from '../app';
import { HomeIcon } from './icons';
import { SoundList, type SoundChoice } from './SoundList';

/** Covers the editor, so the place in the form is still there afterwards. */
export function SoundPicker({ app, selected, live, builtIn, pick, leave, close, home }: {
  app: KeysApp;
  selected: SoundChoice | null;
  /** The preset is playing, so a tap can be heard at once. */
  live: boolean;
  builtIn?: boolean;
  pick: (choice: SoundChoice) => void;
  /** Offered where a preset may keep whatever sound the piano has. */
  leave?: () => void;
  close: () => void;
  home: () => void;
}) {
  useEffect(() => {
    const before = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => { document.body.style.overflow = before; };
  }, []);
  return (
    <div class="picker" role="dialog" aria-label="Choose a sound">
      <div class="picker-top">
        <p class="hint">{live ? 'Tap a sound and play the piano.' : 'To hear sounds while you choose, connect the piano and tap Hear it.'}</p>
        <button type="button" class="small home-key" onClick={home}><HomeIcon />Home</button>
        <button type="button" class="small" onClick={close}>Done</button>
      </div>
      <SoundList app={app} selected={selected} builtIn={builtIn} pick={pick} />
      {leave && <button type="button" class="plain" aria-pressed={!selected} onClick={leave}>Leave the sound as is</button>}
    </div>
  );
}
