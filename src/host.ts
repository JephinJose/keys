/** Where Keys is running, and what that browser can do. Everything is feature-detected. */

interface MidiWebApi {
  openBluetoothMIDI?: () => unknown;
  bluetoothMIDIAvailable?: boolean;
}
declare global {
  interface Window {
    midiweb?: MidiWebApi;
  }
}

export type HostKind = 'midiweb' | 'bluefy' | 'ios-unsupported' | 'browser' | 'unsupported';

export interface Host {
  kind: HostKind;
  label: string;
  webMidi: boolean;
  webBluetooth: boolean;
}

/** iPadOS calls itself a Mac; only the touch points give it away. */
export const isIos = ({ navigator: nav }: Window = window): boolean =>
  /iPhone|iPad|iPod/.test(nav.userAgent) || (/Macintosh/.test(nav.userAgent) && nav.maxTouchPoints > 1);

export function detectHost(win: Window = window): Host {
  const nav = win.navigator;
  const webMidi = typeof nav.requestMIDIAccess === 'function';
  const webBluetooth = 'bluetooth' in nav && !!nav.bluetooth;
  const ios = isIos(win);
  const bluefy = webBluetooth && 'setScreenDimEnabled' in nav.bluetooth;
  const is = (kind: HostKind, label: string): Host => ({ kind, label, webMidi, webBluetooth });

  if (win.midiweb || (ios && webMidi)) return is('midiweb', 'MIDIWeb Browser');
  if (bluefy || (ios && webBluetooth)) return is('bluefy', 'Bluefy');
  if (ios) return is('ios-unsupported', 'iOS browser without MIDI');
  if (webMidi || webBluetooth) return is('browser', 'Desktop or Android browser');
  return is('unsupported', 'Browser without MIDI');
}

export const canPairInApp = (win: Window = window): boolean =>
  typeof win.midiweb?.openBluetoothMIDI === 'function' && win.midiweb.bluetoothMIDIAvailable !== false;

/** Opens iOS's Bluetooth MIDI sheet. Must run directly inside a tap handler. */
export function openPairingSheet(win: Window = window): boolean {
  try {
    return win.midiweb?.openBluetoothMIDI?.() === true;
  } catch (error) {
    console.warn('Could not open the Bluetooth sheet', error);
    return false;
  }
}

export const midiWebLink = (url: string): string =>
  `midiweb://open-url?url=${encodeURIComponent(url)}&fullscreen=1`;
