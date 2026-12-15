import type { ComponentChildren } from 'preact';
import { useEffect, useState } from 'preact/hooks';
import type { KeysApp } from '../app';
import { brighten, pianoIdeas, toHidden, withPiano, type PianoIdea } from '../presets/convert';
import { EFFECTS, EFFECT_NAMES, MAX_SHAPE, type EffectName, type ExpandedSetup } from '../presets/expanded';
import type { Preset } from '../presets/preset';
import { PARAMS } from '../protocol/params';
import { useChanges } from './hooks';
import { UsbIcon } from './icons';
import { formatValue, signed } from './labels';
import { hiddenReady } from '../link';
import { RotaryButton } from './stage/RotaryButton';
import { familyOfSound, familyOfTone } from '../presets/family';
import { zonesOf } from '../presets/expanded';

/** Minus, a value, plus. Big enough to hit without looking for long. */
export function Dial({ label, value, down, up, reset, disabled, note }: {
  label: string;
  value: string;
  /** Leave out at the end of the range. */
  down?: () => void;
  up?: () => void;
  /** A tap on the value itself. */
  reset?: () => void;
  disabled?: boolean;
  note?: ComponentChildren;
}) {
  const readout = <><small>{label}{note}</small><output>{value}</output></>;
  return (
    <div class="dial" role="group" aria-label={label}>
      <button type="button" aria-label={`${label} down`} disabled={disabled || !down} onClick={down}>−</button>
      {reset
        ? <button type="button" class="readout" aria-label={`${label} ${value}. Tap to reset`} disabled={disabled} onClick={reset}>{readout}</button>
        : <div class="readout">{readout}</div>}
      <button type="button" aria-label={`${label} up`} disabled={disabled || !up} onClick={up}>+</button>
    </div>
  );
}

/** Of the whole keyboard, whichever preset is up, unless that one has its own. */
export function TransposeDial({ app }: { app: KeysApp }) {
  const { globals, rig } = app;
  useChanges(globals.onChange, app.stage.onChange, rig.session.onChange);
  const { transpose } = globals;
  const { min, max } = PARAMS.transpose;
  // The piano's own sounds are moved by the app, which takes a cable. At 0 nothing is needed.
  const needsCable = rig.session.snapshot.status === 'ready' && !hiddenReady(app);
  return (
    <Dial label="Transpose" value={signed(transpose)} disabled={rig.session.snapshot.status !== 'ready'}
      note={needsCable && <UsbIcon />}
      down={transpose > min ? () => globals.setTranspose(transpose - 1) : undefined}
      up={transpose < max ? () => globals.setTranspose(transpose + 1) : undefined}
      reset={() => globals.setTranspose(0)} />
  );
}

export function VolumeSlider({ app }: { app: KeysApp }) {
  const { globals, rig } = app;
  useChanges(globals.onChange, rig.session.state.onChange, rig.session.onChange);
  const volume = globals.value('masterVolume');
  return (
    <label class="volume" style={{ '--level': `${volume ?? 0}%` }}>
      <small>Volume</small>
      <input type="range" aria-label="Volume" min={0} max={100} value={volume ?? 0}
        disabled={volume === undefined || rig.session.snapshot.status !== 'ready'}
        onInput={(e) => globals.set('masterVolume', Number(e.currentTarget.value))} />
      <output>{volume ?? '–'}</output>
    </label>
  );
}

export type Direction = 'brighter' | 'mellower';

/** Other pianos, for when the brightness control has run out. */
export function PianoIdeas({ app, preset, direction, choose }: {
  app: KeysApp;
  preset: Preset;
  direction: Direction;
  choose: (next: Pick<Preset, 'values' | 'expanded'>) => void;
}) {
  const ideas = pianoIdeas(preset, direction);
  const usb = hiddenReady(app);
  if (ideas.length === 0) return null;
  return (
    <div class="ideas" role="group" aria-label={`Try a ${direction} piano`}>
      <p>That's as {direction === 'brighter' ? 'bright' : 'mellow'} as this one goes. Try a {direction} piano:</p>
      <div class="chips">
        {ideas.map((idea: PianoIdea) => (
          <button type="button" key={idea.sound} disabled={!idea.tone && !usb} onClick={() => choose(withPiano(preset, idea))}>
            {idea.name}{!idea.tone && <UsbIcon />}
          </button>
        ))}
      </div>
      {!usb && <p class="hint">The ones with <UsbIcon /> need a USB cable.</p>}
    </div>
  );
}

/** Other pianos, in a sheet over the page, once the brightness has run out. */
export function IdeasSheet({ app, preset, direction, choose, close }: {
  app: KeysApp;
  preset: Preset;
  direction: Direction;
  choose: (next: Pick<Preset, 'values' | 'expanded'>) => void;
  close: () => void;
}) {
  return (
    <div class="sheet" role="dialog" aria-label={`A ${direction} piano`}>
      <PianoIdeas app={app} preset={preset} direction={direction} choose={(next) => { choose(next); close(); }} />
      <button type="button" class="plain" onClick={close}>Keep this piano</button>
    </div>
  );
}

const BRIGHTNESS_STEP = 10;
const REVERB_STEP = 16;

const addReverb = (setup: ExpandedSetup, by: number): ExpandedSetup => {
  const move = (layers: ExpandedSetup['right']) => layers.map((l) => ({ ...l, reverb: Math.max(0, Math.min(127, l.reverb + by)) }));
  return { ...setup, left: move(setup.left), right: move(setup.right) };
};

