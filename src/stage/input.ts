import type { Bytes } from '../protocol/bytes';
import { CC } from '../protocol/channel';
import type { MidiTrigger, Settings, StepAction } from '../settings';

/** Pedals bounce, and one extra step on stage is a wrong sound. */
const BOUNCE_MS = 150;

export const keyId = (event: Pick<KeyboardEvent, 'key' | 'code'>): string =>
  event.key === ' ' ? 'Space' : !event.key || event.key === 'Unidentified' ? event.code : event.key;

export const actionFor = (keys: Settings['pedalKeys'], key: string): StepAction | null =>
  keys.next.includes(key) ? 'next' : keys.previous.includes(key) ? 'previous' : null;

/** Lets one step through, then ignores repeats for a moment. */
export class Debounce {
  private last = -Infinity;

  pass(): boolean {
    const now = performance.now();
    if (now - this.last < BOUNCE_MS) return false;
    this.last = now;
    return true;
  }
}

/** Whether this message comes from the key or pedal that was chosen as the trigger. */
export const isTrigger = (trigger: MidiTrigger, msg: Bytes): boolean => {
  const kind = msg[0] & 0xf0;
  if (trigger.type === 'soft-pedal') return kind === 0xb0 && msg[1] === CC.soft;
  return trigger.type === 'note' && kind === 0x90 && msg[1] === trigger.note;
};

/** Watches the piano for the chosen key or soft pedal. */
export class TriggerDetector {
  private pedalDown = false;

  /** True when this message should step to the next preset. */
  fires(trigger: MidiTrigger, msg: Bytes): boolean {
    const kind = msg[0] & 0xf0;
    if (kind === 0xb0 && msg[1] === CC.soft) {
      const down = msg[2] >= 64;
      const pressed = down && !this.pedalDown;
      this.pedalDown = down;
      return pressed && trigger.type === 'soft-pedal';
    }
    return trigger.type === 'note' && isTrigger(trigger, msg) && msg[2] > 0;
  }
}
