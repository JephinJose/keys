import type { Bytes } from '../protocol/bytes';
import { CC, controlChange, noteOff, noteOn } from '../protocol/channel';
import { FP30_IDENTITY, IDENTITY_REQUEST } from '../protocol/identity';
import { PARAM_NAMES, PARAMS, decodeParam, encodeParam, paramDef, type ParamName, type ParamValue } from '../protocol/params';
import { addressAdd, buildDt1, parseRoland } from '../protocol/sysex';
import { isDarkTone } from '../protocol/tones';
import { sameBytes } from '../protocol/bytes';

export interface FakeOptions {
  /** Random reply delay, [min, max] in ms. */
  latencyMs: [number, number];
  /** Share of replies that get lost, 0..1. */
  dropRate: number;
  /** Seed for delays and drops, so failures can be replayed. */
  seed: number;
  identity: Bytes;
}

const DEFAULT_STATE: { [N in ParamName]?: ParamValue<N> } = {
  transpose: 0, metronomeTempo: 120, metronomeOn: 0, speakerMode: 1,
  keyboardMode: 0, splitPoint: 53, splitLeftShift: 0, splitBalance: 0, dualTone2Shift: 0, dualBalance: 0, twinMode: 0,
  tone: { category: 0, index: 0 }, splitLeftTone: { category: 2, index: 18 }, dualTone2: { category: 2, index: 0 },
  masterVolume: 50, masterTuning: 440, ambience: 2, brilliance: 0, keyTouch: 3, metronomeBeat: 3,
};

/** Writes to these show up at the address the value is read from. */
const READ_AS: Partial<Record<ParamName, ParamName>> = {
  transposeWrite: 'transpose',
  metronomeTempoWrite: 'metronomeTempo',
};

/**
 * A simulated FP-30, built from the address map and from what fp30remote documents.
 *
 * Assumptions not confirmed on hardware:
 *  - writes from the app are not echoed back as notifications
 *  - out-of-range and unknown writes are ignored
 *  - a read past the end of the known data is padded with zeros
 *  - a key held on the panel sound hangs if Local Control goes off before it is released
 *  - losing the link does not change remote control, notifications or Local Control
 */
export class FakeFP30 {
  readonly options: FakeOptions;
  onSend: (bytes: Bytes) => void = () => {};

  localControl = true;
  remoteEnabled = false;
  pushEnabled = false;
  /** Set to true to simulate a piano that is connected but not answering. */
  silent = false;
  /** Settings that silently refuse changes, to simulate a partly applied preset. */
  readonly stuck = new Set<ParamName>();
  /** Every message received, for assertions. */
  readonly received: Bytes[] = [];
  /** Messages a correct app would never send. Tests expect this to stay empty. */
  readonly violations: string[] = [];
  /** Notes sounding in the GS engine, as "channel:note". */
  readonly gsNotes = new Set<string>();
  readonly gsSustain = new Set<number>();
  /** Sound chosen on each GS channel, as "pc/msb/lsb". */
  readonly gsSounds = new Map<number, string>();
  /** Last value of every controller, as "channel:controller". */
  readonly gsControls = new Map<string, number>();
  /**
   * Keys sounding in the panel engine. Pessimistic, because it is unknown: a key or
   * pedal let go while Local Control is off is never noticed, so it hangs.
   */
  readonly panelNotes = new Set<number>();
  /** GS insertion effect: one type for the piano, and the type each part asks for. */
  gsEffect = '0000';
  readonly gsParts = new Map<number, string>();
  readonly gsEffectSends = new Map<string, number>();
  /** Cents for C to B on each channel. */
  readonly gsTunings = new Map<number, number[]>();
  panelPedal = false;
  /** The USB stick: how many places it has, helper files included, and the chosen one. They go round in a loop. */
  songSlots = 8;
  songSlot = 0;
  /** Presses forward less presses back since the start of the song. */
  songMoves = 0;
  /** In ms: how long each song on the stick is, and how far one press moves. */
  songLength = 180_000;
  songJump = { on: 3000, back: 3000 };
  private songAt = 0;
  private songSince: number | null = null;
  private songEnd: ReturnType<typeof setTimeout> | undefined;

  private memory = new Map<number, number>();
  private random: () => number;
  private lastDelivery = 0;

  constructor(options: Partial<FakeOptions> = {}) {
    this.options = { latencyMs: [2, 2], dropRate: 0, seed: 1, identity: FP30_IDENTITY, ...options };
    this.random = mulberry32(this.options.seed);
    this.loadDefaults();
  }

  /** Where the song is, in ms. The real one never says. */
  get songPosition(): number {
    return this.songAt + (this.songSince === null ? 0 : performance.now() - this.songSince);
  }

