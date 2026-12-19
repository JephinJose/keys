import type { ComponentType } from 'preact';
import { useEffect, useState } from 'preact/hooks';
import type { KeysApp } from '../../app';

/** Practice is loaded on first visit, so it adds nothing to the start of the app. */
export function LazyPractice({ app }: { app: KeysApp }) {
  const [Screen, setScreen] = useState<ComponentType<{ app: KeysApp }> | null>(null);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    import('./PianoPractice').then((m) => setScreen(() => m.PianoPractice), () => setFailed(true));
  }, []);
  if (Screen) return <Screen app={app} />;
  return <main><p class="hint" role={failed ? 'alert' : 'status'}>{failed ? 'Piano Practice could not load. Check the connection and try again.' : 'Loading…'}</p></main>;
}
