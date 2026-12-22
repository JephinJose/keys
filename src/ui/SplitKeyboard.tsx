import { useRef, useState } from 'preact/hooks';
import type { KeyTracker } from '../piano/keyTracker';
import { HIGHEST, LOWEST, firstKey, lastKey, sectionName, type Sections } from '../multisplit/setup';
import { KeyboardStrip, splitShare } from './KeyboardStrip';
import { noteName } from './labels';

const WHITES = Array.from({ length: HIGHEST - LOWEST + 1 }, (_, i) => LOWEST + i).filter((n) => ![1, 3, 6, 8, 10].includes(n % 12));
const percent = (share: number): string => `${share * 100}%`;

/** The keys, with a coloured bar over each section. With `move`, a handle on every split point. */
export function SplitKeyboard({ setup, keys, chosen, choose, move }: {
  setup: Sections;
  keys: KeyTracker;
  chosen?: number;
  /** Leave out to only show the sections. */
  choose?: (section: number) => void;
  /** Split point `index` was dragged to this key. */
  move?: (index: number, to: number) => void;
}) {
  const box = useRef<HTMLDivElement>(null);
  const [dragging, setDragging] = useState<number | null>(null);
  const drag = (index: number) => (e: PointerEvent) => {
    if (!e.buttons || !box.current) return;
    const { left, width } = box.current.getBoundingClientRect();
    const at = Math.round(((e.clientX - left) / width) * WHITES.length);
    move?.(index, WHITES[Math.max(0, Math.min(WHITES.length - 1, at))]);
  };
  const start = (index: number) => splitShare(firstKey(setup, index));
  const end = (index: number) => (index === setup.splits.length ? 1 : splitShare(setup.splits[index]));
  return (
    <div class="ms-keys">
      <div class="ms-sections" role="group" aria-label="Sections">
        {setup.sections.map((section, i) => {
          const place = { left: percent(start(i)), width: percent(end(i) - start(i)) };
          return choose ? (
            <button type="button" key={section.id} class={`ms-section s${i}`} aria-pressed={i === chosen}
              aria-label={`Section ${i + 1}: ${sectionName(section)}, ${noteName(firstKey(setup, i))} to ${noteName(lastKey(setup, i))}`}
              style={place} onClick={() => choose(i)}>
              {sectionName(section)}
            </button>
          ) : <span key={section.id} class={`ms-section s${i}`} style={place}>{sectionName(section)}</span>;
        })}
      </div>
      <div class="ms-bed" ref={box}>
        <KeyboardStrip split={null} keys={keys} />
        {setup.sections.map((section, i) => (
          <span key={section.id} class={`ms-tint s${i}`} style={{ left: percent(start(i)), width: percent(end(i) - start(i)) }} />
        ))}
        {/* For fingers only. From and To in the section's own box do the same, one key at a time. */}
        {move && setup.splits.map((split, i) => (
          <div key={i} class="ms-handle" aria-hidden="true" data-split={i} style={{ left: percent(splitShare(split)) }}
            onPointerDown={(e) => { e.currentTarget.setPointerCapture(e.pointerId); setDragging(i); }}
            onPointerMove={drag(i)} onPointerUp={() => setDragging(null)} onPointerCancel={() => setDragging(null)}>
            {dragging === i && <b>{noteName(split)}</b>}
          </div>
        ))}
      </div>
    </div>
  );
}
