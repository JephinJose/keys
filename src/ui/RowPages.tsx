import { useLayoutEffect, useRef, useState } from 'preact/hooks';

/**
 * Pages for a list of equal rows: as many as fit whole, and never half a row. All rows stay in the page and the
 * others are hidden, so what was typed in them is kept. Turns to the row in `follow` whenever that changes.
 */
export function useRowPages(count: number, follow: number | null) {
  const ref = useRef<HTMLOListElement>(null);
  const [fit, setFit] = useState(1);
  const [page, setPage] = useState(0);
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const measure = () => {
      const row = el.querySelector<HTMLElement>('li:not([hidden])');
      if (!row) return;
      const gap = parseFloat(getComputedStyle(row).marginBottom) || 0;
      // The gap below the last row does not have to fit.
      setFit(Math.max(1, Math.floor((el.clientHeight + gap + 0.5) / (row.offsetHeight + gap))));
    };
    measure();
    const size = new ResizeObserver(measure);
    size.observe(el);
    return () => size.disconnect();
  }, [count > 0]);
  useLayoutEffect(() => { if (follow !== null) setPage(Math.floor(follow / fit)); }, [follow, fit]);
  const pages = Math.max(1, Math.ceil(count / fit));
  const at = Math.min(page, pages - 1);
  const pager = pages > 1 && (
    <div class="bank pager" role="group" aria-label="Pages">
      <button type="button" aria-label="Previous page" disabled={at === 0} onClick={() => setPage(at - 1)}>‹</button>
      <span>{at + 1}/{pages}</span>
      <button type="button" aria-label="Next page" disabled={at === pages - 1} onClick={() => setPage(at + 1)}>›</button>
    </div>
  );
  return { ref, pager, visible: (index: number) => Math.floor(index / fit) === at };
}
