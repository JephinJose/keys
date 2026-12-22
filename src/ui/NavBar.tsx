import type { ComponentChildren } from 'preact';
import { HomeIcon, ListIcon, NewIcon, RecordIcon, SettingsIcon, SongsIcon } from './icons';

export type Place = 'main' | 'new' | 'presets' | 'record' | 'songs' | 'settings';

/** Always in the same spot, within reach of a thumb. */
export function NavBar({ place, go }: { place: Place | null; go: (place: Place) => void }) {
  const item = (to: Place, label: string, icon: ComponentChildren) => (
    <button type="button" aria-current={place === to ? 'page' : undefined} onClick={() => go(to)}>{icon}<span>{label}</span></button>
  );
  return (
    <nav class="nav" aria-label="Main">
      {item('main', 'Home', <HomeIcon />)}
      {item('new', 'Tone', <NewIcon />)}
      {item('presets', 'Presets', <ListIcon />)}
      {item('record', 'Record', <RecordIcon />)}
      {item('songs', 'Songs', <SongsIcon />)}
      {item('settings', 'Settings', <SettingsIcon />)}
    </nav>
  );
}
