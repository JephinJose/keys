import { GAPS, type GapReport, type RoundTripResult } from './lab/timing';
import { TrafficLog } from './lab/trafficLog';
import { Audition } from './piano/audition';
import { ExpandedPlayer } from './piano/expandedPlayer';
import { KeysGuard } from './piano/keysGuard';
import { PhoneSpeaker } from './piano/phoneSpeaker';
import { KeyTracker } from './piano/keyTracker';
import { panicMessages } from './protocol/channel';
import { Recorder } from './piano/recorder';
import { PianoSession } from './piano/session';
import { SongPlayer } from './piano/songPlayer';
import { captureValues, createPreset, type Preset } from './presets/preset';
import { Recaller, type Recall } from './presets/recaller';
import { LibraryStore } from './store/libraryStore';
import { IndexedDbStorage } from './store/storage';
import { DemoTransport } from './transport/demo';
import type { Transport, TransportKind } from './transport/types';
import { WebBluetoothMidiTransport } from './transport/webBluetooth';
import { WebMidiTransport } from './transport/webMidi';
import { SettingsStore } from './settings';
import { Globals } from './stage/globals';
import { Stage } from './stage/stage';
import { Listeners } from './util/listeners';
import { localStore, type KeyValueStore } from './util/storage';

const GAP_KEY = 'keys.sendGap';
const LINK_KEY = 'keys.lastLink';
const RETRY_MS = 5000;
/** Trying again by itself can fix these. Anything else needs the user. */
const RETRYABLE = ['not-found', 'link-failed', 'link-lost', 'no-answer', 'init-incomplete'];

/** Everything that belongs to one link to a piano. Replaced when the link type changes. */
export interface Rig {
  kind: TransportKind;
  transport: Transport;
  session: PianoSession;
  guard: KeysGuard;
  keys: KeyTracker;
  audition: Audition;
  player: ExpandedPlayer;
  recaller: Recaller;
}

/** Findings from Lab, kept until the page closes so they can be copied in one report. */
export interface LabFindings {
  roundTrip: (RoundTripResult & { link: string }) | null;
  gap: (GapReport & { link: string }) | null;
  /** Most recent first. */
  recalls: (Recall & { name: string; link: TransportKind })[];
  notes: string[];
}

export class KeysApp {
  readonly log = new TrafficLog();
  readonly findings: LabFindings = { roundTrip: null, gap: null, recalls: [], notes: [] };
  private readonly changes = new Listeners<Rig>();
  readonly onRigChange = this.changes.add;
  rig: Rig;
  readonly settings: SettingsStore;
  readonly recorder = new Recorder(() => this.rig.session, (bytes) => this.rig.keys.track(bytes), {
    // What is sounding: the app's own sounds if they are on, else what the piano is set to.
    capture: () => {
      const preset = this.stage.current;
      if (this.rig.player.playing && preset?.expanded) return { values: preset.values, expanded: preset.expanded, preset: preset.name };
      return { values: captureValues(this.rig.session.state.values), expanded: null, ...(preset && { preset: preset.name }) };
    },
    apply: async ({ values, expanded, preset }) => {
      const result = await this.rig.recaller.recall({ ...createPreset(preset ?? 'Recording', values, Date.now(), expanded), id: 'recording' });
      return !!result && result.status !== 'failed';
    },
    // Back to the preset that is up, as itself, so the stage still knows it is on the piano.
    restore: (before) => {
      const preset = this.stage.current;
      if (preset && before.preset === preset.name) void this.rig.recaller.recall(this.stage.outgoing(preset));
      else void this.rig.recaller.recall({ ...createPreset('Before', before.values, Date.now(), before.expanded), id: 'recording' });
    },
    through: (bytes) => this.rig.player.playing && (this.rig.player.feed(bytes), true),
  }, new PhoneSpeaker());
  /** The WAV files on the USB stick in the piano. */
  readonly songs: SongPlayer;
  readonly stage: Stage;
  readonly globals: Globals;
  /** Unexpected errors, newest last, for the Lab report. */
  readonly errors: string[] = [];
  /** The user wants a piano connected, and has not disconnected on purpose. */
  private wanted = false;
  /** The page is in the background, where the app must not hold the keys. */
  hidden = false;
  private detachLog: () => void = () => {};

  constructor(
    kind: TransportKind,
    private readonly store: KeyValueStore = localStore,
    readonly library: LibraryStore = new LibraryStore(new IndexedDbStorage()),
  ) {
    this.rig = this.build(kind);
    this.settings = new SettingsStore(store);
    this.songs = new SongPlayer(() => this.rig.session, store);
    // Before the stage: it has to know the piano's transpose when the first preset goes out.
    this.globals = new Globals(this);
    this.stage = new Stage(this, this.settings, store);
    setInterval(() => this.retry(), RETRY_MS);
  }

