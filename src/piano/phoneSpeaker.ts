import type { Bytes } from '../protocol/bytes';
import { CC } from '../protocol/channel';

/** Plays MIDI messages on this device. `start` must run inside a tap: browsers only allow sound after one. */
export interface Speaker {
  /** False when this device cannot make sound. */
  start(): boolean;
  play(msg: Bytes): void;
  /** Lets every note fade out quickly. */
  silence(): void;
}

/** More notes than this and the oldest is let go: a phone has little to spare. */
const MAX_VOICES = 32;
/** Overtones of a struck string: frequency ratio, loudness, and how much faster than the note it fades. */
const PARTIALS: readonly (readonly [number, number, number])[] = [[1, 1, 1], [2, 0.4, 0.55], [3, 0.18, 0.35], [4.02, 0.08, 0.25]];
const RELEASE_S = 0.12;

interface Voice {
  key: string;
  out: GainNode;
  oscillators: OscillatorNode[];
  /** The key is up, but the sustain pedal holds it. */
  held: boolean;
  done: boolean;
}

type AudioContextClass = typeof AudioContext;
const contextClass = (): AudioContextClass | undefined =>
  typeof window === 'undefined'
    ? undefined
    : window.AudioContext ?? (window as unknown as { webkitAudioContext?: AudioContextClass }).webkitAudioContext;

/**
 * A small piano voice made with Web Audio, for when no piano is connected. Built from a few
 * decaying overtones and a filter that closes as the note dies away, so it needs no sound files
 * and works offline. The context is made on the first tap and kept.
 */
export class PhoneSpeaker implements Speaker {
  private context: AudioContext | null = null;
  private input: GainNode | null = null;
  private voices: Voice[] = [];
  /** Sustain pedal per channel. */
  private readonly pedal = new Set<number>();

  start(): boolean {
    try {
      if (!this.context) {
        const Context = contextClass();
        if (!Context) return false;
        // iOS: play also with the ringer switched to silent, like a music app.
        const session = (navigator as unknown as { audioSession?: { type: string } }).audioSession;
        if (session) session.type = 'playback';
        const context = new Context();
        const input = context.createGain();
        input.gain.value = 0.8;
        // Many notes at once must not clip.
        const limiter = context.createDynamicsCompressor();
        limiter.threshold.value = -12;
        limiter.ratio.value = 6;
        input.connect(limiter).connect(context.destination);
        this.context = context;
        this.input = input;
      }
      // Suspended until a tap, and again after a call or a trip to another app.
      if (this.context.state !== 'running') void this.context.resume().catch(() => {});
      return true;
    } catch (error) {
      console.warn('No sound on this device', error);
      return false;
    }
  }

  play(msg: Bytes): void {
    if (!this.context) return;
    try {
      const kind = msg[0] & 0xf0;
      const channel = msg[0] & 0x0f;
      if (kind === 0x90 && msg[2] > 0) this.noteOn(channel, msg[1], msg[2]);
      else if (kind === 0x80 || kind === 0x90) this.noteOff(channel, msg[1]);
      else if (kind === 0xb0 && msg[1] === CC.sustain) this.sustain(channel, msg[2] >= 64);
      else if (kind === 0xb0 && (msg[1] === CC.allNotesOff || msg[1] === CC.allSoundOff)) this.silence();
    } catch (error) {
      // A note that cannot be played must never stop the rest of the take.
      console.warn('Could not play a note', error);
    }
  }

  silence(): void {
    this.pedal.clear();
    for (const voice of this.voices) this.release(voice, 0.04);
  }

  private noteOn(channel: number, note: number, velocity: number): void {
    const context = this.context!;
    const key = `${channel}:${note}`;
    for (const voice of this.voices) if (voice.key === key) this.release(voice, 0.03); // struck again
    const live = this.voices.filter((v) => !v.done);
    if (live.length >= MAX_VOICES) this.release(live[0], 0.03);

    const t = context.currentTime;
    const frequency = 440 * 2 ** ((note - 69) / 12);
    // Low strings ring for seconds, high ones die away quickly.
    const decay = Math.max(0.8, Math.min(6, 6 - (note - 21) * 0.06));
    const level = 0.22 * (velocity / 127) ** 1.6;

    const out = context.createGain();
    out.gain.setValueAtTime(0, t);
    out.gain.linearRampToValueAtTime(level, t + 0.004);
    out.gain.setTargetAtTime(0, t + 0.004, decay / 4);
    // Bright when struck, mellower as it fades; harder notes are brighter.
    const filter = context.createBiquadFilter();
    filter.type = 'lowpass';
    filter.Q.value = 0.5;
    filter.frequency.setValueAtTime(Math.min(16_000, frequency * 6 + velocity * 40), t);
    filter.frequency.setTargetAtTime(Math.min(16_000, frequency * 2), t, decay / 3);
    filter.connect(out).connect(this.input!);

    const end = t + decay * 2;
    const oscillators = PARTIALS.filter(([ratio]) => frequency * ratio < 18_000).map(([ratio, gain, fade]) => {
      const osc = context.createOscillator();
      osc.frequency.value = frequency * ratio;
      const partial = context.createGain();
      partial.gain.setValueAtTime(gain, t);
      partial.gain.setTargetAtTime(0, t, (decay * fade) / 4);
      osc.connect(partial).connect(filter);
      osc.start(t);
      osc.stop(end);
      return osc;
    });
    const voice: Voice = { key, out, oscillators, held: false, done: false };
    oscillators[0].onended = () => {
      out.disconnect();
      voice.done = true;
      this.voices = this.voices.filter((v) => v !== voice);
    };
    this.voices.push(voice);
  }

  private noteOff(channel: number, note: number): void {
    const key = `${channel}:${note}`;
    for (const voice of this.voices) {
      if (voice.key !== key || voice.done || voice.held) continue;
      if (this.pedal.has(channel)) voice.held = true;
      else this.release(voice);
    }
  }

  private sustain(channel: number, down: boolean): void {
    if (down) return void this.pedal.add(channel);
    this.pedal.delete(channel);
    for (const voice of this.voices) if (voice.held && voice.key.startsWith(`${channel}:`)) this.release(voice);
  }

  private release(voice: Voice, seconds = RELEASE_S): void {
    if (voice.done) return;
    voice.done = true;
    voice.held = false;
    const t = this.context!.currentTime;
    const { gain } = voice.out;
    const now = gain.value;
    gain.cancelScheduledValues(t);
    gain.setValueAtTime(now, t);
    gain.setTargetAtTime(0, t, seconds / 3);
    for (const osc of voice.oscillators) {
      try {
        osc.stop(t + seconds * 2);
      } catch {
        // Already stopped.
      }
    }
  }
}
