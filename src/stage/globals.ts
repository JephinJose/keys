import type { KeysApp, Rig } from '../app';
import { PARAMS, buildParamWrite, decodeParam, type ParamName } from '../protocol/params';
import { parseRoland } from '../protocol/sysex';
import { Listeners } from '../util/listeners';

const { min: LOW, max: HIGH } = PARAMS.transpose;
/** Pause after the last change before asking the piano what it made of it. */
const CHECK_MS = 400;

type Global = 'masterVolume' | 'transposeWrite' | 'brilliance' | 'ambience' | 'metronomeTempoWrite' | 'metronomeBeat';

/**
 * Settings of the whole keyboard, whichever preset is up: transpose and volume.
 * A preset only has a transpose of its own when the player asked for that.
 */
export class Globals {
  private readonly changes = new Listeners<void>();
  readonly onChange = this.changes.add;
  /** For every preset without a transpose of its own. */
  private shared = 0;
  /** The piano has told us its transpose since the app started. */
  private known = false;
  /** What the piano last said. Only a change is news: it may not do what we asked. */
  private reported: number | undefined;
  /** Values on their way to the piano, shown until it has answered. */
  private readonly wanted = new Map<Global, number>();
  private readonly sending = new Set<Global>();
  private readonly checks = new Map<Global, ReturnType<typeof setTimeout>>();

  constructor(private readonly app: KeysApp) {
    this.follow(app.rig);
    app.onRigChange((rig) => {
      this.settle();
      this.follow(rig);
    });
  }

  get sharedTranspose(): number {
    return this.shared;
  }

  /** Transpose is always the keyboard's: a transpose saved in an older preset is ignored. */
  get ownTranspose(): boolean {
    return false;
  }

  get transpose(): number {
    return this.shared;
  }

  setTranspose(value: number): void {
    const next = Math.max(LOW, Math.min(HIGH, value));
    if (this.ownTranspose) return this.app.stage.tweak({ values: { transpose: next } });
    this.setShared(next);
  }

  /** Also while a preset with its own transpose is up: the editor offers both. */
  setShared(value: number): void {
    this.shared = Math.max(LOW, Math.min(HIGH, value));
    this.changes.emit();
    if (this.ownTranspose || this.app.stage.refresh()) return;
    if (!this.app.rig.player.playing) this.write('transposeWrite', this.shared);
  }

  /** What the piano has, or is about to have. */
  value(name: 'masterVolume' | 'brilliance' | 'ambience'): number | undefined {
    return this.wanted.get(name) ?? this.app.rig.session.state.values[name];
  }

  /** Straight to the piano, whatever preset is up. A quick slide sends only the latest value. */
  set(name: 'masterVolume' | 'brilliance' | 'ambience', value: number): void {
    const { min, max } = PARAMS[name];
    this.write(name, Math.max(min, Math.min(max, value)));
    if (name !== 'masterVolume' && !this.app.stage.selected && this.app.rig.player.playing) this.app.stage.refresh();
  }

  /** The metronome is the keyboard's, like transpose: tempo and beats per bar. */
  get tempo(): number | undefined {
    return this.wanted.get('metronomeTempoWrite') ?? this.app.rig.session.state.values.metronomeTempo;
  }

  get beat(): number | undefined {
    return this.wanted.get('metronomeBeat') ?? this.app.rig.session.state.values.metronomeBeat;
  }

  setTempo(value: number): void {
    const { min, max } = PARAMS.metronomeTempoWrite;
    this.write('metronomeTempoWrite', Math.max(min, Math.min(max, value)));
  }

  setBeat(value: number): void {
    this.write('metronomeBeat', value);
  }

  /** The player took the keys back, and the piano has no transpose of its own to offer. */
  forget(): void {
    this.shared = 0;
    this.changes.emit();
  }

  private write(name: Global, value: number): void {
    const { session } = this.app.rig;
    if (session.snapshot.status !== 'ready') return;
    this.wanted.set(name, value);
    this.changes.emit();
    void this.pump(name);
  }

  private async pump(name: Global): Promise<void> {
    if (this.sending.has(name)) return;
    this.sending.add(name);
    const { session } = this.app.rig;
    clearTimeout(this.checks.get(name));
    let sent: number | undefined;
    while (this.wanted.has(name) && this.wanted.get(name) !== sent) {
      sent = this.wanted.get(name)!;
      if (!(await session.queue.send(buildParamWrite(name, sent)))) break;
    }
    this.sending.delete(name);
    this.checks.set(name, setTimeout(() => void this.check(name), CHECK_MS));
  }

  /** The piano has the last word. */
  private async check(name: Global): Promise<void> {
    const before = this.wanted.get(name);
    const read: ParamName = name === 'transposeWrite' ? 'transpose' : name === 'metronomeTempoWrite' ? 'metronomeTempo' : name;
    await this.app.rig.session.readParam(read);
    if (this.wanted.get(name) !== before) return; // moved again meanwhile
    this.wanted.delete(name);
    this.changes.emit();
  }

  private settle(): void {
    this.checks.forEach(clearTimeout);
    this.checks.clear();
    this.wanted.clear();
  }

  private follow(rig: Rig): void {
    const { session, player, recaller } = rig;
    let playing = false;
    session.onChange((s) => {
      if (this.app.rig !== rig) return;
      if (s.status !== 'ready') return this.settle();
      // The piano decides, unless a song is up: then switching it off and on must not change the key.
      const { transpose } = session.state.values;
      this.reported = transpose;
      if (!this.known) this.hear(transpose);
      else if (this.app.stage.throughApp) return; // the stage sends it again
      else if (!this.app.stage.selected) this.hear(transpose);
      else if (!this.ownTranspose && transpose !== this.shared) this.write('transposeWrite', this.shared);
    });
    session.onMessage((bytes) => {
      if (this.app.rig !== rig || bytes[0] !== 0xf0) return;
      const msg = parseRoland(bytes);
      if (msg?.type !== 'dt1' || msg.address !== PARAMS.transpose.address || msg.data.length !== 1) return;
      const value = decodeParam('transpose', msg.data);
      const news = value !== this.reported;
      this.reported = value;
      // Hidden sounds need the piano itself at 0, and a recall is about to set it.
      if (player.playing || recaller.last?.status === 'sending' || this.ownTranspose || this.wanted.has('transposeWrite')) return;
      if (news) this.hear(value);
    });
    player.onChange(() => {
      const stopped = playing && !player.playing;
      playing = player.playing;
      if (!stopped || this.app.rig !== rig) return;
      // A normal preset that takes over brings its own.
      const { last } = recaller;
      if (last?.status === 'sending' && !last.expanded) return;
      if (this.shared !== 0) this.write('transposeWrite', this.shared);
    });
  }

  private hear(value: number | undefined): void {
    if (value === undefined) return;
    this.known = true;
    if (value === this.shared) return;
    this.shared = value;
    this.changes.emit();
  }
}
