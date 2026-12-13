import { useEffect, useReducer, useState } from 'preact/hooks';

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
