import { useEffect, useState } from 'preact/hooks';
import type { KeysApp } from '../../app';
import { canPairInApp, openPairingSheet } from '../../host';
import type { Preset } from '../../presets/preset';
import type { SoundStatus } from '../../stage/stage';
import type { ScreenAwake } from '../../stage/wakeLock';
import type { Transport } from '../../transport/types';
import { useChanges } from '../hooks';
import { fieldList, summarize } from '../labels';
import { HoldButton } from './HoldButton';

const RELOCK_MS = 15_000;

const linkName = ({ kind, name }: Transport): string =>
  kind === 'demo' ? 'demo'
  : kind === 'web-bluetooth' || /bluetooth/i.test(name ?? '') ? 'BT'
  : /digital piano/i.test(name ?? '') ? 'USB' // the FP-30's own USB name
  : 'MIDI';

function SoundLine({ status, hidden }: { status: SoundStatus; hidden: boolean }) {
  switch (status.kind) {
    case 'sending': return <p class="sound">Sending</p>;
    case 'applied': return <p class="sound good">{hidden ? '✓ Playing' : '✓ On the piano'}</p>;
    case 'differs': return <p class="sound warn">Different on the piano: {fieldList(status.fields)}</p>;
    case 'partial': return <p class="sound warn">Partly applied. Not changed: {fieldList(status.fields)}</p>;
    case 'failed': return <p class="sound bad">✕ Not applied</p>;
    case 'released': return <p class="sound warn">Hidden sound is off. The piano plays its own sound.</p>;
    case 'offline': return <p class="sound bad">{status.willSend ? 'Waiting. Goes out when the piano is back.' : 'Piano not connected'}</p>;
  }
}

function Connection({ app }: { app: KeysApp }) {
  const { session, transport } = app.rig;
  const { status, error } = session.snapshot;
  if (status === 'ready') return null;
  const reconnecting = status !== 'disconnected';
  const connect = () => {
    if (canPairInApp() && transport.kind === 'web-midi' && error?.code === 'not-found') openPairingSheet();
    else void app.connect(app.rig.kind);
  };
  // While reconnecting, a tap only helps where the Bluetooth sheet can be opened.
  const showButton = !reconnecting || (canPairInApp() && error?.code === 'not-found');
  return (
    <div class="stage-banner" role="alert">
      <span>{reconnecting ? 'Connecting to the piano. Your last sound keeps playing.' : error?.message ?? 'The piano is not connected.'}</span>
      {showButton && <button type="button" onClick={connect}>Connect piano</button>}
    </div>
  );
}

type Tab = 'song' | 'list' | 'favorites';

