import { toHex, type Bytes } from '../protocol/bytes';
import { CC, controlChange, noteOff, noteOn, selectSound } from '../protocol/channel';
import {
  NO_EFFECT, chorusType, effectDepth, effectToChorus, effectToReverb, insertEffect, partEffect, reverbType,
} from '../protocol/gs';
import {
  EFFECTS, SPEEDS, findSound, layerNote, shapeVelocity, zonesOf, type ExpandedSetup, type Layer, type Speed, type ZoneName,
} from '../presets/expanded';
import { Listeners } from '../util/listeners';
import type { KeysGuard } from './keysGuard';
import type { KeyTracker } from './keyTracker';
import type { PianoSession } from './session';

/**
 * Two sets of channels, used in turn. A new preset is prepared on the idle set
 * while the old one keeps sounding. Channel 10 is left out: drum kits are chosen
 * by their bank, which works on any channel.
 */
const CHANNEL_SETS = [[1, 2, 3, 4, 5, 6], [11, 12, 13, 14, 15, 16]];
const PEDALS: number[] = [CC.sustain, CC.sostenuto, CC.soft];

interface Voice {
  channel: number;
  zone: ZoneName;
  layer: Layer;
}

/** One preset on one set of channels, with everything it still has sounding. */
interface Part {
  set: number;
  setup: ExpandedSetup;
  voices: Voice[];
  /** Key on the piano, and the notes it started here. */
  held: Map<number, { channel: number; note: number }[]>;
  pedals: Map<number, number>;
}

/** Plays hidden sounds: takes notes from the keys and sends them back to the sound module. */
export class ExpandedPlayer {
  private readonly changes = new Listeners<void>();
  readonly onChange = this.changes.add;
  /** Messages the app uses for itself, such as a key that means "next song". */
  swallow: (msg: Bytes) => boolean = () => false;
  private current: Part | null = null;
  /** The previous preset, until its last key and pedal are up. */
  private fading: Part | null = null;
  /** Channels that may still sound because the link broke. */
  private unsilenced = new Set<number>();
  /** Effect settings the piano has already been given, by name. Empty: anything may be set. */
  private readonly effects = new Map<string, string>();

  constructor(
    private readonly session: PianoSession,
    private readonly guard: KeysGuard,
    private readonly keys: KeyTracker,
  ) {
    session.onMessage((msg) => this.route(msg));
    session.onChange((s) => {
      if (s.status === 'ready') this.silenceLeftovers();
      else this.effects.clear(); // it may have been switched off
    });
  }

  get playing(): boolean {
    return this.current !== null;
  }

  /**
   * Prepare the sounds, then switch the keys over to them. False if that did not
   * work. A chord held on the piano's own sound may delay the switch until `deadline`.
   */
  async start(setup: ExpandedSetup, signal: AbortSignal, deadline: number): Promise<boolean> {
    // Never the set under the player's fingers, also when an earlier start was cancelled.
    const set = this.current ? 1 - this.current.set : 0;
    const voices = assign(setup, set);
    if (voices.length === 0) return false; // would leave the piano silent
    // Two quick changes in a row: the set we need may still be fading out.
    if (this.fading) this.silence(this.fading);
    this.fading = null;

    const part: Part = { set, setup, voices, held: new Map(), pedals: new Map() };
    const { queue } = this.session;
    const sends: Promise<boolean>[] = [];
    if (setup.reverbType !== null) sends.push(queue.send(reverbType(setup.reverbType)));
    if (setup.chorusType !== null) sends.push(queue.send(chorusType(setup.chorusType)));
    sends.push(...this.sendEffect(setup, voices));
    for (const voice of part.voices) for (const msg of voiceMessages(voice)) sends.push(queue.send(msg));
    const sent = (await Promise.all(sends)).every(Boolean);
    if (!sent || signal.aborted) return false;

    if (!this.playing) {
      // Again, because a key may have gone down while we were preparing.
      await this.keys.waitHandsUp(deadline - performance.now(), signal);
      if (signal.aborted || !this.guard.take(() => this.stopped())) return false;
    }
    this.fading = this.current;
    this.current = part;
    // A pedal that is already down also holds the new sounds.
    for (const pedal of PEDALS) {
      const value = this.keys.pedals.get(pedal) ?? 0;
      if (value > 0 && !this.swallow(controlChange(1, pedal, value))) this.pedal(part, pedal, value);
    }
    this.retire();
    this.changes.emit();
    return true;
  }