  /** Moves the song. At its end it stops, and is back at its start. */
  private moveSong(to: number, playing = this.songSince !== null): void {
    clearTimeout(this.songEnd);
    this.songAt = Math.max(0, Math.min(this.songLength, to));
    this.songSince = playing ? performance.now() : null;
    if (playing) this.songEnd = setTimeout(() => {
      this.moveSong(0, false);
      this.store('recorderPlay', [0]);
    }, this.songLength - this.songAt);
  }

  get<N extends ParamName>(name: N): ParamValue<N> {
    const { address, length } = paramDef(name);
    return decodeParam(name, this.read(address, length));
  }

  /** Change a setting on the piano's own panel. */
  panelSet<N extends ParamName>(name: N, value: ParamValue<N>): void {
    this.store(name, encodeParam(name, value));
    // Real firmware quirk: going back to transpose 0 is not reported.
    if (name === 'transpose' && value === 0) return;
    if (this.pushEnabled) this.reply(buildDt1(paramDef(name).address, encodeParam(name, value)));
  }

  keyDown(note: number, velocity = 80): void {
    if (this.localControl) this.panelNotes.add(note);
    this.reply(noteOn(1, note, velocity));
  }

  keyUp(note: number): void {
    if (this.localControl) this.panelNotes.delete(note);
    this.reply(noteOff(1, note));
  }

  pedal(down: boolean): void {
    if (this.localControl) this.panelPedal = down;
    this.reply(controlChange(1, CC.sustain, down ? 127 : 0));
  }

  /** Switch the piano off and on again. */
  powerCycle(): void {
    this.localControl = true;
    this.remoteEnabled = false;
    this.pushEnabled = false;
    this.gsNotes.clear();
    this.gsSustain.clear();
    this.gsSounds.clear();
    this.gsControls.clear();
    this.panelNotes.clear();
    this.gsEffect = '0000';
    this.gsParts.clear();
    this.gsEffectSends.clear();
    this.gsTunings.clear();
    this.panelPedal = false;
    this.songSlot = 0;
    this.moveSong(0, false);
    this.loadDefaults();
  }

  receive(bytes: Bytes): void {
    this.received.push(bytes.slice());
    if (bytes[0] !== 0xf0) return this.channelMessage(bytes);
    if (bytes[bytes.length - 1] !== 0xf7 || bytes.subarray(1, -1).some((b) => b > 0x7f)) {
      this.violations.push('Broken SysEx');
      return;
    }
    if (sameBytes(bytes, IDENTITY_REQUEST)) return this.answer(this.options.identity);
    if (bytes[1] === 0x7e && bytes[3] === 0x08) return this.tuningMessage(bytes);
    if (bytes[1] === 0x41 && bytes[3] === 0x42) return this.gsMessage(bytes);
    const msg = parseRoland(bytes);
    if (!msg) this.violations.push('Unknown SysEx');
    else if (msg.type === 'rq1') this.answer(buildDt1(msg.address, this.read(msg.address, msg.size)));
    else this.write(msg.address, msg.data);
  }

  /** The type of effect a channel is heard through, as hex, or null. */
  effectOn(channel: number): string | null {
    const block = channel < 10 ? channel : channel === 10 ? 0 : channel - 1;
    const part = this.gsParts.get(block);
    return part && part === this.gsEffect && part !== '0000' ? part : null;
  }

  private tuningMessage(bytes: Bytes): void {
    if (bytes[4] !== 0x08 || bytes.length !== 21) return void this.violations.push('Bad tuning');
    const cents = [...bytes.subarray(8, 20)].map((b) => b - 64);
    for (let channel = 1; channel <= 16; channel++) {
      const [byte, bit] = channel <= 7 ? [7, channel - 1] : channel <= 14 ? [6, channel - 8] : [5, channel - 15];
      if (bytes[byte] & (1 << bit)) this.gsTunings.set(channel, cents);
    }
  }

  private gsMessage(bytes: Bytes): void {
    const body = bytes.subarray(5, -1);
    const address = [...body.subarray(0, 3)];
    const data = [...body.subarray(3, -1)];
    const where = address.map((b) => b.toString(16).padStart(2, '0')).join('');
    const size = /^404.23$/.test(where) ? 6 : where === '400300' ? 2 : /^4003(0[3-9a-f]|1[0-8a])$/.test(where) || ['400130', '400134', '400138'].includes(where) ? 1 : 0;
    if (body.reduce((a, b) => a + b, 0) % 128 !== 0) this.violations.push(`GS checksum at ${where}`);
    else if (size === 0 || data.length !== size) this.violations.push(`Bad GS write to ${where}`);
    const type = data.slice(0, 2).map((b) => b.toString(16).padStart(2, '0')).join('');
    if (where === '400300') {
      if (type !== this.gsEffect) this.gsEffectSends.clear();
      this.gsEffect = type;
    } else if (size === 6) this.gsParts.set(address[1] & 0x0f, type);
    else if (where.startsWith('4003')) this.gsEffectSends.set(where, data[0]);
  }

