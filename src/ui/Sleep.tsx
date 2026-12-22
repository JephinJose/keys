import { useEffect, useRef, useState } from 'preact/hooks';
import type { KeysApp } from '../app';
import type { ScreenAwake } from '../stage/wakeLock';

const IDLE_MS = 30_000;

/**
 * The device never locks while Keys is open. A web page cannot switch the display off,
 * so after 30 s without a key, a pedal or a touch the screen goes black, which on OLED
 * is the same as off. A key, a pedal or a touch brings it back; that touch does nothing else.
 * It stays on while Keys measures the jumps in a song, as that is a minute of only watching.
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
    // Only the waking touch's own click is eaten. iOS sends no click for a tap on the black
    // screen, so a flag left standing would eat the next real tap: it lapses, and any new touch clears it.
    let swallowUntil = 0;
    const wake = () => { last = Date.now(); if (sleeping.current) setAsleep(false); };
    const touch = (e: Event) => {
      if (sleeping.current) { e.preventDefault(); e.stopPropagation(); swallowUntil = Date.now() + 1000; }
      else if (e.type === 'pointerdown') swallowUntil = 0;
      wake();
    };
    const click = (e: Event) => {
      if (Date.now() < swallowUntil) { swallowUntil = 0; e.preventDefault(); e.stopPropagation(); }
    };
    const stop = keys.onChange(wake);
    const tick = setInterval(() => {
      if (pausedRef.current || app.songs.measuring) last = Date.now();
      else if (!sleeping.current && Date.now() - last > IDLE_MS) setAsleep(true);
    }, 1000);
    window.addEventListener('pointerdown', touch, true);
    window.addEventListener('keydown', touch, true);
    window.addEventListener('click', click, true);
    // Back from choosing a file, which can take longer than the screen stays on.
    window.addEventListener('change', wake, true);
    return () => {
      stop();
      clearInterval(tick);
      window.removeEventListener('pointerdown', touch, true);
      window.removeEventListener('keydown', touch, true);
      window.removeEventListener('click', click, true);
      window.removeEventListener('change', wake, true);
    };
  }, [app, keys]);
  return asleep ? <div class="sleep" aria-hidden="true" /> : null;
}
