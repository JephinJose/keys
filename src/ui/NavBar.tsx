import type { ComponentChildren } from 'preact';
import { HomeIcon, ListIcon, NewIcon, SettingsIcon, StageIcon } from './icons';

export type Place = 'main' | 'new' | 'presets' | 'settings';

/** Always in the same spot, within reach of a thumb. */
export function NavBar({ place, go, stage }: { place: Place | 'stage' | null; go: (place: Place) => void; stage: () => void }) {
  const item = (to: Place, label: string, icon: ComponentChildren) => (
    <button type="button" aria-current={place === to ? 'page' : undefined} onClick={() => go(to)}>{icon}<span>{label}</span></button>
  );
  return (
    <nav class="nav" aria-label="Main">
      {item('main', 'Home', <HomeIcon />)}
      {item('new', 'Tone', <NewIcon />)}
      {item('presets', 'Presets', <ListIcon />)}
      <button type="button" aria-current={place === 'stage' ? 'page' : undefined} onClick={stage}><StageIcon /><span>Stage</span></button>
      {item('settings', 'Settings', <SettingsIcon />)}
    </nav>
  );
}