  /**
   * Apply an edit while playing. False when the sounds or zones changed, which
   * needs start().
   */
  update(setup: ExpandedSetup): boolean {
    const part = this.current;
    if (!part) return false;
    const next = assign(setup, part.set);
    const same = setup.split === part.setup.split && next.length === part.voices.length &&
      next.every((v, i) => v.layer.sound === part.voices[i].layer.sound && v.zone === part.voices[i].zone);
    if (!same) return false;
    const { queue } = this.session;
    next.forEach((voice, i) => {
      const { layer: old } = part.voices[i];
      const { layer, channel } = voice;
      if (layer.volume !== old.volume) void queue.send(controlChange(channel, CC.volume, layer.volume));
      if (layer.reverb !== old.reverb) void queue.send(controlChange(channel, CC.reverbSend, layer.reverb));
      if (layer.chorus !== old.chorus) void queue.send(controlChange(channel, CC.chorusSend, layer.chorus));
      if (!layer.pedal && old.pedal) for (const p of PEDALS) void queue.send(controlChange(channel, p, 0));
    });
    const { reverbType: oldReverb, chorusType: oldChorus } = part.setup;
    part.voices = next;
    part.setup = setup;
    this.sendEffect(setup, next);
    if (setup.reverbType !== null && setup.reverbType !== oldReverb) void queue.send(reverbType(setup.reverbType));
    if (setup.chorusType !== null && setup.chorusType !== oldChorus) void queue.send(chorusType(setup.chorusType));
    return true;
  }

  /** Sends only what changed: each message costs a pause, and a change on stage should be quick. */
  private sendEffect({ effect }: ExpandedSetup, voices: Voice[]): Promise<boolean>[] {
    const sends: Promise<boolean>[] = [];
    const set = (name: string, msg: Bytes): boolean => {
      const hex = toHex(msg);
      if (this.effects.get(name) === hex) return false;
      this.effects.set(name, hex);
      sends.push(this.session.queue.send(msg));
      return true;
    };
    const code = effect ? EFFECTS[effect.type].code : NO_EFFECT;
    if (set('type', insertEffect(code))) ['reverb', 'chorus', 'depth'].forEach((name) => this.effects.delete(name));
    if (!effect) return sends; // without a type, no part can be connected
    // Sound that went through the effect has one shared reverb and chorus.
    const users = voices.filter((v) => v.layer.effect).map((v) => v.layer);
    set('reverb', effectToReverb(Math.max(0, ...users.map((l) => l.reverb))));
    set('chorus', effectToChorus(Math.max(0, ...users.map((l) => l.chorus))));
    set('depth', effectDepth(127));
    for (const { channel, layer } of voices) {
      set(`part ${channel}`, layer.effect
        ? partEffect(channel, code, 127, SPEEDS[effect.speed], 64)
        : partEffect(channel, NO_EFFECT, 0, 0, 0));
    }
    return sends;
  }

  /** Speed of the rotary speaker under the player's fingers, or null when there is none. */
  get rotary(): Speed | null {
    const effect = this.current?.setup.effect;
    return effect?.type === 'rotary' ? effect.speed : null;
  }

  /** The switch on the organ: for this moment only, the preset keeps its own speed. */
  toggleRotary(): void {
    const { rotary, current } = this;
    if (!rotary || !current) return;
    this.update({ ...current.setup, effect: { type: 'rotary', speed: rotary === 'slow' ? 'fast' : 'slow' } });
    this.changes.emit();
  }