  /** Switch to another kind of link, closing the current one properly. */
  use(kind: TransportKind): Rig {
    if (kind === this.rig.kind) return this.rig;
    void this.disconnect();
    this.rig = this.build(kind);
    this.songs.linkLost(); // another piano, another stick
    this.changes.emit(this.rig);
    return this.rig;
  }

  /** A piano has been connected on this device before. */
  get usedBefore(): boolean {
    return this.store.get(LINK_KEY) !== null;
  }

  /** Call straight from a tap handler. */
  connect(kind: TransportKind): Promise<boolean> {
    const { session } = this.use(kind);
    this.wanted = true;
    return session.connect();
  }

  /** After a reload: reconnect to the last piano without any tap. */
  resume(supported: TransportKind[]): void {
    const last = supported.find((kind) => kind === this.store.get(LINK_KEY));
    if (!last) return;
    const { session } = this.use(last);
    this.wanted = true;
    void session.connect({ interactive: false });
  }

  /** Where presets are played, keep trying even when the very first connection fails. */
  private retry(): void {
    const { session } = this.rig;
    const { status, error } = session.snapshot;
    if (!this.wanted || !this.stage.on || status !== 'disconnected' || !error) return;
    if (RETRYABLE.includes(error.code)) void session.connect({ interactive: false });
  }

  disconnect(): Promise<void> {
    this.wanted = false;
    // Release first, while the link can still carry the note-offs.
    this.rig.recaller.letGo();
    return this.rig.session.disconnect();
  }

  async recall(preset: Preset): Promise<void> {
    const { recaller, kind } = this.rig;
    const result = await recaller.recall(this.stage.outgoing(preset));
    if (!result) return;
    this.findings.recalls = [{ ...result, name: preset.name, link: kind }, ...this.findings.recalls].slice(0, 20);
    if (result.status !== 'failed') this.library.markUsed(preset.id);
  }

  /** Silence everything and hand the keys back. False if no piano can hear it. */
  panic(): boolean {
    const { recaller, session } = this.rig;
    // A take playing back would go on sending notes. First, so its settings go back before the keys do.
    this.recorder.stopPlaying();
    if (this.songs.playing || this.songs.busy) void this.songs.pause(); // at once: a stop takes two steps more
    this.stage.letGo();
    recaller.letGo();
    if (session.transport.state !== 'connected') return false;
    for (const msg of panicMessages()) void session.queue.send(msg);
    return true;
  }

  logError(error: unknown): void {
    const text = error instanceof Error ? `${error.name}: ${error.message}` : String(error);
    this.errors.push(`${new Date().toISOString()} ${text}`);
    if (this.errors.length > 50) this.errors.shift();
  }

  /** The page is being hidden or closed: never leave the piano silent. */
  leave(): void {
    this.hidden = true;
    this.rig.recaller.letGo();
  }

  /** Visible again. */
  returned(): void {
    this.hidden = false;
    this.stage.resume();
  }

  setSendGap(ms: number): void {
    this.store.set(GAP_KEY, String(ms));
    this.applyGap(this.rig);
  }

  private build(kind: TransportKind): Rig {
    const transport =
      kind === 'web-midi' ? new WebMidiTransport()
      : kind === 'web-bluetooth' ? new WebBluetoothMidiTransport()
      : new DemoTransport();
    const session = new PianoSession(transport);
    const guard = new KeysGuard(session);
    const keys = new KeyTracker(session);
    const player = new ExpandedPlayer(session, guard, keys);
    const rig: Rig = {
      kind, transport, session, guard, keys, player,
      audition: new Audition(session, guard),
      recaller: new Recaller(session, guard, keys, player),
    };
    session.onMessage((bytes) => this.recorder.take(bytes));
    session.onChange((s) => {
      // The demo is never resumed: on stage it would look like a real piano.
      if (s.status === 'ready' && kind !== 'demo') this.store.set(LINK_KEY, kind);
      if (this.rig !== rig) return;
      if (s.status === 'ready') this.recorder.linkBack();
      else if (s.status === 'reconnecting' || s.status === 'disconnected') { this.recorder.linkLost(); this.songs.linkLost(); }
    });
    if (transport instanceof WebMidiTransport) {
      // The piano showed up after pairing or plugging in: connect without another tap.
      transport.onPortsChange(() => {
        if (this.rig !== rig || !this.wanted || session.snapshot.status !== 'disconnected') return;
        if (transport.pianoVisible) void session.connect({ interactive: false });
      });
    }
    this.applyGap(rig);
    this.detachLog();
    this.detachLog = this.log.attach(session);
    return rig;
  }

  private applyGap({ session, transport }: Rig): void {
    const ms = Number(this.store.get(GAP_KEY));
    if (!GAPS.includes(ms)) return; // nothing chosen yet: keep the defaults
    session.queue.gapMs = ms;
    if (transport.packetGapMs !== undefined) transport.packetGapMs = ms;
  }
}
