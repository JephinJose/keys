import { useRef, useState } from 'preact/hooks';
import type { PresetColor } from '../presets/preset';

export interface OrderItem {
  id: string;
  name: string;
  color: PresetColor;
}

/** Drag a handle, or use the arrows. `to` is the position among the other items. */
export function OrderList({ items, move, remove, numbered }: {
  items: OrderItem[];
  move: (id: string, to: number) => void;
  remove?: (id: string) => void;
  numbered?: boolean;
}) {
  const list = useRef<HTMLOListElement>(null);
  /** While dragging: which item, and where it would land. */
  const [drag, setDrag] = useState<{ id: string; to: number } | null>(null);
  const shown = [...items];
  if (drag) {
    const from = shown.findIndex((e) => e.id === drag.id);
    if (from >= 0) shown.splice(drag.to, 0, ...shown.splice(from, 1));
  }
  /** The row under the finger. Rows are equally high, so the list does not jitter while it reorders. */
  const rowAt = (y: number): number => {
    const box = list.current!.getBoundingClientRect();
    return Math.max(0, Math.min(items.length - 1, Math.floor(((y - box.top) / box.height) * items.length)));
  };
  return (
    <ol class="order" ref={list}>
      {shown.map(({ id, name, color }, i) => (
        <li key={id} class={`c-${color}`} data-dragging={drag?.id === id}>
          <span class="handle" aria-hidden="true"
            onPointerDown={(e) => {
              e.preventDefault();
              e.currentTarget.setPointerCapture(e.pointerId);
              setDrag({ id, to: i });
            }}
            onPointerMove={(e) => {
              if (drag?.id !== id) return;
              const to = rowAt(e.clientY);
              if (to !== drag.to) setDrag({ ...drag, to });
            }}
            onPointerUp={() => {
              if (drag?.id === id) move(id, drag.to);
              setDrag(null);
            }}
            onPointerCancel={() => setDrag(null)}>≡</span>
          <span class="song">{numbered && `${i + 1}. `}{name || 'Untitled'}</span>
          <button type="button" class="small" aria-label={`Move ${name} up`} disabled={i === 0} onClick={() => move(id, i - 1)}>↑</button>
          <button type="button" class="small" aria-label={`Move ${name} down`} disabled={i === items.length - 1} onClick={() => move(id, i + 1)}>↓</button>
          {remove && <button type="button" class="small" aria-label={`Remove ${name}`} onClick={() => remove(id)}>✕</button>}
        </li>
      ))}
    </ol>
  );
}
