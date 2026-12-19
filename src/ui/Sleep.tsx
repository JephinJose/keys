import { useEffect, useRef, useState } from 'preact/hooks';
import type { KeysApp } from '../app';
import type { ScreenAwake } from '../stage/wakeLock';

const IDLE_MS = 30_000;

/**
 * The device never locks while Keys is open. A web page cannot switch the display off,
 * so after 30 s without a key, a pedal or a touch the screen goes black, which on OLED
 * is the same as off. A key, a pedal or a touch brings it back; that touch does nothing else.
 */
export function Sleep({ app, awake, paused = false }: { app: KeysApp; awake: ScreenAwake; paused?: boolean }) {
  const [asleep, setAsleep] = useState(false);
  const sleeping = useRef(false);
  sleeping.current = asleep;
  const pausedRef = useRef(paused);
  pausedRef.current = paused;
  const { keys } = app.rig;
  useEffect(() => awake.start(), [awake]);
  useEffect(() => {
    let last = Date.now();
    let swallow = false;
    const wake = () => { last = Date.now(); if (sleeping.current) setAsleep(false); };
    const touch = (e: Event) => {
      if (sleeping.current) { e.preventDefault(); e.stopPropagation(); swallow = true; }
      wake();
    };
    const click = (e: Event) => { if (swallow) { swallow = false; e.preventDefault(); e.stopPropagation(); } };
    const stop = keys.onChange(wake);
    const tick = setInterval(() => {
      if (pausedRef.current) last = Date.now();
      else if (!sleeping.current && Date.now() - last > IDLE_MS) setAsleep(true);
    }, 1000);
    window.addEventListener('pointerdown', touch, true);
    window.addEventListener('keydown', touch, true);
    window.addEventListener('click', click, true);
    return () => {
      stop();
      clearInterval(tick);
      window.removeEventListener('pointerdown', touch, true);
      window.removeEventListener('keydown', touch, true);
      window.removeEventListener('click', click, true);
    };
  }, [keys]);
  return asleep ? <div class="sleep" aria-hidden="true" /> : null;
}
