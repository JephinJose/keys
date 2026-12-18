import { Listeners } from './util/listeners';
import { localStore, type KeyValueStore } from './util/storage';

const KEY = 'keys.settings';

export type StepAction = 'next' | 'previous';
/** A piano key or pedal that steps to the next preset. */
export type MidiTrigger = { type: 'off' } | { type: 'soft-pedal' } | { type: 'note'; note: number };

export interface Settings {
  pedalKeys: Record<StepAction, string[]>;
  trigger: MidiTrigger;
  introSeen: boolean;
  /** Offer the hidden sounds without a cable too. */
  hiddenAnyway: boolean;
}

const DEFAULT_PEDAL_KEYS: Settings['pedalKeys'] = {
  next: ['ArrowRight', 'ArrowDown', 'PageDown', 'Space'],
  previous: ['ArrowLeft', 'ArrowUp', 'PageUp'],
};

const defaults = (): Settings => ({
  pedalKeys: structuredClone(DEFAULT_PEDAL_KEYS), trigger: { type: 'off' }, introSeen: false, hiddenAnyway: false,
});

/** Preferences of this device. Not part of the backup: another device has other pedals. */
export class SettingsStore {
  private readonly changes = new Listeners<void>();
  readonly onChange = this.changes.add;
  values: Settings;

  constructor(private readonly store: KeyValueStore = localStore) {
    this.values = parse(store.get(KEY));
  }

  set(patch: Partial<Settings>): void {
    this.values = { ...this.values, ...patch };
    this.store.set(KEY, JSON.stringify(this.values));
    this.changes.emit();
  }
}

function parse(json: string | null): Settings {
  const base = defaults();
  try {
    const raw = JSON.parse(json ?? '{}');
    const strings = (v: unknown, fallback: string[]) =>
      Array.isArray(v) ? v.filter((k): k is string => typeof k === 'string') : fallback;
    const { trigger } = raw;
    const validNote = trigger?.type === 'note' && Number.isInteger(trigger.note) && trigger.note >= 0 && trigger.note <= 127;
    return {
      pedalKeys: {
        next: strings(raw.pedalKeys?.next, base.pedalKeys.next),
        previous: strings(raw.pedalKeys?.previous, base.pedalKeys.previous),
      },
      trigger: validNote ? { type: 'note', note: trigger.note } : trigger?.type === 'soft-pedal' ? { type: 'soft-pedal' } : base.trigger,
      introSeen: raw.introSeen === true,
      hiddenAnyway: raw.hiddenAnyway === true,
    };
  } catch {
    return base;
  }
}
