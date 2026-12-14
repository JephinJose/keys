import { useState } from 'preact/hooks';
import type { KeysApp } from '../app';
import { FAMILY_NAMES, type Family } from '../presets/family';
import { toneName } from '../protocol/tones';
import { exportBackup } from './Backup';
import { Connection } from './Connection';
import { useChanges, useJob } from './hooks';
import { KeyboardStrip } from './KeyboardStrip';
import { STATUS, describeSound, splitOf, summarize } from './labels';
import { starters } from './NewPreset';
import { NoticeBar } from './NoticeBar';
import { Pads } from './Pads';
import { SoundState, canResend } from './SoundState';
import { HoldButton } from './stage/HoldButton';
import { RotaryButton } from './stage/RotaryButton';

export interface Notice {
  text: string;
  undo: () => void;
}

/** What sounds now, and what can be done with it. Like the screen of a keyboard. */
function Display({ app, edit, setNotice, goConnect }: {
  app: KeysApp;
  edit: (id: string, isNew?: boolean) => void;
  setNotice: (notice: Notice) => void;
  goConnect: () => void;
}) {
  const { stage, library } = app;
  const { session, recaller, guard } = app.rig;
  const { busy, error, run } = useJob();
  const ready = session.snapshot.status === 'ready';
  const preset = stage.selected ? stage.current : null;
  const status = stage.soundStatus();
  const live = session.state.values;

  const capture = () => run(async () => {
    const values = await recaller.capture();
    if (!values) throw new Error('The piano did not answer. Nothing was saved. Try again.');
    edit(library.add(values.tone ? toneName(values.tone) : 'New preset', values).id, true);
  });
  const keepChange = () => run(async () => {
    const before = preset!.values;
    const values = await recaller.capture(before);
    if (!values) throw new Error('The piano did not answer. Nothing was changed. Try again.');
    library.update(preset!.id, { values });
    recaller.refresh(library.find(preset!.id)!);
    setNotice({ text: `${preset!.name} now has the piano's settings.`, undo: () => library.update(preset!.id, { values: before }) });
  });

  const again = ready && preset && canResend(status);
  return (
    <section class="display" aria-label="Now playing">
      <div class="words">
        <p class="what">{preset ? 'Preset' : ready ? "The piano's own sound" : 'Keys for FP-30'}</p>
        <h1>{preset ? preset.name || 'Untitled' : ready ? describeSound(live) || 'Piano' : 'Not connected'}</h1>
      {preset && <p class="summary">{summarize(preset)}</p>}
      {preset && ready && <SoundState status={status} hidden={preset.expanded !== null} />}
      {preset && status.kind === 'offline' && status.willSend && <SoundState status={status} hidden={false} />}
      </div>
      <KeyboardStrip split={preset ? splitOf(preset) : live.keyboardMode === 1 ? live.splitPoint ?? null : null} />
      <div class="actions">
        {again && <button type="button" onClick={() => stage.apply()}>{status.kind === 'released' ? 'Play' : 'Send again'}</button>}
        {preset && <button type="button" onClick={() => edit(preset.id)}>Edit</button>}
        {again && status.kind === 'differs' && !preset.expanded && <button type="button" disabled={busy} onClick={keepChange}>Keep the change</button>}
        {!preset && ready && !guard.active && <button type="button" disabled={busy} onClick={capture}>Save as preset</button>}
      </div>
      {error && <p role="alert">{error}</p>}
      {guard.active && (
        <div class="notice">
          <span>Keys are playing through the app.</span>
          <button type="button" onClick={() => { stage.letGo(); recaller.letGo(); }}>Back to piano</button>
        </div>
      )}
      <Connection app={app} fallback={goConnect} />
    </section>
  );
}

