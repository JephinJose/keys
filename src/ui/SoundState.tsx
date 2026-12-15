import type { SoundStatus } from '../stage/stage';
import { fieldList } from './labels';

/** What the piano really does with the preset, in one line. The same words on every screen. */
export function SoundState({ status, hidden }: { status: SoundStatus; hidden: boolean }) {
  switch (status.kind) {
    case 'sending': return <p class="sound">Sending</p>;
    case 'applied': return <p class="sound good">{hidden ? '✓ Playing' : '✓ On piano'}</p>;
    case 'differs': return <p class="sound warn" title={fieldList(status.fields)}>Changed on piano</p>;
    case 'partial': return <p class="sound warn" title={fieldList(status.fields)}>Partly sent</p>;
    case 'failed': return <p class="sound bad">✕ Not sent</p>;
    case 'released': return <p class="sound warn">Piano's own sound</p>;
    case 'offline': return <p class="sound bad">{status.willSend ? 'Sends on reconnect' : 'Offline'}</p>;
  }
}
/** Sending again can help. */
export const canResend = ({ kind }: SoundStatus): boolean => ['differs', 'partial', 'failed', 'released'].includes(kind);
