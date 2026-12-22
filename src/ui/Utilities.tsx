import type { ComponentChildren } from 'preact';
import { updates } from '../update';
import { useChanges } from './hooks';
import { SettingsIcon, SongsIcon } from './icons';

/** What is not needed while playing the presets: the songs on the stick, and the settings. */
export function Utilities({ openSongs, openSettings, openMultiSplit, openTouchTone }: {
  openSongs: () => void;
  openSettings: () => void;
  openMultiSplit: () => void;
  openTouchTone: () => void;
}) {
  useChanges(updates.onChange);
  const tile = (name: string, about: string, icon: ComponentChildren, open: () => void) => (
    <button type="button" class="utility" aria-label={name} onClick={open}>{icon}<strong>{name}</strong><small>{about}</small></button>
  );
  const experiment = (name: string, about: string, open: () => void) => (
    <button type="button" class="ms-tile" aria-label={name} onClick={open}><strong>{name}</strong><small>{about}<i>Experimental</i></small></button>
  );
  return (
    <main class="utilities">
      <h1 class="sr-only">Utilities</h1>
      {tile('Songs', 'Play songs from a USB stick', <SongsIcon />, openSongs)}
      {tile('Settings', updates.available ? 'A new version is ready' : 'Connection, practice and help', <SettingsIcon />, openSettings)}
      {experiment('Multi-split', 'Several sounds across the keyboard', openMultiSplit)}
      {experiment('Touch tone', 'The sound follows how hard you play', openTouchTone)}
    </main>
  );
}
