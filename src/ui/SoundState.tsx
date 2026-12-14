import type { SoundStatus } from '../stage/stage';
import { fieldList } from './labels';

/** What the piano really does with the preset, in one line. The same words on every screen. */
export function SoundState({ status, hidden }: { status: SoundStatus; hidden: boolean }) {
  switch (status.kind) {
    case 'sending': return <p class="sound">Sending</p>;
    case 'applied': return <p class="sound good">{hidden ? '✓ Playing' : '✓ On the piano'}</p>;
    case 'differs': return <p class="sound warn">Changed on the piano: {fieldList(status.fields)}</p>;
    case 'partial': return <p class="sound warn">Partly applied. Not changed: {fieldList(status.fields)}</p>;
    case 'failed': return <p class="sound bad">✕ Not applied</p>;
    case 'released': return <p class="sound warn">Hidden sound is off. The piano plays its own sound.</p>;
    case 'offline': return <p class="sound bad">{status.willSend ? 'Waiting. Goes out when the piano is back.' : 'Piano not connected'}</p>;
  }
}
/** Sending again can help. */
export const canResend = ({ kind }: SoundStatus): boolean => ['differs', 'partial', 'failed', 'released'].includes(kind);
