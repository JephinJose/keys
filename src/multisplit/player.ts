import type { KeysApp, Rig } from '../app';
import { PEDAL_DOWN } from '../piano/keyTracker';
import { applyAndVerify } from '../piano/recall';
import { findSound, velocityFor, type Layer } from '../presets/expanded';
import { MODE } from '../presets/preset';
import { centsFor } from '../presets/temperament';
import type { Bytes } from '../protocol/bytes';
import { CC, controlChange, noteOff, noteOn, selectSound } from '../protocol/channel';
import { NO_EFFECT, insertEffect, scaleTuning } from '../protocol/gs';
import { paramDef } from '../protocol/params';
import { Listeners } from '../util/listeners';
import { noteFor, sectionAt, type MultiSetup } from './setup';

/**
 * Two sets, used in turn, so a held chord keeps its sound while another setup takes over.
 * Channel 1 is left out because the piano's own sound listens there, and 10 because it is for drums.
 */
const CHANNEL_SETS = [[2, 3, 4, 5, 6, 7], [11, 12, 13, 14, 15, 16]];
const ALL_CHANNELS = Array.from({ length: 16 }, (_, i) => i + 1);
const PEDALS: number[] = [CC.sustain, CC.sostenuto, CC.soft];
/** How long a held chord may delay taking the keys. */
const KEYS_UP_MS = 2000;

interface Voice {
  channel: number;
  /** Index of its section. */
  section: number;
  /** Its place in the section: from soft to hard where the sound follows the touch. */
  level: number;
  layer: Layer;
}

/** One setup on one set of channels, with everything it still has sounding. */
interface Part {
  set: number;
  setup: MultiSetup;
  voices: Voice[];
  /** Key on the piano, and the notes it started here. */
  held: Map<number, { channel: number; note: number }[]>;
  pedals: Map<number, number>;
}

/**
 * Plays a multi-split: takes the notes from the keys and sends them back to the sound module, each
 * section on its own channels. Separate from the player of the presets. The KeysGuard sees to it
 * that only one of them has the keys.
 */
export class MultiSplitPlayer {
  private readonly changes = new Listeners<void>();
  readonly onChange = this.changes.add;
  private current: Part | null = null;
  /** The previous setup, until its last key and pedal are up. */
  private fading: Part | null = null;
  /** What should play, also while the link is down or the app is in the background. */
  private wanted: MultiSetup | null = null;
  private starting: AbortController | null = null;
  /** The piano's own keyboard mode, to put back afterwards. */
  private mode: number | null = null;
  /** Channels that may still sound because the link broke. */
  private readonly unsilenced = new Set<number>();
  /** Pedals that were down on the piano's own sound when the keys were taken: it cannot see them come up. */
  private readonly owed = new Set<number>();

  constructor(private readonly app: KeysApp, private readonly rig: Rig) {
    const { session } = rig;
    session.onMessage((msg) => this.route(msg));
    session.onChange((s) => {
      if (s.status !== 'ready') return this.starting?.abort();
      this.silenceLeftovers();
      if (this.wanted) this.resume();
      else this.restoreMode();
    });
    // A tone button on the piano: the player wants the piano's own sound.
    session.onReport(({ address }) => { if (this.current && address === paramDef('tone').address) this.stop(); });
  }

  get playing(): boolean {
    return this.current !== null;
  }

  /** Playing, or about to: an edit should be heard. */
  get active(): boolean {
    return this.wanted !== null;
  }

  /** Play this setup, or bring what plays up to date with it. False if that did not work, or a newer call took over. */
  play(setup: MultiSetup): Promise<boolean> {
    this.wanted = setup;
    this.starting?.abort();
    this.starting = null;
    if (this.update(setup)) return Promise.resolve(true);
    return this.start(setup);
  }

  /** The keys are the piano's again. */
  stop(): void {
    this.wanted = null;
    this.starting?.abort();
    this.starting = null;
    if (this.current) this.rig.guard.release();
    else this.restoreMode();
  }

  /** Back from another app, or the link is back: go on with what played. */
  resume(): void {
    if (this.wanted && !this.current) void this.play(this.wanted);
  }

  private get ready(): boolean {
    return this.rig.session.snapshot.status === 'ready' && !this.app.hidden;
  }

