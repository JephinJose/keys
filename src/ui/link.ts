import type { KeysApp } from '../app';
import type { Transport } from '../transport/types';

export type LinkType = 'USB' | 'Bluetooth' | 'demo' | 'MIDI';

/** How the piano is connected. "MIDI" when the name of the port does not tell. */
export const linkType = ({ kind, name }: Pick<Transport, 'kind' | 'name'>): LinkType =>
  kind === 'demo' ? 'demo'
  : kind === 'web-bluetooth' || /bluetooth|\bBLE\b|^fp-?\s?30/i.test(name ?? '') ? 'Bluetooth' // over Bluetooth it goes by its model name
  : /digital piano|usb/i.test(name ?? '') ? 'USB' // the FP-30's own USB name
  : 'MIDI';

/** Hidden sounds send every note to this device and back, which only a cable does quickly enough. */
export const hiddenReady = ({ rig, settings }: KeysApp): boolean =>
  rig.session.snapshot.status === 'ready' && (linkType(rig.transport) !== 'Bluetooth' || settings.values.hiddenAnyway);
