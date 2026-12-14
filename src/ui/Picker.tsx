import type { ComponentChildren } from 'preact';
import { useEffect } from 'preact/hooks';

/** Covers the editor, so the place in the form is still there afterwards. */
export function Picker({ live, close, top, children }: {
  /** The preset is playing, so a tap can be heard at once. */
  live: boolean;
  close: () => void;
  top?: ComponentChildren;
  children: ComponentChildren;
}) {
  useEffect(() => {
    const before = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => { document.body.style.overflow = before; };
  }, []);
  return (
    <div class="picker" role="dialog" aria-label="Choose a sound">
      <div class="picker-top">
        <button type="button" onClick={close}>Done</button>
        {top}
        <p class="hint">{live ? 'Tap a sound and play the piano.' : 'To hear sounds while you choose, connect the piano and tap Play.'}</p>
      </div>
      {children}
    </div>
  );
}