  private async start(setup: MultiSetup): Promise<boolean> {
    if (!this.ready) return false;
    const { session, guard, keys } = this.rig;
    const { queue } = session;
    const run = (this.starting = new AbortController());
    const { signal } = run;
    const deadline = performance.now() + KEYS_UP_MS;
    const giveUp = () => {
      if (this.starting === run) this.starting = null;
      this.changes.emit();
      return false;
    };
    const sends: Promise<boolean>[] = [];
    if (!this.current) {
      // The piano may never notice a key let go once it has lost its keys, so let the old sound finish.
      await keys.waitKeysUp(KEYS_UP_MS, signal);
      if (signal.aborted) return giveUp();
      // The app does the splitting, so the piano must send plain notes.
      const { keyboardMode } = session.state.values;
      if (keyboardMode !== MODE.single) {
        this.mode ??= keyboardMode ?? null;
        const { failed } = await applyAndVerify(session, { keyboardMode: MODE.single }, { signal });
        if (signal.aborted) return giveUp();
        if (failed.length > 0) {
          this.restoreMode();
          return giveUp();
        }
      }
      // No trace of what a preset may have left behind on these channels.
      sends.push(queue.send(insertEffect(NO_EFFECT)), queue.send(scaleTuning(ALL_CHANNELS, centsFor(undefined, 0))));
    }
    // Never the set under the player's fingers. After two quick changes the other one may still be fading out.
    const set = this.current ? 1 - this.current.set : 0;
    if (this.fading) this.silence(this.fading);
    this.fading = null;
    const part: Part = { set, setup, voices: assign(setup, set), held: new Map(), pedals: new Map() };
    for (const voice of part.voices) for (const msg of voiceMessages(voice)) sends.push(queue.send(msg));
    const sent = (await Promise.all(sends)).every(Boolean);
    if (!sent || signal.aborted) return giveUp();

    if (!this.current) {
      // Again, because a key may have gone down meanwhile.
      await keys.waitKeysUp(deadline - performance.now(), signal);
      if (signal.aborted || !this.ready || !guard.take(() => this.ended())) return giveUp();
      for (const pedal of [CC.sustain, CC.sostenuto]) if (keys.pedalDown(pedal)) this.owed.add(pedal);
    }
    this.starting = null;
    this.fading = this.current;
    this.current = part;
    // A pedal that is already down also holds the new sounds.
    for (const pedal of PEDALS) {
      const value = keys.pedals.get(pedal) ?? 0;
      if (value > 0) this.pedal(part, pedal, value);
    }
    this.retire();
    this.changes.emit();
    return true;
  }

  /** Apply an edit while playing. False when the sounds changed, which needs start(). */
  private update(setup: MultiSetup): boolean {
    const part = this.current;
    if (!part) return false;
    const next = assign(setup, part.set);
    if (next.length !== part.voices.length || next.some((v, i) => v.layer.sound !== part.voices[i].layer.sound)) return false;
    const { queue } = this.rig.session;
    next.forEach(({ channel, layer }, i) => {
      const before = controlsOf(part.voices[i].layer);
      controlsOf(layer).forEach(([cc, value], n) => { if (value !== before[n][1]) void queue.send(controlChange(channel, cc, value)); });
      if (part.voices[i].layer.pedal === layer.pedal) return;
      for (const p of PEDALS) void queue.send(controlChange(channel, p, layer.pedal ? part.pedals.get(p) ?? 0 : 0));
    });
    // Held keys remember the notes they started, so split points and octaves can move under them.
    part.voices = next;
    part.setup = setup;
    return true;
  }

  /** However it came: stop(), Panic, "Back to piano", a lost link, or another part of the app that needs the keys. */
  private ended(): void {
    // Still wanted after an interruption. Anything else was on purpose.
    if (this.ready) this.wanted = null;
    this.starting?.abort();
    this.starting = null;
    for (const part of [this.fading, this.current]) if (part) this.silence(part);
    this.fading = null;
    this.current = null;
    this.owed.clear(); // the piano sees its own pedal again
    this.restoreMode();
    this.changes.emit();
  }

  private restoreMode(): void {
    const { mode } = this;
    const { session } = this.rig;
    if (mode === null || session.snapshot.status !== 'ready') return;
    this.mode = null;
    // A preset that plays through the app needs plain notes as well, and may be on its way back.
    if (!this.app.stage.throughApp) void applyAndVerify(session, { keyboardMode: mode });
  }

  private silence(part: Part): void {
    const channels = part.voices.map((v) => v.channel);
    const { queue, transport } = this.rig.session;
    if (transport.state !== 'connected') channels.forEach((c) => this.unsilenced.add(c));
    else {
      for (const notes of part.held.values()) for (const n of notes) void queue.send(noteOff(n.channel, n.note));
      for (const channel of channels) {
        for (const pedal of PEDALS) void queue.send(controlChange(channel, pedal, 0));
        void queue.send(controlChange(channel, CC.allNotesOff, 0));
      }
    }
    part.held.clear();
    part.pedals.clear();
  }