export function MainScreen({ app, edit, addPreset, goNew, goConnect, goSetlists, goArrange, goSettings, notice, setNotice }: {
  app: KeysApp;
  edit: (id: string, isNew?: boolean) => void;
  addPreset: (family: Family) => void;
  goNew: () => void;
  goConnect: () => void;
  goSetlists: () => void;
  goArrange: () => void;
  goSettings: () => void;
  notice: Notice | null;
  setNotice: (notice: Notice | null) => void;
}) {
  const { stage, library } = app;
  const { session, player, recaller, guard } = app.rig;
  useChanges(stage.onChange, session.onChange, session.state.onChange, recaller.onChange, player.onChange, guard.onChange, library.onChange);
  const [menu, setMenu] = useState(false);
  const [later, setLater] = useState(false);
  const [panicked, setPanicked] = useState(false);
  const { run, error } = useJob();
  const { setlistId } = stage.position;
  const setlist = library.findSetlist(setlistId);
  const show = (id: string | null) => {
    stage.show(id);
    setMenu(false);
  };

  return (
    <main class="home">
      <div class="home-side">
        <div class="home-bar">
          <button type="button" class="link" onClick={goConnect}><StatusPill app={app} /></button>
          <button type="button" class="link" onClick={goSettings}>Settings</button>
        </div>
        <Display app={app} edit={edit} setNotice={setNotice} goConnect={goConnect} />
      </div>

      <div class="home-pads">
        {library.problem && <p role="alert">{library.problem}</p>}
        <NoticeBar notice={notice} setNotice={setNotice} />
        {library.needsBackup && !later && (
          <div class="notice calm">
            <span>You have changes from over a week ago that aren't backed up.</span>
            <button type="button" onClick={() => run(() => exportBackup(library))}>Export backup</button>
            <button type="button" onClick={() => setLater(true)}>Later</button>
          </div>
        )}
        {error && <p role="alert">{error}</p>}
        <div class="pads-bar">
          <button type="button" aria-expanded={menu} onClick={() => setMenu(!menu)}>{setlist ? setlist.name || 'Untitled' : 'All presets'} ▾</button>
          <button type="button" onClick={goNew}>＋ New</button>
        </div>
        {menu && (
          <div class="menu">
            <button type="button" aria-pressed={!setlist} onClick={() => show(null)}>All presets</button>
            {library.setlists.map((s) => (
              <button type="button" key={s.id} aria-pressed={s === setlist} onClick={() => show(s.id)}>{s.name || 'Untitled'}</button>
            ))}
            <button type="button" class="quiet" onClick={goArrange}>Change the order</button>
            <button type="button" class="quiet" onClick={goSetlists}>Setlists</button>
          </div>
        )}
        {library.loaded && library.presets.length === 0 && (
          <div class="starter">
            <p>Start with four pianos and four organs from the FP-30 itself, or add your own below.</p>
            <button type="button" onClick={() => starters.forEach((s) => library.add(s.name, s.values))}>Add starter sounds</button>
          </div>
        )}
        {setlist && stage.entries.length === 0 && <p>This setlist is empty. Add songs to it under Setlists.</p>}
        <Pads app={app} add={(family) => family !== 'other' && (
          <button type="button" class="pad add" aria-label={`Add ${FAMILY_NAMES[family].toLowerCase()}`} onClick={() => addPreset(family)}>＋</button>
        )} />
      </div>

      <div class="home-bottom">
        <HoldButton ms={500} class="panic" onHold={() => { app.panic(); setPanicked(true); setTimeout(() => setPanicked(false), 2500); }}>
          {panicked ? 'All sound stopped' : 'Hold: Panic'}
        </HoldButton>
        <RotaryButton app={app} />
        <button type="button" onClick={() => stage.lock()}>Stage view</button>
      </div>
    </main>
  );
}

export function StatusPill({ app }: { app: KeysApp }) {
  const { text, tone } = STATUS[app.rig.session.snapshot.status];
  return <span class={`pill ${tone}`} role="status">{text}{app.rig.kind === 'demo' && ' (demo)'}</span>;
}
