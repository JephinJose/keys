import { CC } from '../protocol/channel';
import { useEffect, useRef, useState } from 'preact/hooks';
import { KeyGuess, chordName } from './chord';
import type { KeysApp } from '../app';
import { FAMILY_NAMES, type Family } from '../presets/family';
import { toneName } from '../protocol/tones';
import { exportBackup } from './Backup';
import { Connection } from './Connection';
import { useChanges, useJob } from './hooks';
import { KeyboardStrip, splitShare } from './KeyboardStrip';
import { DEFAULT_SPLIT, STATUS, handsOf, splitOf } from './labels';
import { linkType } from '../link';
import { starters } from './NewPreset';
import { NoticeBar } from './NoticeBar';
import { Pads } from './Pads';
import { EffectKeys, ToneDials, TransposeDial, VolumeSlider } from './PlayControls';
import { SoundState, canResend } from './SoundState';
import { HoldButton } from './stage/HoldButton';

export interface Notice {
  text: string;
  undo: () => void;
}

/** The sounds above the keys that play them, and the keys that are down. */
export function Keybed({ app, chord = false }: { app: KeysApp; chord?: boolean }) {
  const { stage, rig: { session, keys } } = app;
  useChanges(stage.onChange, session.state.onChange, session.onChange);
  const preset = stage.selected ? stage.current : null;
  const live = session.state.values;
  const split = preset ? splitOf(preset) : live.keyboardMode === 1 ? live.splitPoint ?? DEFAULT_SPLIT : null;
  const { left, right } = handsOf(preset ?? { values: live, expanded: null });
  // The two names sit above their side of the keyboard, with room for the words.
  const share = split === null ? 0 : Math.max(0.36, Math.min(0.64, splitShare(split)));
  const side = (name: 'left' | 'right', sounds: string[]) => (
    <p class={`hand ${name}`}>
      {sounds.length ? sounds.map((s, i) => <span key={i}>{i > 0 && <i> + </i>}{s}</span>) : <span class="none">As is</span>}
    </p>
  );
  return (
    <div class={`keybed${chord ? ' chorded' : ''}`}>
      <div class="keymain">
      {(preset || session.snapshot.status === 'ready') && (
        <div class="hands" style={split === null ? {} : { gridTemplateColumns: `${share}fr ${1 - share}fr` }}>
          {split !== null && side('left', left ?? [])}
          {side('right', right)}
        </div>
      )}
      <KeyboardStrip split={split} keys={keys} />
      <PedalLights app={app} />
      </div>
      {chord && <Chord app={app} />}
    </div>
  );
}

/** Like the lights on a dashboard: a pedal shows only while it is down. */
function PedalLights({ app }: { app: KeysApp }) {
  const { keys } = app.rig;
  useChanges(keys.onChange);
  const pedals = ([[CC.soft, 'Soft'], [CC.sostenuto, 'Sost'], [CC.sustain, 'Damper']] as const).filter(([cc]) => keys.pedalDown(cc));
  return (
    <div class="pedals" role="status" aria-label="Pedals">
      {pedals.map(([cc, name]) => <span key={cc}>{name}</span>)}
    </div>
  );
}

/** What the hands are playing, named. Kept after the keys come up, dimmed, so it can be read. */
function Chord({ app }: { app: KeysApp }) {
  const { keys } = app.rig;
  const { globals } = app;
  const guess = useRef(new KeyGuess());
  // Named as they sound: a key played with transpose +2 counts as two semitones higher.
  // Every key that goes down counts towards the key, also between frames.
  useEffect(() => {
    let before = new Set(keys.held);
    return keys.onChange(() => {
      for (const n of keys.held) if (!before.has(n)) guess.current.add(n + globals.transpose);
      before = new Set(keys.held);
    });
  }, [keys, globals]);
  useChanges(keys.onChange, globals.onChange);
  const now = chordName([...keys.held].map((n) => n + globals.transpose));
  const last = useRef<string | null>(null);
  if (now) last.current = now;
  const key = guess.current.name;
  return (
    <div class="chord" role="status" aria-label="Chord" data-held={now !== null}>
      <small>Chord</small>
      <output>{now ?? last.current ?? '–'}</output>
      <span class="key" aria-label="Key">{key ? <><small>Key</small> {key}</> : ''}</span>
    </div>
  );
}