  private silenceLeftovers(): void {
    const { queue } = this.rig.session;
    for (const channel of this.unsilenced) {
      for (const pedal of PEDALS) void queue.send(controlChange(channel, pedal, 0));
      void queue.send(controlChange(channel, CC.allNotesOff, 0));
      void queue.send(controlChange(channel, CC.allSoundOff, 0));
    }
    this.unsilenced.clear();
  }

  private route(msg: Bytes): void {
    const { current, fading } = this;
    if (!current) return;
    const kind = msg[0] & 0xf0;
    if (kind === 0xb0) {
      const [, pedal, value] = msg;
      if (this.owed.has(pedal) && value < PEDAL_DOWN) {
        this.owed.delete(pedal);
        void this.rig.session.queue.send(controlChange(1, pedal, 0));
      }
      if (!PEDALS.includes(pedal)) return;
      this.pedal(current, pedal, value);
      if (fading) this.pedal(fading, pedal, value);
    } else if (kind === 0x90 && msg[2] > 0) {
      this.release(current, msg[1]); // same key twice without a release in between
      return this.press(current, msg[1], msg[2]);
    } else if (kind === 0x80 || kind === 0x90) {
      // A release goes to whatever the key started, also in the previous setup.
      this.release(current, msg[1]);
      if (fading) this.release(fading, msg[1]);
    } else return;
    this.retire();
  }

  private press(part: Part, key: number, velocity: number): void {
    const at = sectionAt(part.setup, key);
    const started: { channel: number; note: number }[] = [];
    for (const { channel, section, level, layer } of part.voices) {
      if (section !== at) continue;
      const note = noteFor(part.setup.sections[at], layer, key);
      const strength = velocityFor(layer, velocity, part.setup.sections[at].touch, level);
      if (note === null || strength === null) continue;
      void this.rig.session.queue.send(noteOn(channel, note, strength));
      started.push({ channel, note });
    }
    part.held.set(key, started);
  }

  private release(part: Part, key: number): void {
    for (const { channel, note } of part.held.get(key) ?? []) void this.rig.session.queue.send(noteOff(channel, note));
    part.held.delete(key);
  }

  private pedal(part: Part, pedal: number, value: number): void {
    part.pedals.set(pedal, value);
    for (const { channel, layer } of part.voices) {
      if (layer.pedal) void this.rig.session.queue.send(controlChange(channel, pedal, value));
    }
  }

  private retire(): void {
    const part = this.fading;
    if (!part || part.held.size > 0) return;
    if ((part.pedals.get(CC.sustain) ?? 0) > 0 || (part.pedals.get(CC.sostenuto) ?? 0) > 0) return;
    this.fading = null;
  }
}

const assign = (setup: MultiSetup, set: number): Voice[] =>
  setup.sections
    .flatMap(({ layers }, section) => layers.map((layer, level) => ({ section, level, layer })))
    .map((voice, i) => ({ ...voice, channel: CHANNEL_SETS[set][i] }));

/** What a layer sets on its channel, besides the sound itself. */
const controlsOf = (layer: Layer): [cc: number, value: number][] => [
  [CC.volume, layer.volume],
  [CC.reverbSend, layer.reverb],
  [CC.chorusSend, layer.chorus],
  [CC.attack, (layer.attack ?? 0) + 64],
  [CC.release, (layer.release ?? 0) + 64],
  [CC.cutoff, (layer.brightness ?? 0) + 64],
];

function voiceMessages({ channel, layer }: Voice): Bytes[] {
  const sound = findSound(layer.sound);
  if (!sound) return [];
  return [
    controlChange(channel, CC.resetControllers, 0),
    ...selectSound(channel, sound),
    controlChange(channel, CC.expression, 127),
    controlChange(channel, CC.pan, 64),
    ...controlsOf(layer).map(([cc, value]) => controlChange(channel, cc, value)),
  ];
}

const players = new WeakMap<Rig, MultiSplitPlayer>();
/** One for each link to a piano, made when the page is first opened. It outlives the page, to tidy up after a lost link. */
export function multiSplitPlayer(app: KeysApp): MultiSplitPlayer {
  const { rig } = app;
  let player = players.get(rig);
  if (!player) players.set(rig, (player = new MultiSplitPlayer(app, rig)));
  return player;
}
