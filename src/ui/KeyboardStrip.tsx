import { noteName } from './labels';

const [LOW, HIGH] = [21, 108];
const BLACK = [1, 3, 6, 8, 10];
const isBlack = (n: number) => BLACK.includes(n % 12);
const WHITES = Array.from({ length: HIGH - LOW + 1 }, (_, i) => LOW + i).filter((n) => !isBlack(n));
const BLACKS = Array.from({ length: HIGH - LOW + 1 }, (_, i) => LOW + i).filter(isBlack);
const W = 10;
/** Left edge of a key in the drawing. */
const x = (note: number): number => (isBlack(note) ? (WHITES.indexOf(note - 1) + 1) * W - 3 : WHITES.indexOf(note) * W);

/** The 88 keys, coloured by the sound each side plays. With `onSplit`, touch a key to split there. */
export function KeyboardStrip({ split, onSplit, min = LOW + 1, max = HIGH }: {
  split: number | null;
  onSplit?: (note: number) => void;
  min?: number;
  max?: number;
}) {
  const side = (note: number) => (split !== null && note < split ? 'left' : 'right');
  const pick = (e: PointerEvent & { currentTarget: SVGSVGElement }) => {
    const box = e.currentTarget.getBoundingClientRect();
    const white = WHITES[Math.max(0, Math.min(WHITES.length - 1, Math.floor(((e.clientX - box.left) / box.width) * WHITES.length)))];
    const note = Math.max(min, Math.min(max, white));
    if (note !== split) onSplit?.(note);
  };
  return (
    <svg class={`keyboard ${onSplit ? 'touchable' : ''}`} viewBox={`0 0 ${WHITES.length * W} 60`} preserveAspectRatio="none"
      role="img" aria-label={split === null ? 'One sound on all keys' : `Split at ${noteName(split)}`}
      onPointerDown={onSplit && ((e) => { e.currentTarget.setPointerCapture(e.pointerId); pick(e); })}
      onPointerMove={onSplit && ((e) => { if (e.buttons) pick(e); })}>
      {WHITES.map((n) => <rect key={n} class={`white ${side(n)}`} x={x(n) + 0.5} y={0} width={W - 1} height={60} rx={1.5} />)}
      {BLACKS.map((n) => <rect key={n} class="black" x={x(n)} y={0} width={6} height={36} rx={1} />)}
    </svg>
  );
}
