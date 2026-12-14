import { useEffect, useState } from 'preact/hooks';
import type { KeysApp } from '../../app';
import { familyOf } from '../../presets/family';
import type { Preset } from '../../presets/preset';
import type { ScreenAwake } from '../../stage/wakeLock';
import { MAX_FAVORITES } from '../../store/library';
import { Connection } from '../Connection';
import { useChanges } from '../hooks';
import { summarize } from '../labels';
import { linkType } from '../link';
import { Keybed } from '../MainScreen';
import { Pads } from '../Pads';
import { EffectKeys, TransposeDial, VolumeSlider } from '../PlayControls';
import { SoundState, canResend } from '../SoundState';
import { HoldButton } from './HoldButton';

type Tab = 'song' | 'list';

export function StageView({ app, awake, editPreset }: {
  app: KeysApp;
  awake: ScreenAwake;
  editPreset: (id: string) => void;
}) {
  const { stage, library, settings } = app;
  const { session, transport, guard } = app.rig;
  useChanges(stage.onChange, app.onRigChange, session.onChange, awake.onChange, settings.onChange, guard.onChange, library.onChange);
  const [tab, setTab] = useState<Tab>(stage.selected ? 'song' : 'list');
  const [panicked, setPanicked] = useState<string | null>(null);

  useEffect(() => {
    awake.start();
    return () => awake.stop();
  }, [awake]);
  useEffect(() => {
    if (!panicked) return;
    const timer = setTimeout(() => setPanicked(null), 2500);
    return () => clearTimeout(timer);
  }, [panicked]);

  const { entries, index, upcoming, selected } = stage;
  const current = selected ? stage.current : null;
  const status = stage.soundStatus();
  const { status: link } = session.snapshot;
  const pill = link === 'ready' ? ['ready', 'Ready'] : link === 'disconnected' ? ['off', 'Disconnected']
    : link === 'degraded' ? ['busy', 'Not answering'] : ['busy', 'Connecting'];
  const favorites = library.favorites;
  const isFavorite = current !== null && library.isFavorite(current.id);
  const needsApply = current !== null && canResend(status);
  const tip = awake.working === false && !settings.values.autoLockTipSeen;

  const song = (preset: Preset) => (
    <div class="stage-song">
      <h1 class={preset.name.length > 18 ? 'long' : preset.name.length <= 9 ? 'short' : ''}>{preset.name || 'Untitled'}</h1>
      <p class="summary">{summarize(preset)}</p>
      <SoundState status={status} hidden={current?.expanded != null} />
      {needsApply && <button type="button" class="apply" onClick={() => stage.apply()}>Send again</button>}
      {(preset.songKey || preset.notes) && (
        <p class="stage-notes">{preset.songKey && <strong>{preset.songKey}</strong>} {preset.notes}</p>
      )}
    </div>
  );

  return (
    <div class="stage">
      <div class="stage-top">
        <span class={`pill ${pill[0]}`} role="status">{pill[1]} {link === 'ready' && linkType(transport)}</span>
      </div>
      <div class="stage-messages">
        <Connection app={app} />
        {guard.active && <div class="notice" role="alert"><span>Keys are playing through the app.</span></div>}
        {tip && (
          <div class="notice calm">
            <span>This browser can't keep the screen on. In iOS Settings, Display & Brightness, set Auto-Lock to Never.</span>
            <button type="button" onClick={() => settings.set({ autoLockTipSeen: true })}>OK</button>
          </div>
        )}
      </div>

      <div class="stage-pick">
      <div class="stage-tabs" role="group" aria-label="View">
        {([['song', 'Now'], ['list', 'Presets']] as [Tab, string][]).map(([t, label]) => (
          <button type="button" key={t} aria-pressed={tab === t} onClick={() => setTab(t)}>{label}</button>
        ))}
      </div>
      <div class="stage-favs" role="group" aria-label="Favourites">
        {favorites.map((p) => (
          <button type="button" key={p.id} class={`fav c-${p.color} f-${familyOf(p)}`} aria-pressed={current?.id === p.id} onClick={() => {
            stage.play(p.id);
            setTab('song');
          }}><span>{p.name || 'Untitled'}</span></button>
        ))}
      </div>
      </div>
      <div class="stage-center">
        {!library.loaded && <p class="sound">Loading</p>}
        {library.loaded && entries.length === 0 && <p class="sound">Nothing here yet. Tap New to add a preset.</p>}
        {!current && tab === 'song' && upcoming && <p class="sound">Tap Next to start with {upcoming.name || 'Untitled'}.</p>}
        {current && tab === 'song' && song(current)}
        {tab === 'list' && (
          <Pads app={app} onPlay={() => setTab('song')} />
        )}
      </div>

      <Keybed app={app} />
      <div class="stage-controls">
        <EffectKeys app={app} />
        <div class="strip"><TransposeDial app={app} /><VolumeSlider app={app} /></div>
      </div>
      <p class="stage-next">{upcoming ? <>Next: <strong>{upcoming.name || 'Untitled'}</strong></> : 'Last preset'}</p>
      <button type="button" class="stage-prev-button" disabled={!selected || index === 0} onClick={() => stage.step('previous')}>
        Previous
      </button>
      <button type="button" class="stage-next-button" disabled={!upcoming} onClick={() => stage.step('next')}>Next</button>

      <div class="stage-bottom">
        <HoldButton ms={500} class="panic" onHold={() => setPanicked(app.panic() ? 'All sound stopped' : 'No piano connected')}>
          {panicked ?? 'Hold: Panic'}
        </HoldButton>
        <div class="stage-preset">
          <button type="button" aria-pressed={isFavorite} disabled={!current || (!isFavorite && favorites.length >= MAX_FAVORITES)}
            onClick={() => library.setFavorite(current!.id, !isFavorite)}><span aria-hidden="true">{isFavorite ? '★' : '☆'} </span>Favourite</button>
          <button type="button" disabled={!current} onClick={() => editPreset(current!.id)}>Edit</button>
        </div>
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

