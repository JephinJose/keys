import type { KeysGuard } from '../piano/keysGuard';
import { applyAndVerify, sameValue } from '../piano/recall';
import type { PianoSession } from '../piano/session';
import { INIT_AREAS } from '../protocol/params';
import { Listeners } from '../util/listeners';
import { PRESET_FIELDS, captureValues, valuesToSend, type Preset, type PresetField, type PresetValues } from './preset';

export interface Recall {
  presetId: string;
  /** 'verified' only when the piano confirmed every setting. */
  status: 'sending' | 'verified' | 'partial' | 'failed';
  failed: PresetField[];
  count: number;
  ms: number;
}

const fieldsOf = (values: PresetValues): PresetField[] => PRESET_FIELDS.filter((f) => values[f] !== undefined);

/** Moves presets between the app and the piano. The latest recall always wins. */
export class Recaller {
  private readonly changes = new Listeners<Recall | null>();
  readonly onChange = this.changes.add;
  /** The most recent recall on this link. */
  last: Recall | null = null;
  private sent: PresetValues = {};
  private running: { abort: AbortController; values: PresetValues } | null = null;

  constructor(private readonly session: PianoSession, private readonly guard: KeysGuard) {}

  /** Resolves with the outcome, or null when a newer recall took over. */
  async recall(preset: Preset): Promise<Recall | null> {
    const own = valuesToSend(preset.values);
    // Stepping quickly through presets must end the same way as stepping slowly, so
    // take along what the interrupted one would have set.
    const values = { ...this.running?.values, ...own };
    this.running?.abort.abort();
    const run = (this.running = { abort: new AbortController(), values });
    this.guard.release();
    this.sent = own;
    const fields = fieldsOf(own);
    this.set({ presetId: preset.id, status: 'sending', failed: [], count: fields.length, ms: 0 });

    const result = await applyAndVerify(this.session, values, { signal: run.abort.signal });
    if (this.running !== run) return null;
    this.running = null;
    const failed = fields.filter((f) => result.failed.includes(f));
    const status = failed.length === 0 ? 'verified' : failed.length < fields.length ? 'partial' : 'failed';
    const recall: Recall = {
      presetId: preset.id,
      // A preset with nothing to send still needs a piano to be "applied" to.
      status: this.session.snapshot.status === 'ready' || status !== 'verified' ? status : 'failed',
      failed, count: fields.length, ms: result.ms,
    };
    this.set(recall);
    return recall;
  }

  /** Settings that moved on the piano since the last verified recall. */
  changedSince(): PresetField[] {
    if (this.last?.status !== 'verified') return [];
    const live = this.session.state.values;
    return fieldsOf(this.sent).filter((f) => live[f] !== undefined && !sameValue(live[f], this.sent[f]));
  }

  /** Read the piano's current set-up. Null if it does not answer. */
  async capture(previous?: PresetValues): Promise<PresetValues | null> {
    for (const { address, size } of INIT_AREAS.slice(0, 2)) {
      // One retry: a single lost reply should not cost the user a tap.
      if (!(await this.session.read(address, size)) && !(await this.session.read(address, size))) return null;
    }
    return captureValues(this.session.state.values, previous);
  }

  private set(recall: Recall): void {
    this.last = recall;
    this.changes.emit(recall);
  }
}
