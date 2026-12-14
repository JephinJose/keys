import type { ComponentChildren } from 'preact';
import { ListIcon, NewIcon, PlayIcon, SettingsIcon, StageIcon } from './icons';

export type Place = 'main' | 'new' | 'setlists' | 'settings';

/** Always in the same spot, within reach of a thumb. */
export function NavBar({ place, go, stage }: { place: Place | null; go: (place: Place) => void; stage: () => void }) {
  const item = (to: Place, label: string, icon: ComponentChildren) => (
    <button type="button" aria-current={place === to ? 'page' : undefined} onClick={() => go(to)}>{icon}<span>{label}</span></button>
  );
  return (
    <nav class="nav" aria-label="Main">
      {item('main', 'Play', <PlayIcon />)}
      {item('new', 'New', <NewIcon />)}
      {item('setlists', 'Setlists', <ListIcon />)}
      <button type="button" onClick={stage}><StageIcon /><span>Stage</span></button>
      {item('settings', 'Settings', <SettingsIcon />)}
    </nav>
  );
}
