import { useEffect, useRef, useState } from 'preact/hooks';
import type { PianoSession } from '../piano/session';
import { sectionAt, touchGain, type Section, type Sections } from '../presets/expanded';
import { sectionName } from '../multisplit/setup';

/** From the softest strike to the hardest, as musicians write it. */
const MARKS = ['pp', 'p', 'mp', 'mf', 'f', 'ff'];
const STEPS = Array.from({ length: 127 }, (_, i) => i + 1);
const place = (velocity: number): string => `${((velocity - 1) / 126) * 100}%`;

/** How loud each level is, from a soft strike on the left to a hard one on the right. A line shows the last key struck. */
export function TouchGraph({ setup, index, names, chosen, choose, session, move }: {
  setup: Sections;
  /** The section shown. */
  index: number;
  names: string[];
  chosen: number;
  choose: (level: number) => void;
  session: PianoSession;
  move: (point: number, to: number) => void;
}) {
  const section: Section = setup.sections[index];
  const touch = section.touch!;
  const box = useRef<HTMLDivElement>(null);
  const line = useRef<HTMLDivElement>(null);
  const [dragging, setDragging] = useState<number | null>(null);
  const shown = useRef({ setup, index });
  shown.current = { setup, index };
  // Drawn past Preact: the same thread passes the notes on to the piano.
  useEffect(() => session.onMessage((msg) => {
    const at = line.current;
    if (!at || (msg[0] & 0xf0) !== 0x90 || msg[2] === 0 || sectionAt(shown.current.setup, msg[1]) !== shown.current.index) return;
    at.style.left = place(msg[2]);
    at.dataset.velocity = String(msg[2]);
    at.dataset.side = msg[2] > 105 ? 'left' : 'right'; // the number stays inside the graph
  }), [session]);
  const edges = [1, ...touch.points, 127];
  const drag = (point: number) => (e: PointerEvent) => {
    if (!e.buttons || !box.current) return;
    const { left, width } = box.current.getBoundingClientRect();
    move(point, 1 + ((e.clientX - left) / width) * 126);
  };
  return (
    <div class="tt-graph">
      <div class="tt-box" ref={box}>
        <svg viewBox="0 0 126 100" preserveAspectRatio="none" role="img"
          aria-label={section.layers.length === 1 ? `${sectionName(section)} at every strength` : `Louder and softer: ${names.join(', ')}`}>
          {section.layers.map((layer, level) => (
            <path key={layer.id} class={`tt-level l${level}`} data-on={level === chosen}
              d={`M0 100 ${STEPS.map((v) => `L${v - 1} ${(100 - 88 * touchGain(touch, level, v)).toFixed(1)}`).join(' ')} L126 100 Z`} />
          ))}
        </svg>
        {section.layers.map((layer, level) => (
          <button type="button" key={layer.id} class="tt-name" aria-label={`Level ${level + 1}: ${names[level]}`} aria-pressed={level === chosen}
            style={{ left: place(edges[level]), width: `calc(${place(edges[level + 1])} - ${place(edges[level])})` }} onClick={() => choose(level)}>{names[level]}</button>
        ))}
        <div class="tt-now" ref={line} aria-hidden="true" />
        {/* For fingers only. The buttons below do the same, step by step. */}
        {touch.points.map((point, i) => (
          <div key={i} class="ms-handle" aria-hidden="true" data-point={i} style={{ left: place(point) }}
            onPointerDown={(e) => { e.currentTarget.setPointerCapture(e.pointerId); setDragging(i); }}
            onPointerMove={drag(i)} onPointerUp={() => setDragging(null)} onPointerCancel={() => setDragging(null)}>
            {dragging === i && <b>{point}</b>}
          </div>
        ))}
      </div>
      <div class="tt-marks" aria-hidden="true">{MARKS.map((m) => <i key={m}>{m}</i>)}</div>
    </div>
  );
}