/** What the piano is set to, at a glance. */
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

  const capture = () => run(async () => {
    const values = await recaller.capture();
    if (!values) throw new Error('The piano did not answer. Nothing was saved. Try again.');
    edit(library.add(values.tone ? toneName(values.tone) : 'New preset', values).id, true);
  });
  const keepChange = () => run(async () => {
    const before = library.find(preset!.id)!.values;
    const values = await recaller.capture(preset!.values);
    if (!values) throw new Error('The piano did not answer. Nothing was changed. Try again.');
    stage.keep();
    library.update(preset!.id, { values });
    stage.refresh();
    setNotice({ text: `${preset!.name} now has the piano's settings.`, undo: () => { library.update(preset!.id, { values: before }); } });
  });

  const again = ready && preset && canResend(status);
  return (
    <section class="display" aria-label="Now playing">
      <div class="words">
        <h1>{preset ? preset.name || 'Untitled' : ready ? "The piano's own sound" : 'Not connected'}</h1>
        {preset && (ready || (status.kind === 'offline' && status.willSend)) && (
          <SoundState status={status} hidden={ready && stage.throughApp} />
        )}
      </div>
      <div class="actions">
        {again && <button type="button" onClick={() => stage.apply()}>{status.kind === 'released' ? 'Play again' : 'Send again'}</button>}
        {again && status.kind === 'differs' && !preset.expanded && <button type="button" class="change" disabled={busy} onClick={keepChange}>Save the change</button>}
        {stage.tweaked && status.kind !== 'differs' && (
          <>
            <button type="button" onClick={() => stage.dropTweaks()}>Undo</button>
            <button type="button" class="keep" onClick={() => setNotice({ text: `Saved in ${preset!.name}.`, undo: stage.keep() })}>Save</button>
          </>
        )}
        {preset && <button type="button" class="edit" onClick={() => edit(preset.id)}>Edit</button>}
        {!preset && ready && !guard.active && <button type="button" disabled={busy} onClick={capture}>Save as preset</button>}
      </div>
      {error && <p role="alert">{error}</p>}
      <Connection app={app} fallback={goConnect} />
    </section>
  );
}

export function MainScreen({ app, edit, addPreset, goNew, goConnect, notice, setNotice }: {
  app: KeysApp;
  edit: (id: string, isNew?: boolean) => void;
  addPreset: (family: Family) => void;
  goNew: () => void;
  goConnect: () => void;
  notice: Notice | null;
  setNotice: (notice: Notice | null) => void;
}) {
  const { stage, library, settings } = app;
  const { session, player, recaller, guard } = app.rig;
  useChanges(stage.onChange, session.onChange, session.state.onChange, recaller.onChange, player.onChange, guard.onChange, library.onChange, settings.onChange);
  const [later, setLater] = useState(false);
  const [panicked, setPanicked] = useState(false);
  const { run, error } = useJob();

  return (
    <main class="home">
      <div class="home-bar">
        <button type="button" class="link" onClick={goConnect}><StatusPill app={app} /></button>
        <HoldButton ms={500} class="panic" onHold={() => { app.panic(); setPanicked(true); setTimeout(() => setPanicked(false), 2500); }}>
          {panicked ? 'All sound stopped' : 'Hold: Panic'}
        </HoldButton>
      </div>
      <Display app={app} edit={edit} setNotice={setNotice} goConnect={goConnect} />
      <Keybed app={app} chord />
      <section class="controls" aria-label="Controls">
        <div class="strip"><TransposeDial app={app} /><VolumeSlider app={app} /></div>
        <ToneDials app={app} />
        <EffectKeys app={app} />
      </section>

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
        {library.loaded && library.presets.length === 0 && (
          <div class="starter">
            <p>Start with four pianos and four organs from the FP-30 itself, or pick from every sound it has.</p>
            <div class="row">
              <button type="button" onClick={() => starters.forEach((s) => library.add(s.name, s.values))}>Add starter sounds</button>
              <button type="button" onClick={goNew}>All sounds</button>
            </div>
          </div>
        )}
        <Pads app={app} add={(family) => family !== 'other' && (
          <button type="button" class="pad add" aria-label={`Add ${FAMILY_NAMES[family].toLowerCase()}`} onClick={() => addPreset(family)}>＋</button>
        )} />
      </div>
    </main>
  );
}

export function StatusPill({ app }: { app: KeysApp }) {
  const { status } = app.rig.session.snapshot;
  const { text, tone } = STATUS[status];
  const link = linkType(app.rig.transport);
  return <span class={`pill ${tone}`} role="status">{text}{(status === 'ready' || link === 'demo') && ` (${link})`}</span>;
}
