import type { ExpandedPlayer } from '../piano/expandedPlayer';
import type { KeysGuard } from '../piano/keysGuard';
import type { KeyTracker } from '../piano/keyTracker';
import { applyAndVerify, sameValue } from '../piano/recall';
import type { PianoSession } from '../piano/session';
import { INIT_AREAS, PARAMS } from '../protocol/params';
import { buildDt1 } from '../protocol/sysex';
import { DARK_TONE, isDarkTone, isKnownTone, type Tone } from '../protocol/tones';
import { Listeners } from '../util/listeners';
import { GRAND, PRESET_FIELDS, captureValues, valuesToSend, type Outgoing, type PresetField, type PresetValues } from './preset';

export interface Recall {
  presetId: string;
  /**
   * 'verified' only when the piano confirmed every setting. For a hidden-sound
   * preset: the piano answered after taking all sounds, and the keys play them.
   * The sounds themselves cannot be read back.
   */
  status: 'sending' | 'verified' | 'partial' | 'failed';
  failed: PresetField[];
  count: number;
  ms: number;
  expanded: boolean;
}

/** How long a held chord may delay the switch to hidden sounds. */
const KEYS_UP_MS = 2000;

const fieldsOf = (values: PresetValues): PresetField[] => PRESET_FIELDS.filter((f) => values[f] !== undefined);

interface Run {
  abort: AbortController;
  values: PresetValues;
  /** Settings this run or an interrupted one may have changed, whatever the piano last reported. */
  inFlight: PresetField[];
}

/** Moves presets between the app and the piano. The latest recall always wins. */
export class Recaller {
  private readonly changes = new Listeners<Recall | null>();
  readonly onChange = this.changes.add;
  /** The most recent recall on this link. */
  last: Recall | null = null;
  private sent: PresetValues = {};
  private running: Run | null = null;
  /** The player's tone, while the tone buttons are dark for hidden sounds. */
  private lit: Tone | null = null;

  constructor(
    private readonly session: PianoSession,
    private readonly guard: KeysGuard,
    private readonly keys: KeyTracker,
    private readonly player: ExpandedPlayer,
  ) {
    player.onChange(() => this.changes.emit(this.last));
    // Whenever the keys go back to the piano, so does its tone. A recall that is
    // under way sets a tone itself, so this waits until the release is over.
    guard.onChange((active) => { if (!active) queueMicrotask(() => void this.relight()); });
    session.onChange((s) => { if (s.status === 'ready') queueMicrotask(() => void this.relight()); });
  }

  /** The hidden-sound preset under the player's fingers, if any. */
  get playingId(): string | null {
    return this.player.playing && this.last?.expanded ? this.last.presetId : null;
  }

  /** Resolves with the outcome, or null when a newer recall took over. */
  async recall(preset: Outgoing, { onlyChanges = false } = {}): Promise<Recall | null> {
    const own = valuesToSend(preset);
    // Stepping quickly through presets must end the same way as stepping slowly, so
    // take along what the interrupted one would have set.
    const { values: interrupted = {}, inFlight = [] } = this.running ?? {};
    const values = { ...interrupted, ...own };
    this.running?.abort.abort();
    const run: Run = (this.running = { abort: new AbortController(), values, inFlight });
    const started = performance.now();
    this.sent = own;
    const fields = fieldsOf(own);
    const base = { presetId: preset.id, count: fields.length, expanded: preset.expanded !== null };
    this.set({ ...base, status: 'sending', failed: [], ms: 0 });

    const outcome = preset.expanded ? await this.sendExpanded(preset, run) : await this.sendPanel(onlyChanges ? this.changesIn(run) : values, fields, run);
    if (this.running !== run) return null;
    this.running = null;
    const recall: Recall = { ...base, ...outcome, ms: performance.now() - started };
    this.set(recall);
    void this.relight(); // a hidden preset that did not start leaves the keys to the piano
    return recall;
  }

  /** The settings the piano does not have yet. */
  private changesIn(run: Run): PresetValues {
    const { values, inFlight } = run;
    const live = this.session.state.values;
    return Object.fromEntries(
      fieldsOf(values).filter((f) => inFlight.includes(f) || !sameValue(live[f], values[f])).map((f) => [f, values[f]]),
    );
  }

  private send(values: PresetValues, run: Run): ReturnType<typeof applyAndVerify> {
    run.inFlight = [...new Set([...run.inFlight, ...fieldsOf(values)])];
    return applyAndVerify(this.session, values, { signal: run.abort.signal });
  }

