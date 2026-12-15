import { useLayoutEffect, useRef, useState } from 'preact/hooks';

/**
 * Nothing scrolls: the element's content flows into columns (class `paged`), and ‹ › at the top
 * turns a screenful at a time, like the pages of a car's display. Put the returned pager anywhere inside.
 */
export function usePager<T extends HTMLElement = HTMLElement>() {
  // A callback ref: the element may come later than the component, as on the Tone page.
  const ref = useRef<T | null>(null);
  const [el, setEl] = useState<T | null>(null);
  const attach = (node: T | null) => { ref.current = node; if (node !== el) setEl(node); };
  const [page, setPage] = useState(0);
  const [pages, setPages] = useState(1);
  const step = (el: HTMLElement) => el.clientWidth + (parseFloat(getComputedStyle(el).columnGap) || 0);
  useLayoutEffect(() => {
    if (!el) return;
    const measure = () => setPages(Math.max(1, Math.round((el.scrollWidth + step(el) - el.clientWidth) / step(el))));
    measure();
    const size = new ResizeObserver(measure);
    size.observe(el);
    const content = new MutationObserver(measure);
    content.observe(el, { childList: true, subtree: true, characterData: true });
    return () => { size.disconnect(); content.disconnect(); };
  }, [el]);
  const at = Math.min(page, pages - 1);
  useLayoutEffect(() => { if (ref.current) ref.current.scrollLeft = at * step(ref.current); });
  const pager = pages > 1 && (
    <div class="bank pager" role="group" aria-label="Pages">
      <button type="button" aria-label="Previous page" disabled={at === 0} onClick={() => setPage(at - 1)}>‹</button>
      <span>{at + 1}/{pages}</span>
      <button type="button" aria-label="Next page" disabled={at === pages - 1} onClick={() => setPage(at + 1)}>›</button>
    </div>
  );
  /** To the page with the element that matches, or the first page. */
  const show = (selector: string) => {
    const target = el?.querySelector(selector);
    if (!el || !target) return setPage(0);
    const from = el.getBoundingClientRect().left - el.scrollLeft;
    setPage(Math.max(0, Math.floor((target.getBoundingClientRect().left - from + 1) / step(el))));
  };
  return [attach, pager, show] as const;
}
