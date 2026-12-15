import { useState } from 'preact/hooks';
import type { KeysApp } from '../app';
import { linkType } from '../link';
import { Connection } from './Connection';
import { StatusPill } from './MainScreen';
import { HoldButton } from './stage/HoldButton';

/**
 * A thin strip across the top, like a menu bar: the way back, the pages, the link and Panic.
 * Small things live here, so the screen below is free for playing.
 */
export function TopBar({ app, back, goConnect }: { app: KeysApp; back?: () => void; goConnect: () => void }) {
  const { stage, rig: { guard, recaller, transport } } = app;
  const [panicked, setPanicked] = useState(false);
  return (
    <header class="topbar">
      {back && <button type="button" class="back" aria-label="Back" onClick={back}>‹ Back</button>}
      <span class="topbar-gap" />
      {/* Over a cable this is how hidden sounds always play, so it is not news. */}
      {guard.active && linkType(transport) !== 'USB' && (
        <button type="button" class="chip" onClick={() => { stage.letGo(); recaller.letGo(); }}>Back to piano</button>
      )}
      <Connection app={app} fallback={goConnect} />
      <button type="button" class="link" onClick={goConnect}><StatusPill app={app} /></button>
      <HoldButton ms={500} class="panic" onHold={() => { app.panic(); setPanicked(true); setTimeout(() => setPanicked(false), 2500); }}>
        {panicked ? 'All sound stopped' : 'Hold: Panic'}
      </HoldButton>
    </header>
  );
}
