import type { ComponentChildren } from 'preact';
import { useEffect, useRef, useState } from 'preact/hooks';
import type { KeysApp } from '../../app';
import { PhoneSpeaker } from '../../piano/phoneSpeaker';
import { noteOff, noteOn } from '../../protocol/channel';
import type { Cue, Practice, Verdict } from '../../practice/engine';
import { useChanges } from '../hooks';

const [LOW, HIGH] = [21, 108];
const isBlack = (n: number) => [1, 3, 6, 8, 10].includes(n % 12);
const WHITES = Array.from({ length: HIGH - LOW + 1 }, (_, i) => LOW + i).filter((n) => !isBlack(n));
/** Left edge and width of a key, in white-key units. */
const keyBox = (n: number): [number, number] =>
  isBlack(n) ? [WHITES.indexOf(n - 1) + 0.68, 0.64] : [WHITES.indexOf(n), 1];
/** Computer keys for testing: the A–L row is white keys from middle C, the row above the black keys. */
const COMPUTER: Record<string, number> = {
  KeyA: 60, KeyW: 61, KeyS: 62, KeyE: 63, KeyD: 64, KeyF: 65, KeyT: 66, KeyG: 67, KeyY: 68, KeyH: 69, KeyU: 70, KeyJ: 71, KeyK: 72, KeyO: 73, KeyL: 74, KeyP: 75,
};
const COLORS = { L: '#64a8ff', R: '#ff9f0a', hit: '#30d158', miss: '#ff6961' };
const LABEL: Partial<Record<Verdict | 'wrong', string>> = { hit: 'Good', early: 'Early', late: 'Late', wrong: 'Wrong note' };
/** Song seconds shown above the keys. */
const AHEAD_S = 3;

export function usePianoStatus(app: KeysApp): string {
  const { session, transport } = app.rig;
  useChanges(app.onRigChange, session.onChange);
  if (session.snapshot.status === 'ready') return transport.kind === 'web-midi' ? 'MIDI connected' : transport.kind === 'demo' ? 'Demo piano' : 'Bluetooth connected';
  if (session.snapshot.status === 'disconnected') return 'No input: tap the keys or use A–L';
  return 'Connecting…';
}

/**
 * Notes fall onto 88 keys. Played keys come from the piano over MIDI, from touches, or from the
 * computer keyboard. Drawn on a canvas once a frame, past Preact.
 */
