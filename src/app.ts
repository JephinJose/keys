import { GAPS, type GapReport, type RoundTripResult } from './lab/timing';
import { TrafficLog } from './lab/trafficLog';
import { Audition } from './piano/audition';
import { KeysGuard } from './piano/keysGuard';
import { PianoSession } from './piano/session';
import type { Preset } from './presets/preset';
import { Recaller, type Recall } from './presets/recaller';
import { LibraryStore } from './store/libraryStore';
import { IndexedDbStorage } from './store/storage';
import { DemoTransport } from './transport/demo';
import type { Transport, TransportKind } from './transport/types';
import { WebBluetoothMidiTransport } from './transport/webBluetooth';
import { WebMidiTransport } from './transport/webMidi';
import { Listeners } from './util/listeners';
import { localStore, type KeyValueStore } from './util/storage';

const GAP_KEY = 'keys.sendGap';

/** Everything that belongs to one link to a piano. Replaced when the link type changes. */
export interface Rig {
  kind: TransportKind;
  transport: Transport;
  session: PianoSession;
  guard: KeysGuard;
  audition: Audition;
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
  private detachLog: () => void = () => {};

  constructor(
    kind: TransportKind,
    private readonly store: KeyValueStore = localStore,
    readonly library: LibraryStore = new LibraryStore(new IndexedDbStorage()),
  ) {
    this.rig = this.build(kind);
  }

  /** Switch to another kind of link, closing the current one properly. */
  use(kind: TransportKind): Rig {
    if (kind === this.rig.kind) return this.rig;
    void this.disconnect();
    this.rig = this.build(kind);
    this.changes.emit(this.rig);
    return this.rig;
  }

  /** Call straight from a tap handler. */
  connect(kind: TransportKind): Promise<boolean> {
    return this.use(kind).session.connect();
  }

  disconnect(): Promise<void> {
    // Release first, while the link can still carry the note-offs.
    this.rig.guard.release();
    return this.rig.session.disconnect();
  }

  async recall(preset: Preset): Promise<void> {
    const { recaller, kind } = this.rig;
    const result = await recaller.recall(preset);
    if (!result) return;
    this.findings.recalls = [{ ...result, name: preset.name, link: kind }, ...this.findings.recalls].slice(0, 20);
    if (result.status !== 'failed') this.library.markUsed(preset.id);
  }

  /** The page is being hidden or closed: never leave the piano silent. */
  leave(): void {
    this.rig.guard.release();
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
    const rig: Rig = { kind, transport, session, guard, audition: new Audition(session, guard), recaller: new Recaller(session, guard) };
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