  private stopped(): void {
    for (const part of [this.fading, this.current]) if (part) this.silence(part);
    // Leave nothing behind that could colour other sounds.
    if (this.current?.setup.effect && this.session.transport.state === 'connected') {
      this.sendEffect({ ...this.current.setup, effect: null }, []);
    }
    this.fading = null;
    this.current = null;
    this.changes.emit();
  }

  private silence(part: Part): void {
    const channels = part.voices.map((v) => v.channel);
    if (this.session.transport.state !== 'connected') {
      channels.forEach((c) => this.unsilenced.add(c));
    } else {
      const { queue } = this.session;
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
    for (const channel of this.unsilenced) {
      for (const pedal of PEDALS) void this.session.queue.send(controlChange(channel, pedal, 0));
      void this.session.queue.send(controlChange(channel, CC.allNotesOff, 0));
      void this.session.queue.send(controlChange(channel, CC.allSoundOff, 0));
    }
    this.unsilenced.clear();
  }

  private route(msg: Bytes): void {
    const { current } = this;
    if (!current) return;
    const kind = msg[0] & 0xf0;
    if (kind !== 0x80 && kind !== 0x90 && kind !== 0xb0) return;
    if (kind === 0xb0) {
      if (!PEDALS.includes(msg[1]) || this.swallow(msg)) return;
      this.pedal(current, msg[1], msg[2]);
      if (this.fading) this.pedal(this.fading, msg[1], msg[2]);
    } else if (kind === 0x90 && msg[2] > 0) {
      if (this.swallow(msg)) return; // its release then finds nothing to stop
      this.release(current, msg[1]); // same key twice without a release in between
      this.play(current, msg[1], msg[2]);
      return;
    } else {
      // A release always goes to whatever the key started, also in the previous preset.
      this.release(current, msg[1]);
      if (this.fading) this.release(this.fading, msg[1]);
    }
    this.retire();
  }

  private play(part: Part, key: number, velocity: number): void {
    const zone: ZoneName = part.setup.split !== null && key < part.setup.split ? 'left' : 'right';
    const started: { channel: number; note: number }[] = [];
    for (const { channel, zone: z, layer } of part.voices) {
      const note = layerNote(layer, key);
      if (z !== zone || note === null) continue;
      void this.session.queue.send(noteOn(channel, note, shapeVelocity(velocity, layer.curve)));
      started.push({ channel, note });
    }
    part.held.set(key, started);
  }

  private release(part: Part, key: number): void {
    for (const { channel, note } of part.held.get(key) ?? []) void this.session.queue.send(noteOff(channel, note));
    part.held.delete(key);
  }

  private pedal(part: Part, pedal: number, value: number): void {
    part.pedals.set(pedal, value);
    for (const { channel, layer } of part.voices) {
      if (layer.pedal) void this.session.queue.send(controlChange(channel, pedal, value));
    }
  }

  private retire(): void {
    const part = this.fading;
    if (!part || part.held.size > 0) return;
    if ((part.pedals.get(CC.sustain) ?? 0) > 0 || (part.pedals.get(CC.sostenuto) ?? 0) > 0) return;
    this.fading = null;
  }
}

function assign(setup: ExpandedSetup, set: number): Voice[] {
  return zonesOf(setup)
    .flatMap(({ zone, layers }) => layers.map((layer) => ({ zone, layer })))
    .map((v, i) => ({ ...v, channel: CHANNEL_SETS[set][i] }));
}

function voiceMessages({ channel, layer }: Voice): Bytes[] {
  const sound = findSound(layer.sound);
  if (!sound) return [];
  return [
    controlChange(channel, CC.resetControllers, 0),
    ...selectSound(channel, sound),
    controlChange(channel, CC.volume, layer.volume),
    controlChange(channel, CC.expression, 127),
    controlChange(channel, CC.pan, 64),
    controlChange(channel, CC.reverbSend, layer.reverb),
    controlChange(channel, CC.chorusSend, layer.chorus),
  ];
}
