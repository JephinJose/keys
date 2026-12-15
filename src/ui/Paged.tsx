import { useLayoutEffect, useRef, useState } from 'preact/hooks';

/**
 * Nothing scrolls: the element's content flows into columns (class `paged`), and ‹ › at the top
 * turns a screenful at a time, like the pages of a car's display. Put the returned pager anywhere inside.
 */
export function usePager<T extends HTMLElement = HTMLElement>() {
  const ref = useRef<T>(null);
  const [page, setPage] = useState(0);
  const [pages, setPages] = useState(1);
  const step = (el: HTMLElement) => el.clientWidth + (parseFloat(getComputedStyle(el).columnGap) || 0);
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const measure = () => setPages(Math.max(1, Math.round((el.scrollWidth + step(el) - el.clientWidth) / step(el))));
    measure();
    const size = new ResizeObserver(measure);
    size.observe(el);
    const content = new MutationObserver(measure);
    content.observe(el, { childList: true, subtree: true, characterData: true });
    return () => { size.disconnect(); content.disconnect(); };
  }, []);
  const at = Math.min(page, pages - 1);
  useLayoutEffect(() => { if (ref.current) ref.current.scrollLeft = at * step(ref.current); });
  const pager = pages > 1 && (
    <div class="bank pager" role="group" aria-label="Pages">
      <button type="button" aria-label="Previous page" disabled={at === 0} onClick={() => setPage(at - 1)}>‹</button>
      <span>{at + 1}/{pages}</span>
      <button type="button" aria-label="Next page" disabled={at === pages - 1} onClick={() => setPage(at + 1)}>›</button>
    </div>
  );
  return [ref, pager] as const;
}
