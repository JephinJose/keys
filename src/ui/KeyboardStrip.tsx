import { useEffect, useRef, useState } from 'preact/hooks';
import type { KeyTracker } from '../piano/keyTracker';
import { noteName } from './labels';

const [LOW, HIGH] = [21, 108];
const BLACK = [1, 3, 6, 8, 10];
const isBlack = (n: number) => BLACK.includes(n % 12);
const ALL = Array.from({ length: HIGH - LOW + 1 }, (_, i) => LOW + i);
const WHITES = ALL.filter((n) => !isBlack(n));
const BLACKS = ALL.filter(isBlack);
const W = 10;
const CS = WHITES.filter((n) => n % 12 === 0);
/** Left edge of a key in the drawing. */
const x = (note: number): number => (isBlack(note) ? (WHITES.indexOf(note - 1) + 1) * W - 3 : WHITES.indexOf(note) * W);

/** Share of the keyboard, 0..1, to the left of a split. */
export const splitShare = (split: number): number =>
  WHITES.filter((n) => n < split).length / WHITES.length;

/**
 * The 88 keys, coloured by the sound each side plays. Keys that are down light up.
 * With `onSplit`, touch a key to split there.
 */
export function KeyboardStrip({ split, keys, onSplit, min = LOW + 1, max = HIGH }: {
  split: number | null;
  keys?: KeyTracker;
  onSplit?: (note: number) => void;
  min?: number;
  max?: number;
}) {
  const svg = useRef<SVGSVGElement>(null);
  // Drawn past Preact and at most once per frame: the same thread passes the notes on to the piano.
  useEffect(() => {
    if (!keys || !svg.current) return;
    const rects = new Map([...svg.current.querySelectorAll<SVGRectElement>('[data-note]')].map((r) => [Number(r.dataset.note), r]));
    const lit = new Set<number>();
    let frame = 0;
    const draw = () => {
      frame = 0;
      for (const n of lit) if (!keys.held.has(n)) { rects.get(n)?.removeAttribute('data-down'); lit.delete(n); }
      for (const n of keys.held) if (!lit.has(n)) { rects.get(n)?.setAttribute('data-down', ''); lit.add(n); }
    };
    const stop = keys.onChange(() => { frame ||= requestAnimationFrame(draw); });
    draw();
    return () => {
      stop();
      cancelAnimationFrame(frame);
      for (const n of lit) rects.get(n)?.removeAttribute('data-down');
    };
  }, [keys]);

  // While a finger slides along the keys, the split point shows large on the right.
  const [sliding, setSliding] = useState(false);
  const side = (note: number) => (split !== null && note < split ? 'left' : 'right');
  const pick = (e: PointerEvent & { currentTarget: SVGSVGElement }) => {
    const box = e.currentTarget.getBoundingClientRect();
    const white = WHITES[Math.max(0, Math.min(WHITES.length - 1, Math.floor(((e.clientX - box.left) / box.width) * WHITES.length)))];
    const note = Math.max(min, Math.min(max, white));
    if (note !== split) onSplit?.(note);
  };
  return (
    <>
    <div class={`keyboard ${onSplit ? 'touchable' : ''}`}>
    <svg ref={svg} class="keys" viewBox={`0 0 ${WHITES.length * W} 60`} preserveAspectRatio="none"
      role="img" aria-label={split === null ? 'One sound on all keys' : `Split at ${noteName(split)}`}
      onPointerDown={onSplit && ((e) => { e.currentTarget.setPointerCapture(e.pointerId); setSliding(true); pick(e); })}
      onPointerMove={onSplit && ((e) => { if (e.buttons) pick(e); })}
      onPointerUp={onSplit && (() => setSliding(false))} onPointerCancel={onSplit && (() => setSliding(false))}>
      {WHITES.map((n) => <rect key={n} data-note={n} class={`white ${side(n)}`} x={x(n) + 0.4} y={0} width={W - 0.8} height={60} rx={1.2} />)}
      {split !== null && <rect class="split-mark" x={x(isBlack(split) ? split + 1 : split) - 0.9} y={0} width={1.8} height={60} />}
      {BLACKS.map((n) => <rect key={n} data-note={n} class={`black ${side(n)}`} x={x(n)} y={0} width={6} height={37} rx={0.8} />)}
    </svg>
    {/* Over the drawing, which stretches to fit, so the letters keep their shape. */}
    <div class="octaves" aria-hidden="true">
      {CS.map((n) => <span key={n} style={{ left: `${(x(n) / (WHITES.length * W)) * 100}%`, width: `${100 / WHITES.length}%` }}>{noteName(n)}</span>)}
    </div>
    </div>
    {sliding && split !== null && (
      <div class="split-overlay" aria-live="polite">
        <small>Split at</small>
        <strong key={split}>{noteName(split)}</strong>
        <span><b class="left">Left</b> up to {noteName(split - 1)} · <b class="right">Right</b> from {noteName(split)}</span>
      </div>
    )}
    </>
  );
}