export function StageView({ app, awake, editPreset, leave }: {
  app: KeysApp;
  awake: ScreenAwake;
  editPreset: (id: string) => void;
  leave: () => void;
}) {
  const { stage, library, settings } = app;
  const { session, transport, guard } = app.rig;
  useChanges(stage.onChange, app.onRigChange, session.onChange, awake.onChange, settings.onChange, guard.onChange);
  const [tab, setTab] = useState<Tab>('song');
  const [unlocked, setUnlocked] = useState(false);
  const [panicked, setPanicked] = useState<string | null>(null);

  useEffect(() => {
    awake.start();
    return () => awake.stop();
  }, [awake]);
  useEffect(() => {
    if (!unlocked) return;
    const timer = setTimeout(() => setUnlocked(false), RELOCK_MS);
    return () => clearTimeout(timer);
  }, [unlocked]);
  useEffect(() => {
    if (!panicked) return;
    const timer = setTimeout(() => setPanicked(null), 2500);
    return () => clearTimeout(timer);
  }, [panicked]);

  const { entries, index, current, upcoming, isGuest } = stage;
  const status = stage.soundStatus();
  const { status: link } = session.snapshot;
  const pill = link === 'ready' ? ['ready', 'Ready'] : link === 'disconnected' ? ['off', 'Disconnected']
    : link === 'degraded' ? ['busy', 'Not answering'] : ['busy', 'Connecting'];
  const favorites = library.favorites;
  const needsApply = status.kind === 'differs' || status.kind === 'partial' || status.kind === 'failed' || status.kind === 'released';
  const tip = awake.working === false && !settings.values.autoLockTipSeen;

  const song = (preset: Preset) => (
    <div class="stage-song">
      <h1 class={preset.name.length > 18 ? 'long' : preset.name.length <= 9 ? 'short' : ''}>{preset.name || 'Untitled'}</h1>
      <p class="summary">{summarize(preset)}</p>
      <SoundLine status={status} hidden={current?.expanded != null} />
      {needsApply && <button type="button" class="apply" onClick={() => stage.apply()}>Send again</button>}
      {(preset.songKey || preset.notes) && (
        <p class="stage-notes">{preset.songKey && <strong>{preset.songKey}</strong>} {preset.notes}</p>
      )}
    </div>
  );

  return (
    <div class="stage">
      <div class="stage-top">
        <span class={`pill ${pill[0]}`} role="status">{pill[1]} {link === 'ready' && linkName(transport)}</span>
        <span class="stage-title">{stage.title}</span>
        <strong class="stage-place" aria-label="Position">{entries.length ? `${index + 1} / ${entries.length}` : ''}</strong>
      </div>
      <div class="stage-messages">
        <Connection app={app} />
        {guard.active && <div class="stage-banner" role="alert"><span>Keys are playing through the app.</span></div>}
        {tip && (
          <div class="stage-banner calm">
            <span>This browser can't keep the screen on. In iOS Settings, Display & Brightness, set Auto-Lock to Never.</span>
            <button type="button" onClick={() => settings.set({ autoLockTipSeen: true })}>OK</button>
          </div>
        )}
      </div>

      <div class="stage-tabs" role="group" aria-label="View">
        {([['song', 'Song'], ['list', 'List'], ...(favorites.length ? [['favorites', 'Favourites']] : [])] as [Tab, string][]).map(([t, label]) => (
          <button type="button" key={t} aria-pressed={tab === t} onClick={() => setTab(t)}>{label}</button>
        ))}
      </div>
      <div class="stage-center">
        {!current && <p class="sound">{library.loaded ? 'This setlist is empty. Hold Unlock to leave.' : 'Loading'}</p>}
        {current && tab === 'song' && song(current)}
        {tab === 'list' && (
          <ol class="stage-list">
            {entries.map((e, i) => (
              <li key={e.id}>
                <button type="button" class={`c-${e.preset.color}`} aria-current={i === index && !isGuest ? 'true' : undefined}
                  ref={(el) => { if (el && i === index && !el.dataset.seen) { el.dataset.seen = '1'; el.scrollIntoView({ block: 'center' }); } }}
                  onClick={() => { stage.goTo(i); setTab('song'); }}>{i + 1}. {e.preset.name || 'Untitled'}</button>
              </li>
            ))}
          </ol>
        )}
        {tab === 'favorites' && (
          <>
            <div class="stage-grid">
              {favorites.map((p) => (
                <button type="button" key={p.id} class={`c-${p.color}`} aria-pressed={current?.id === p.id}
                  onClick={() => stage.playFavorite(p.id)}>{p.name || 'Untitled'}</button>
              ))}
            </div>
            <SoundLine status={status} hidden={current?.expanded != null} />
            {needsApply && <button type="button" class="apply" onClick={() => stage.apply()}>Send again</button>}
          </>
        )}
      </div>

      <p class="stage-next">{upcoming ? <>Next: <strong>{upcoming.name || 'Untitled'}</strong></> : entries.length > 0 && 'Last song'}</p>
      <button type="button" class="stage-prev-button" disabled={index === 0 && !isGuest} onClick={() => stage.step('previous')}>
        {isGuest ? 'Back to setlist' : 'Previous'}
      </button>
      <button type="button" class="stage-next-button" disabled={!upcoming} onClick={() => stage.step('next')}>Next</button>

      <div class="stage-bottom">
        <HoldButton ms={500} class="panic" onHold={() => setPanicked(app.panic() ? 'All sound stopped' : 'No piano connected')}>
          {panicked ?? 'Hold: Panic'}
        </HoldButton>
        {unlocked ? (
          <>
            {current && <button type="button" onClick={() => editPreset(current.id)}>Edit</button>}
            <button type="button" onClick={leave}>Leave</button>
            <button type="button" onClick={() => setUnlocked(false)}>Lock</button>
          </>
        ) : <HoldButton ms={1000} onHold={() => setUnlocked(true)}>Hold: Unlock</HoldButton>}
      </div>
    </div>
  );
}

/** Shown if the real Stage view ever crashes. As little as possible, so it cannot crash the same way. */
export function EmergencyStage({ app, retry }: { app: KeysApp; retry: () => void }) {
  useChanges(app.stage.onChange);
  return (
    <div class="stage emergency">
      <h1>{app.stage.current?.name ?? 'Keys'}</h1>
      <button type="button" onClick={() => app.stage.step('previous')}>Previous</button>
      <button type="button" onClick={() => app.stage.step('next')}>Next</button>
      <HoldButton ms={500} class="panic" onHold={() => void app.panic()}>Hold: Panic</HoldButton>
      <button type="button" onClick={retry}>Show the full Stage view</button>
    </div>
  );
}

