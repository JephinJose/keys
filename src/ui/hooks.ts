import { useEffect, useReducer, useRef, useState } from 'preact/hooks';

/** Re-render whenever any of the sources fires. Bursts are merged into one frame. */
export function useChanges(...sources: ((fn: () => void) => () => void)[]): void {
  const [, redraw] = useReducer((n: number) => n + 1, 0);
  useEffect(() => {
    let frame = 0;
    const schedule = () => {
      frame ||= requestAnimationFrame(() => {
        frame = 0;
        redraw(undefined);
      });
    };
    const stop = sources.map((source) => source(schedule));
    schedule(); // something may have changed between render and effect
    return () => {
      stop.forEach((f) => f());
      cancelAnimationFrame(frame);
    };
  }, sources);
}

/** Runs one async job at a time and turns failures into a message. */
export function useJob(): { busy: boolean; error: string | null; run: (job: () => Promise<void>) => void } {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const run = (job: () => Promise<void>) => {
    if (busy) return;
    setBusy(true);
    setError(null);
    job()
      .catch((e: unknown) => setError(e instanceof Error ? e.message : 'Something went wrong.'))
      .finally(() => setBusy(false));
  };
  return { busy, error, run };
}

/**
 * Tap does the button's own job; holding for `ms` does `onHold` instead, and the tap is dropped.
 * Spread the result on a button (with the `hold` class for the fill that shows the hold).
 */
export function useHold(ms: number, onHold?: () => void) {
  const [holding, setHolding] = useState(false);
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const fired = useRef(false);
  const stop = () => { clearTimeout(timer.current); timer.current = undefined; setHolding(false); };
  useEffect(() => stop, []);
  if (!onHold) return {};
  return {
    'data-holding': holding,
    style: { '--hold': `${ms}ms` },
    onPointerDown: (e: PointerEvent) => {
      if (e.button !== 0) return;
      fired.current = false;
      setHolding(true);
      timer.current = setTimeout(() => { stop(); fired.current = true; onHold(); }, ms);
    },
    onPointerUp: stop, onPointerCancel: stop, onPointerLeave: stop,
    onContextMenu: (e: Event) => e.preventDefault(),
    onClickCapture: (e: Event) => { if (fired.current) { fired.current = false; e.stopPropagation(); e.preventDefault(); } },
  };
}