  private write(address: number, data: Bytes): void {
    const name = PARAM_NAMES.find((n) => PARAMS[n].address === address);
    const def = name && paramDef(name);
    const where = `0x${address.toString(16).padStart(8, '0')}`;
    if (!name || !def || def.access === 'r' || data.length !== def.length) {
      this.violations.push(`Bad write to ${where}`);
      return;
    }
    // The real piano takes a tone in no group, and then lights no button.
    const dark = name === 'tone' && isDarkTone(decodeParam('tone', data));
    try {
      if (!dark) encodeParam(name, decodeParam(name, data));
    } catch {
      this.violations.push(`Out of range write to ${where}`);
      return;
    }
    if (name === 'remoteControl') this.remoteEnabled = data[0] === 1;
    else if (name === 'pushNotifications') this.pushEnabled = data[1] === 1;
    else if (!this.remoteEnabled) return; // documented: settings are ignored until remote control is on
    else if (name === 'metronomeToggle') this.store('metronomeOn', [this.get('metronomeOn') ? 0 : 1]);
    else if (name === 'songToggle') this.store('recorderPlay', [this.get('recorderPlay') ? 0 : 1]);
    else if (name === 'songNext' || name === 'songPrevious') {
      // As on the real one: a playing song only stops.
      if (this.get('recorderPlay')) this.store('recorderPlay', [0]);
      else {
        this.songSlot = (this.songSlot + (name === 'songNext' ? 1 : this.songSlots - 1)) % this.songSlots;
        this.songMoves = 0;
        this.moveSong(0);
      }
    } else if (name === 'songForward') {
      this.songMoves++;
      this.moveSong(this.songPosition + this.songJump.on);
    } else if (name === 'songRewind') {
      this.songMoves = Math.max(0, this.songMoves - 1);
      this.moveSong(this.songPosition - this.songJump.back);
    } else if (name === 'songReset') {
      this.songMoves = 0;
      this.moveSong(0, false);
      this.store('recorderPlay', [0]);
    } else if (!this.stuck.has(READ_AS[name] ?? name)) this.store(READ_AS[name] ?? name, data);
  }

  private channelMessage(bytes: Bytes): void {
    const channel = (bytes[0] & 0x0f) + 1;
    const kind = bytes[0] & 0xf0;
    const key = `${channel}:${bytes[1]}`;
    if (kind === 0x90 && bytes[2] > 0) this.gsNotes.add(key);
    else if (kind === 0x80 || kind === 0x90) this.gsNotes.delete(key);
    else if (kind === 0xc0) {
      const bank = (cc: number) => this.gsControls.get(`${channel}:${cc}`) ?? 0;
      this.gsSounds.set(channel, `${bytes[1] + 1}/${bank(CC.bankMsb)}/${bank(CC.bankLsb)}`);
    } else if (kind === 0xb0) {
      const [, controller, value] = bytes;
      this.gsControls.set(key, value);
      if (controller === CC.localControl) this.localControl = value >= 64;
      // Assumed, and checked by HARDWARE_TESTS K6: the piano's own sound listens on channel 1 too.
      if (controller === CC.sustain && channel === 1) this.panelPedal = value >= 64;
      if (controller === CC.sustain) {
        if (value >= 64) this.gsSustain.add(channel);
        else this.gsSustain.delete(channel);
      }
      if (controller === CC.resetControllers) this.gsSustain.delete(channel);
      if (controller === CC.allNotesOff || controller === CC.allSoundOff) {
        for (const k of [...this.gsNotes]) if (k.startsWith(`${channel}:`)) this.gsNotes.delete(k);
      }
    }
  }

  private answer(bytes: Bytes): void {
    if (this.random() >= this.options.dropRate) this.reply(bytes);
  }

  private reply(bytes: Bytes): void {
    if (this.silent) return;
    const [min, max] = this.options.latencyMs;
    // Delays vary but messages never overtake each other.
    const now = performance.now();
    this.lastDelivery = Math.max(this.lastDelivery, now + min + this.random() * (max - min));
    setTimeout(() => this.onSend(bytes), this.lastDelivery - now);
  }

  private loadDefaults(): void {
    this.memory.clear();
    for (const name of PARAM_NAMES) {
      const value = DEFAULT_STATE[name];
      if (value !== undefined) this.store(name, encodeParam(name, value as never));
    }
  }

  private store(name: ParamName, data: ArrayLike<number>): void {
    if (name === 'recorderPlay' && (data[0] === 1) !== (this.songSince !== null)) this.moveSong(this.songPosition, data[0] === 1);
    for (let i = 0; i < data.length; i++) this.memory.set(addressAdd(paramDef(name).address, i), data[i]);
  }

  private read(address: number, size: number): Bytes {
    return Uint8Array.from({ length: size }, (_, i) => this.memory.get(addressAdd(address, i)) ?? 0);
  }
}

function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
