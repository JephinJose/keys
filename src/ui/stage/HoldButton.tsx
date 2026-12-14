import type { ComponentChildren } from 'preact';
import { useEffect, useRef, useState } from 'preact/hooks';

/** Only acts after being held, so a stray touch does nothing. */
export function HoldButton({ ms, onHold, class: className = '', children }: {
  ms: number;
  onHold: () => void;
  class?: string;
  children: ComponentChildren;
}) {
  const [holding, setHolding] = useState(false);
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const stop = () => {
    clearTimeout(timer.current);
    timer.current = undefined;
    setHolding(false);
  };
  const start = () => {
    if (timer.current) return;
    setHolding(true);
    timer.current = setTimeout(() => {
      stop();
      onHold();
    }, ms);
  };
  useEffect(() => stop, []);
  return (
    <button type="button" class={`hold ${className}`} data-holding={holding} style={{ '--hold': `${ms}ms` }}
      onPointerDown={(e) => {
        if (e.button !== 0) return;
        // Keep the press even if the finger drifts off the button a little.
        e.currentTarget.setPointerCapture?.(e.pointerId);
        start();
      }}
      onPointerUp={stop} onPointerCancel={stop} onLostPointerCapture={stop}
      onContextMenu={(e) => e.preventDefault()}
      onKeyDown={(e) => e.key === 'Enter' && start()} onKeyUp={stop} onBlur={stop}>
      <span>{children}</span>
    </button>
  );
}