/** Brightness and room, for whatever plays now. */
export function ToneDials({ app }: { app: KeysApp }) {
  const { stage, globals, rig } = app;
  useChanges(stage.onChange, globals.onChange, rig.session.state.onChange);
  const [ideas, setIdeas] = useState<{ id: string; direction: Direction } | null>(null);
  const preset = stage.selected ? stage.current : null;
  const disabled = rig.session.snapshot.status !== 'ready';
  const setup = preset?.expanded;
  useEffect(() => setIdeas(null), [preset?.id]);

  const stepped = (atEnd: boolean, direction: Direction) =>
    setIdeas(atEnd && preset && pianoIdeas(preset, direction).length > 0 ? { id: preset.id, direction } : null);

  const own = (name: 'brilliance' | 'ambience', label: string) => {
    const value = preset?.values[name] ?? globals.value(name);
    const { min, max } = PARAMS[name];
    const step = (by: number) => () => {
      const next = Math.max(min, Math.min(max, (value ?? 0) + by));
      if (preset) stage.tweak({ values: { [name]: next } });
      else globals.set(name, next);
      if (name === 'brilliance') stepped(next === (by > 0 ? max : min), by > 0 ? 'brighter' : 'mellower');
    };
    // At the end, brilliance still answers: with other pianos.
    const more = name === 'brilliance' && preset !== null;
    return (
      <Dial label={label} value={formatValue(name, value)} disabled={disabled || value === undefined}
        down={value !== min || (more && pianoIdeas(preset, 'mellower').length > 0) ? step(-1) : undefined}
        up={value !== max || (more && pianoIdeas(preset, 'brighter').length > 0) ? step(1) : undefined} />
    );
  };

  const hidden = (now: ExpandedSetup) => {
    const brightness = now.brightness ?? 0;
    const reverb = now.right[0]?.reverb ?? 0;
    const brighter = (by: number) => () => {
      const next = brighten(now, by);
      stage.tweak({ expanded: next });
      stepped(Math.abs(next.brightness ?? 0) === MAX_SHAPE && Math.sign(next.brightness ?? 0) === Math.sign(by), by > 0 ? 'brighter' : 'mellower');
    };
    return (
      <>
        <Dial label="Brightness" value={signed(brightness / BRIGHTNESS_STEP)} disabled={disabled}
          down={brighter(-BRIGHTNESS_STEP)} up={brighter(BRIGHTNESS_STEP)} />
        <Dial label="Reverb" value={String(Math.round(reverb / REVERB_STEP))} disabled={disabled}
          down={reverb > 0 ? () => stage.tweak({ expanded: addReverb(now, -REVERB_STEP) }) : undefined}
          up={reverb < 127 ? () => stage.tweak({ expanded: addReverb(now, REVERB_STEP) }) : undefined} />
      </>
    );
  };

  return (
    <>
      <div class="dials">
        {setup ? hidden(setup) : <>{own('brilliance', 'Brilliance')}{own('ambience', 'Ambience')}</>}
      </div>
      {preset && ideas?.id === preset.id && (
        <IdeasSheet app={app} preset={preset} direction={ideas.direction} choose={(next) => stage.tweak(next)} close={() => setIdeas(null)} />
      )}
    </>
  );
}

const SHORT: Record<EffectName, string> = { rotary: 'Rotary', tremolo: 'Tremolo', autoPan: 'Pan', phaser: 'Phaser', chorus: 'Chorus' };

/** One tap per effect, while playing. One of the piano's own sounds becomes its hidden twin for it. */
export function EffectKeys({ app }: { app: KeysApp }) {
  const { stage, settings, rig } = app;
  useChanges(stage.onChange, settings.onChange, rig.session.onChange);
  const preset = stage.selected ? stage.current : null;
  if (!preset || (!preset.expanded && !preset.values.tone)) return null;
  const { expanded } = preset;
  // Rotary and the rest belong to organs: a plain piano shows none of it.
  const organ = expanded
    ? zonesOf(expanded).some((z) => z.layers.some((l) => familyOfSound(l.sound) === 'organ'))
    : [preset.values.tone, preset.values.dualTone2, preset.values.splitLeftTone].some((t) => t && familyOfTone(t) === 'organ');
  if (!organ) return null;
  const now = expanded?.effect?.type ?? null;
  const usb = hiddenReady(app);
  const choose = (type: EffectName | null) => {
    if (type === now) return;
    const saved = app.library.find(preset.id);
    // Off brings the piano's own sound back, if that is what the preset has.
    if (type === null && saved && !saved.expanded) return stage.tweak({ expanded: null });
    const setup = expanded ?? toHidden(preset.values);
    stage.tweak({ expanded: { ...setup, effect: type && { type, speed: EFFECTS[type].speeds[0] } } });
  };
  return (
    <div class="effects" role="group" aria-label="Effects">
      <RotaryButton app={app} />
      <div class="chips">
        <button type="button" aria-label="No effect" aria-pressed={now === null} onClick={() => choose(null)}>Off</button>
        {EFFECT_NAMES.map((type) => (
          <button type="button" key={type} aria-pressed={now === type} disabled={!usb} onClick={() => choose(type)}>
            {SHORT[type]}{!expanded && <UsbIcon />}
          </button>
        ))}
      </div>
    </div>
  );
}