export function Player({ app, practice, metronome, onEnd, children }: {
  app: KeysApp;
  /** Null for free play: just the keys. */
  practice: Practice | null;
  metronome: boolean;
  onEnd?: () => void;
  /** More buttons at the end of the row under the keys. */
  children?: ComponentChildren;
}) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const [, redraw] = useState(0);
  const status = usePianoStatus(app);
  /** Sends cues from the buttons: pausing or seeking lets go of the notes the other hand holds. */
  const send = useRef<(cues: Cue[]) => void>(() => {});
  const live = useRef({ held: new Map<number, number>(), flash: { text: '', at: 0 } });

  useEffect(() => {
    const el = canvas.current!;
    const ctx = el.getContext('2d')!;
    const speaker = new PhoneSpeaker();
    const state = live.current;
    const { session } = app.rig;
    const pianoReady = () => app.rig.session.snapshot.status === 'ready';
    /** The piano sounds its own keys; anything else is played on it, or here with no piano. */
    const sound = (midi: number, on: boolean) => {
      try {
        const msg = on ? noteOn(1, midi, 80) : noteOff(1, midi);
        if (pianoReady()) void app.rig.session.queue.send(msg);
        else { speaker.start(); speaker.play(msg); }
      } catch (error) { console.warn('Note not sounded', error); }
    };
    const play = (cues: Cue[]) => { for (const c of cues) sound(c.midi, c.on); };
    send.current = play;
    let click: AudioContext | null = null;
    const clickContext = (): AudioContext | null => {
      try {
        click ??= new (window.AudioContext ?? (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext)();
      } catch { /* no Web Audio here */ }
      return click;
    };
    // iPad and iPhone start sound only inside a tap, and this screen opens after one: the next
    // tap anywhere (Play, a key) wakes the metronome and the built-in piano voice.
    const unlock = () => {
      const c = metronome ? clickContext() : null;
      if (c && c.state !== 'running') void c.resume().catch(() => {});
      if (!pianoReady()) speaker.start();
    };
    addEventListener('pointerdown', unlock, true);
    addEventListener('keydown', unlock, true);
    const tick = (accent: boolean) => {
      try {
        click = clickContext();
        if (!click) return;
        const o = click.createOscillator();
        const g = click.createGain();
        o.frequency.value = accent ? 1600 : 1000;
        g.gain.setValueAtTime(0.25, click.currentTime);
        g.gain.exponentialRampToValueAtTime(0.001, click.currentTime + 0.05);
        o.connect(g).connect(click.destination);
        o.start();
        o.stop(click.currentTime + 0.06);
      } catch { /* no sound here: the metronome stays silent */ }
    };

    const down = (midi: number, velocity: number, fromPiano: boolean) => {
      if (!fromPiano) sound(midi, true);
      state.held.set(midi, velocity);
      if (practice) {
        const v = practice.press(midi);
        const text = LABEL[v];
        if (text) state.flash = { text, at: performance.now() };
      }
    };
    const up = (midi: number, fromPiano: boolean) => {
      if (!state.held.delete(midi)) return;
      if (!fromPiano) sound(midi, false);
    };
    const stopMidi = session.onMessage((m) => {
      const kind = m[0] & 0xf0;
      if (kind === 0x90 && m[2] > 0) down(m[1], m[2], true);
      else if (kind === 0x80 || kind === 0x90) up(m[1], true);
    });

    /** Where the keys start, down the canvas. Free play has nothing falling: the keys take most of it. */
    const keysFrom = practice ? 0.78 : 0.35;
    // Touch: the black keys are on top, in the upper part of the keyboard.
    const keyAt = (x: number, y: number): number | null => {
      const box = el.getBoundingClientRect();
      const top = box.height * keysFrom;
      if (y - box.top < top) return null;
      const u = ((x - box.left) / box.width) * WHITES.length;
      if ((y - box.top - top) / (box.height - top) < 0.62) {
        const black = WHITES.map((w) => w + 1).find((n) => isBlack(n) && n <= HIGH && u >= keyBox(n)[0] && u <= keyBox(n)[0] + keyBox(n)[1]);
        if (black) return black;
      }
      return WHITES[Math.max(0, Math.min(WHITES.length - 1, Math.floor(u)))];
    };
    const pointers = new Map<number, number>();
    const pointer = (e: PointerEvent) => {
      const was = pointers.get(e.pointerId);
      const now = e.type === 'pointerdown' || (e.type === 'pointermove' && was !== undefined) ? keyAt(e.clientX, e.clientY) : null;
      if (now === was) return;
      if (was !== undefined) { pointers.delete(e.pointerId); up(was, false); }
      if (now !== null && now !== undefined) { pointers.set(e.pointerId, now); down(now, 80, false); el.setPointerCapture(e.pointerId); }
    };
    const events = ['pointerdown', 'pointermove', 'pointerup', 'pointercancel'] as const;
    for (const t of events) el.addEventListener(t, pointer);
    const key = (e: KeyboardEvent) => {
      const midi = COMPUTER[e.code];
      if (midi === undefined || e.metaKey || e.ctrlKey || e.altKey || (e.target as HTMLElement).closest?.('input, select, textarea')) return;
      e.preventDefault();
      if (e.type === 'keyup') up(midi, false);
      else if (!e.repeat) down(midi, 80, false);
    };
    addEventListener('keydown', key);
    addEventListener('keyup', key);

    let frame = 0;
    let shown = 0;
    let lastBeat = practice ? Math.floor((practice.time * practice.song.bpm) / 60) : 0;
    const draw = (now: number) => {
      frame = requestAnimationFrame(draw);
      const dpr = devicePixelRatio || 1;
      const w = el.clientWidth;
      const h = el.clientHeight;
      if (el.width !== Math.round(w * dpr) || el.height !== Math.round(h * dpr)) { el.width = Math.round(w * dpr); el.height = Math.round(h * dpr); }
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.clearRect(0, 0, w, h);
      const unit = w / WHITES.length;
      const kbTop = h * keysFrom;

      if (practice) {
        const wasPlaying = practice.playing;
        play(practice.tick(now));
        if (metronome && practice.playing && !practice.waiting) {
          const beat = Math.floor((practice.time * practice.song.bpm) / 60 + 1e-6);
          if (beat !== lastBeat && practice.time >= 0) tick(beat % Math.round(practice.song.beatsPerBar) === 0);
          lastBeat = beat;
        }
        const pps = kbTop / AHEAD_S;
        const y = (t: number) => kbTop - (t - practice.time) * pps;
        ctx.strokeStyle = 'rgba(255,255,255,0.08)';
        for (let b = 0; b <= practice.bars; b++) {
          const by = y(practice.barTime(b));
          if (by < 0 || by > kbTop) continue;
          ctx.beginPath(); ctx.moveTo(0, by); ctx.lineTo(w, by); ctx.stroke();
        }
        for (const n of practice.targets) {
          const top = y(n.end);
          const bottom = y(n.t);
          if (bottom < 0 || top > kbTop || n.verdict === 'skip') continue;
          const [kx, kw] = keyBox(n.midi);
          ctx.globalAlpha = n.mine ? 1 : 0.3;
          ctx.fillStyle = n.verdict === 'miss' ? COLORS.miss : n.verdict === 'pending' || !n.mine ? COLORS[n.hand] : COLORS.hit;
          ctx.beginPath();
          ctx.roundRect(kx * unit + 1, top, kw * unit - 2, Math.max(4, bottom - top), 4);
          ctx.fill();
        }
        ctx.globalAlpha = 1;
        if (wasPlaying && !practice.playing && practice.finished) onEnd?.();
      }

      // Keys: white, then black on top. Held keys light up in the colour of the hand they belong to.
      const lit = (n: number): string | null => {
        if (!state.held.has(n)) return null;
        const t = practice?.targets.find((x) => x.midi === n && x.mine && Math.abs(x.t - practice.time) < 0.5);
        return t ? COLORS[t.hand] : '#bbb';
      };
      const due = new Set(practice?.waiting ? practice.targets.filter((x) => x.mine && x.verdict === 'pending' && Math.abs(x.t - practice.time) < 1e-6).map((x) => x.midi) : []);
      for (const n of WHITES) {
        ctx.fillStyle = lit(n) ?? (due.has(n) ? '#5a4a2a' : '#f2f2f2');
        ctx.fillRect(keyBox(n)[0] * unit + 0.5, kbTop, unit - 1, h - kbTop);
      }
      for (let n = LOW; n <= HIGH; n++) {
        if (!isBlack(n)) continue;
        const [kx, kw] = keyBox(n);
        ctx.fillStyle = lit(n) ?? (due.has(n) ? '#8a6a2a' : '#111');
        ctx.fillRect(kx * unit, kbTop, kw * unit, (h - kbTop) * 0.62);
      }
      ctx.fillStyle = '#ff9f0a';
      ctx.fillRect(0, kbTop - 2, w, 2);
      ctx.fillStyle = '#6e6e73'; // on the white keys
      ctx.font = '600 13px sans-serif';
      for (const c of [36, 48, 60, 72, 84]) ctx.fillText(`C${c / 12 - 1}`, keyBox(c)[0] * unit + 2, h - 6);

      const age = now - state.flash.at;
      if (state.flash.text && age < 600) {
        ctx.globalAlpha = 1 - age / 600;
        ctx.fillStyle = '#fff';
        ctx.font = '700 22px sans-serif';
        ctx.textAlign = 'center';
        ctx.fillText(state.flash.text, w / 2, kbTop - 18);
        ctx.textAlign = 'start';
        ctx.globalAlpha = 1;
      }
      // The controls follow the song a few times a second.
      if (now - shown > 250) { shown = now; redraw((x) => x + 1); }
    };
    frame = requestAnimationFrame(draw);
    return () => {
      cancelAnimationFrame(frame);
      stopMidi();
      for (const t of events) el.removeEventListener(t, pointer);
      removeEventListener('keydown', key);
      removeEventListener('keyup', key);
      removeEventListener('pointerdown', unlock, true);
      removeEventListener('keydown', unlock, true);
      if (practice) play(practice.pause());
      for (const n of state.held.keys()) sound(n, false);
      state.held.clear();
      speaker.silence();
      void click?.close();
    };
  }, [app, practice, metronome]);

  const p = practice;
  return (
    <div class="practice-player">
      <canvas ref={canvas} class="practice-canvas" aria-label="Falling notes and keyboard. Tap keys to play." />
      <div class="practice-controls">
        <p class={`chip ${status.endsWith('connected') || status === 'Demo piano' ? 'ok' : ''}`} role="status" title={status}>{status}</p>
        {p && <>
          <button type="button" class="play" onClick={() => { if (p.playing) send.current(p.pause()); else p.play(performance.now()); redraw((x) => x + 1); }}>
            {p.playing ? 'Pause' : p.time > 0 ? 'Resume' : 'Play'}
          </button>
          <button type="button" class="plain" onClick={() => { send.current(p.restart()); redraw((x) => x + 1); }}>Restart</button>
          <input type="range" aria-label="Position in the song" min={0} max={p.end} step={0.1} value={Math.max(0, p.time)}
            onInput={(e) => send.current(p.seek(Number(e.currentTarget.value)))} />
          <span class="hint where" aria-live="polite">
            {p.waiting ? 'Your turn…' : `Bar ${Math.max(1, p.barAt(Math.max(0, p.time)) + 1)} of ${p.bars}`}
          </span>
          {onEnd && <button type="button" class="plain" onClick={onEnd}>Finish</button>}
        </>}
        {!p && <span class="practice-gap" />}
        {children}
      </div>
    </div>
  );
}