  private async sendPanel(values: PresetValues, fields: PresetField[], run: Run): Promise<Pick<Recall, 'status' | 'failed'>> {
    this.guard.release();
    // A preset that leaves the tone as is still needs one the buttons can show.
    if (values.tone === undefined && this.dark) values = { ...values, tone: this.litTone() };
    const result = await this.send(values, run);
    const failed = fields.filter((f) => result.failed.includes(f));
    if (failed.length > 0) return { status: failed.length < fields.length ? 'partial' : 'failed', failed };
    // A preset with nothing to send still needs a piano to be "applied" to.
    return { status: this.session.snapshot.status === 'ready' ? 'verified' : 'failed', failed };
  }

  private async sendExpanded(preset: Outgoing, run: Run): Promise<Pick<Recall, 'status' | 'failed'>> {
    const { signal } = run.abort;
    const deadline = performance.now() + KEYS_UP_MS;
    if (!this.player.playing) {
      // The piano may never notice a key let go after Local Control goes off, so let
      // the old sound finish first. A pedal needs no wait: the player lets it go later.
      await this.keys.waitKeysUp(KEYS_UP_MS, signal);
    }
    // Usually right already, which keeps the change between two hidden presets quick.
    const result = await this.send(this.changesIn(run), run);
    // The panel settings of a twin only matter once the keys go back.
    const failed = fieldsOf(valuesToSend({ ...preset, twin: false })).filter((f) => result.failed.includes(f));
    if (signal.aborted) return { status: 'failed', failed };
    if (failed.length > 0) {
      // Never take the keys away when the piano is not in the right state.
      this.guard.release();
      return { status: 'failed', failed };
    }
    // Before the keys are taken, so the dark tone cannot touch the sounds the app sets up.
    // A twin is one of the piano's own sounds, so its button stays lit.
    if (!preset.twin) await this.darken();
    if (signal.aborted) return { status: 'failed', failed: [] };
    const started = await this.player.start(preset.expanded!, signal, deadline, preset.values.transpose);
    // An answer now means everything sent before it has arrived too.
    const ask = async () => (await this.session.readParam('keyboardMode')) !== null;
    const answered = started && ((await ask()) || (await ask()));
    if (!started && !signal.aborted) this.guard.release();
    return { status: answered && this.player.playing ? 'verified' : 'failed', failed: [] };
  }

  /** Edits to the preset that is on the piano are heard at once. */
  refresh(preset: Outgoing): void {
    if (this.last?.presetId !== preset.id || this.session.snapshot.status !== 'ready') return;
    if (!preset.expanded) {
      void this.recall(preset, { onlyChanges: true });
      return;
    }
    if (this.running) void this.recall(preset);
    else if (!this.player.playing) return;
    else if (!this.player.update(preset.expanded, preset.values.transpose ?? 0)) void this.recall(preset);
    else if (preset.twin) this.sendEdits(valuesToSend(preset));
  }

  /** Volume, tuning and the like belong to the piano, also while a twin plays. */
  private sendEdits(values: PresetValues): void {
    const live = this.session.state.values;
    // Compared with what was sent as well: the piano may not have answered to the last edit yet.
    const edits = fieldsOf(values).filter((f) => !sameValue(live[f], values[f]) || !sameValue(this.sent[f], values[f]));
    this.sent = values;
    // No second try: by then there may be a newer edit.
    if (edits.length > 0) void applyAndVerify(this.session, Object.fromEntries(edits.map((f) => [f, values[f]])), { retries: 0 });
  }

  /** The piano has the tone that lights no button. */
  private get dark(): boolean {
    return isDarkTone(this.session.state.values.tone);
  }

  /** The tone to light up again: the player's own, or the first grand when it was forgotten. */
  private litTone(): Tone {
    const tone = this.lit ?? GRAND.values.tone!;
    this.lit = null;
    return tone;
  }

  /** Turns the tone buttons off while hidden sounds play, and remembers the player's tone. */
  private async darken(): Promise<void> {
    if (this.dark) return;
    const { tone } = this.session.state.values;
    if (tone && isKnownTone(tone)) this.lit = tone;
    const { address, length } = PARAMS.tone;
    if (await this.session.queue.send(buildDt1(address, [DARK_TONE.category, 0, DARK_TONE.index]))) await this.session.read(address, length);
  }

  /** The keys are the piano's again: so is its tone, and the light of its button. */
  private async relight(): Promise<void> {
    if (!this.dark || this.running || this.guard.active || this.session.snapshot.status !== 'ready') return;
    await this.session.writeParam('tone', this.litTone());
  }

  /** Give the keys back to the piano, also when hidden sounds were only just being prepared. */
  letGo(): void {
    if (this.running && this.last?.expanded) {
      this.running.abort.abort();
      this.running = null;
      this.set({ ...this.last, status: 'failed' });
    }
    this.guard.release();
  }

  /** Settings that moved on the piano since the last verified recall. */
  changedSince(): PresetField[] {
    if (this.last?.status !== 'verified' || this.last.expanded) return [];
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
