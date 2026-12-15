import { usePager } from './Paged';
import type { ComponentChildren } from 'preact';
import { useState } from 'preact/hooks';
import type { KeysApp } from '../app';
import { brighten, layerFor, pianoIdeas, toBuiltIn } from '../presets/convert';
import {
  CURVES, DEFAULT_SOUND, LOWER_ORGAN, EFFECTS, EFFECT_NAMES, FLAT, MAX_GAIN, MAX_LAYERS, MAX_SHAPE, isFlat, soundName,
  type Curve, type Eq, type Speed, type ExpandedSetup, type Layer, type ZoneName,
} from '../presets/expanded';
import type { Preset } from '../presets/preset';
import { TEMPERAMENTS, TEMPERAMENT_NAMES, type Temperament, type TemperamentName } from '../presets/temperament';
import { CHORUS_TYPES, REVERB_TYPES } from '../protocol/gs';
import { familyOfSound } from '../presets/family';
import type { Save } from './Editor';
import { KeyboardStrip } from './KeyboardStrip';
import { DEFAULT_SPLIT, NOTE_NAMES, signed } from './labels';
import { LayoutPicker, type Layout, type SwitchLayout } from './LayoutPicker';
import { hiddenReady, linkType } from '../link';
import { IdeasSheet, type Direction } from './PlayControls';
import type { SoundChoice } from './SoundList';
import { SoundPicker } from './SoundPicker';
import { Mini, SideTabs, Strip, type Side } from './ToneParts';

const CURVE_NAMES: Record<Curve, string> = { linear: 'Normal', soft: 'Light', hard: 'Heavy', organ: 'Even' };
const BASS = '33/0/67';
const STRINGS = '50/0/71';
const REVERB_TIMES = [['Very short', 20], ['Short', 45], ['Medium', 64], ['Long', 90], ['Very long', 120]] as const;

function LatencyHint({ app }: { app: KeysApp }) {
  const { roundTrip } = app.findings;
  const bluetooth = linkType(app.rig.transport) === 'Bluetooth';
  if (roundTrip) return roundTrip.ok ? null : <p role="alert">{roundTrip.verdict}</p>;
  return bluetooth
    ? <p class="hint">Over Bluetooth, notes may come late. Measure it in Lab under Timing, or use a USB cable.</p>
    : null;
}

/** One of a few, as chips: the way the app shows choices. */
function Choice<T extends string | number>({ label, options, value, set }: {
  label: string; options: readonly (readonly [T, string])[]; value: T; set: (value: T) => void;
}) {
  return (
    <div class="choice" role="group" aria-label={label}>
      <small>{label}</small>
      <div class="chips wrap">
        {options.map(([v, name]) => <button type="button" key={String(v)} aria-pressed={v === value} onClick={() => set(v)}>{name}</button>)}
      </div>
    </div>
  );
}

/** Organs have an even touch and other sounds don't, unless the player chose otherwise. */
function withSound(layer: Layer, sound: string): Partial<Layer> {
  const organ = familyOfSound(sound) === 'organ';
  const usual = familyOfSound(layer.sound) === 'organ' ? 'organ' : 'linear';
  return { sound, ...(layer.curve === usual && { curve: organ ? 'organ' : 'linear' }) };
}

/** A preset that plays hidden sounds through the app. */
export function ExpandedEditor({ app, preset, setup, save, live, head, foot, fresh = false, switchLayout }: {
  switchLayout: SwitchLayout;
  app: KeysApp;
  fresh?: boolean;
  preset: Preset;
  setup: ExpandedSetup;
  save: Save;
  live: boolean;
  head: ComponentChildren;
  foot: ComponentChildren;
}) {
  const { library } = app;
  const [target, setTarget] = useState<{ zone: ZoneName; layerId: string } | null>(null);
  const [side, setSide] = useState<Side>(fresh ? 'sounds' : 'settings');
  const setPicking = (at: { zone: ZoneName; layerId: string }) => { setTarget(at); setSide('sounds'); };
  const usb = hiddenReady(app);

  const change = (edit: (now: ExpandedSetup) => ExpandedSetup) => {
    // Read the latest version: two quick edits must not undo each other.
    const now = library.find(preset.id)?.expanded;
    if (now) save({ expanded: edit(now) });
  };
  const changeLayer = (zone: ZoneName, layerId: string, patch: Partial<Layer>) =>
    change((s) => ({ ...s, [zone]: s[zone].map((l) => (l.id === layerId ? { ...l, ...patch } : l)) }));

  const split = setup.split !== null;
  const layout: Layout = setup.right.length > 1 ? (split ? 'split2' : 'two') : split ? 'split' : 'one';
  const splitAt = (at: number) => change((s) => ({ ...s, split: at }));
  const choose = (next: Layout) => { setTarget(null); setSide('sounds'); switchLayout(next, () => change((s) => {
    const two = next === 'two' || next === 'split2';
    const lower = familyOfSound(s.right[0]?.sound ?? '') === 'organ' ? LOWER_ORGAN : BASS;
    return {
      ...s,
      split: next === 'split' || next === 'split2' ? s.split ?? DEFAULT_SPLIT : null,
      left: next !== 'one' && next !== 'two' && s.left.length === 0 ? [layerFor(lower)] : s.left,
      right: !two ? s.right.slice(0, 1) : s.right.length < 2 ? [...s.right, layerFor(STRINGS)] : s.right,
    };
  })); };
  /** Alone on the keyboard, so it may also be one of the piano's own sounds. */
  const alone = layout === 'one' && setup.right.length === 1;
  const pick = (zone: ZoneName, layer: Layer, choice: SoundChoice) => {
    if ('sound' in choice) return changeLayer(zone, layer.id, withSound(layer, choice.sound));
    save({ expanded: null, values: toBuiltIn(preset, setup, choice.tone) });
  };

  const step = (value: number, by: number, min: number, max: number, set: (v: number) => void) => ({
    down: value > min ? () => set(Math.max(min, value - by)) : undefined,
    up: value < max ? () => set(Math.min(max, value + by)) : undefined,
  });
  /** What the strips on the left do not show: the finer settings of one sound. */
  const layerBox = (zone: ZoneName, layer: Layer) => {
    const set = (patch: Partial<Layer>) => changeLayer(zone, layer.id, patch);
    const level = (field: 'reverb' | 'chorus', label: string) =>
      <Mini label={label} value={String(Math.round(layer[field] / 16))} {...step(layer[field], 16, 0, 127, (v) => set({ [field]: v }))} />;
    const shape = (field: 'attack' | 'release', label: string) => {
      const value = layer[field] ?? 0;
      return <Mini label={label} value={signed(value / 10)} {...step(value, 10, -MAX_SHAPE, MAX_SHAPE, (v) => set({ [field]: v || undefined }))} />;
    };
    return (
      <div class={`box layer ${split ? zone : ''}`} key={layer.id}>
        <div class="layer-head">
          <strong>{soundName(layer.sound)}</strong>
          <button type="button" class="small" aria-label={`Remove ${soundName(layer.sound)}`}
            onClick={() => change((s) => ({ ...s, [zone]: s[zone].filter((l) => l.id !== layer.id) }))}>Remove</button>
        </div>
        <div class="minis">
          <Mini label="Transpose" value={signed(layer.transpose)} {...step(layer.transpose, 1, -11, 11, (v) => set({ transpose: v }))} />
          {level('reverb', 'Reverb')}
          {level('chorus', 'Chorus')}
          {shape('attack', 'Attack')}
          {shape('release', 'Release')}
        </div>
        <Choice label="Touch" options={CURVES.map((c) => [c, CURVE_NAMES[c]] as const)} value={layer.curve} set={(curve) => set({ curve })} />
        <div class="chips wrap">
          <button type="button" aria-pressed={layer.pedal} onClick={() => set({ pedal: !layer.pedal })}>Pedals</button>
          {setup.effect && <button type="button" aria-pressed={layer.effect} onClick={() => set({ effect: !layer.effect })}>{EFFECTS[setup.effect.type].name}</button>}
        </div>
      </div>
    );
  };

  const zoneSection = (zone: ZoneName, title: string) => (
    <section aria-label={title}>
      <h2>{title}</h2>
      {setup[zone].length === 0 && <p role="alert">No sound here yet, so these keys are silent.</p>}
      {setup[zone].map((layer) => layerBox(zone, layer))}
      {setup[zone].length < MAX_LAYERS && (
        <button type="button" class="plain" onClick={() => {
          const layer = layerFor(setup[zone].length ? STRINGS : DEFAULT_SOUND);
          change((s) => ({ ...s, [zone]: [...s[zone], layer] }));
          setPicking({ zone, layerId: layer.id });
        }}>{setup[zone].length ? 'Add a layer' : 'Add a sound'}</button>
      )}
    </section>
  );
  const { brightness = 0, eq = FLAT, temperament, reverbTime } = setup;
  const gain = (band: keyof Eq, label: string) => <Mini label={label} value={signed(eq[band])} {...step(eq[band], 1, -MAX_GAIN, MAX_GAIN, (db) => change(({ eq: old = FLAT, ...s }) => {
    const next = { ...old, [band]: db };
    return isFlat(next) ? s : { ...s, eq: next };
  }))} />;
  const tune = (next: Temperament) => change(({ temperament: _, ...s }) => (next.type === 'equal' ? s : { ...s, temperament: next }));
  const brighter = (by: number) => {
    const next = Math.max(-MAX_SHAPE, Math.min(MAX_SHAPE, brightness + by));
    const direction = by > 0 ? 'brighter' : 'mellower';
    if (next === brightness) { if (pianoIdeas(preset, direction).length) setIdeas(direction); return; }
    change((s) => brighten(s, next - (s.brightness ?? 0)));
  };

  const first = setup.right[0] ? { zone: 'right' as ZoneName, layerId: setup.right[0].id } : setup.left[0] ? { zone: 'left' as ZoneName, layerId: setup.left[0].id } : null;
  const aim = target && setup[target.zone].some((l) => l.id === target.layerId) ? target : first;
  const picked = aim && setup[aim.zone].find((l) => l.id === aim.layerId);
  const strips = (['left', 'right'] as const).flatMap((zone) => (zone === 'left' && !split ? [] : setup[zone].map((layer, i) => (
    <Strip key={layer.id} side={split ? zone : ''} label={split ? (zone === 'left' ? 'Left hand' : 'Right hand') : i === 0 ? 'Main sound' : `Layer ${i + 1}`}
      name={soundName(layer.sound)} on={side === 'sounds' && aim?.layerId === layer.id} choose={() => setPicking({ zone, layerId: layer.id })}>
      <Mini label="Octave" value={signed(layer.octave)} down={layer.octave > -3 ? () => changeLayer(zone, layer.id, { octave: layer.octave - 1 }) : undefined}
        up={layer.octave < 3 ? () => changeLayer(zone, layer.id, { octave: layer.octave + 1 }) : undefined} />
      <Mini label="Volume" value={String(layer.volume)} down={layer.volume > 0 ? () => changeLayer(zone, layer.id, { volume: Math.max(0, layer.volume - 8) }) : undefined}
        up={layer.volume < 127 ? () => changeLayer(zone, layer.id, { volume: Math.min(127, layer.volume + 8) }) : undefined} />
    </Strip>
  ))));
  const [ref, pager] = usePager<HTMLDivElement>();
  const [ideas, setIdeas] = useState<Direction | null>(null);
  return (
    <>
      <div class="editor-side">
        {head}
        <LatencyHint app={app} />
        <LayoutPicker value={layout} usb={usb} choose={choose} />
        <KeyboardStrip split={setup.split} keys={app.rig.keys} onSplit={split ? splitAt : undefined} />
        <div class="strips">{strips}</div>
      </div>
      <SideTabs side={side} choose={setSide} />
      {side === 'sounds' && picked && aim ? (
        <SoundPicker key={`${layout}-${aim.layerId}`} app={app} selected={{ sound: picked.sound }} live={live} builtIn={alone} pick={(choice) => pick(aim.zone, picked, choice)} />
      ) : (
      <div class="editor-main paged tone-settings" ref={ref}>
      <section>
        <h2>Tone</h2>
        <div class="minis">
          <Mini label="Brightness" value={signed(brightness / 10)} down={() => brighter(-10)} up={() => brighter(10)} />
          {gain('low', 'Low')}
          {!setup.effect && gain('mid', 'Middle')}
          {gain('high', 'High')}
        </div>
      </section>
      <section>
        <h2>Effects</h2>
        <Choice label="Effect" options={[['', 'None'] as const, ...EFFECT_NAMES.map((n) => [n, EFFECTS[n].name] as const)]} value={setup.effect?.type ?? ''}
          set={(type) => change((s) => ({ ...s, effect: type === '' ? null : { type, speed: EFFECTS[type].speeds[0] } }))} />
        {setup.effect && (
          <Choice label="Speed" options={EFFECTS[setup.effect.type].speeds.map((v) => [v, v[0].toUpperCase() + v.slice(1)] as const)} value={setup.effect.speed}
            set={(speed: Speed) => change((s) => ({ ...s, effect: s.effect && { ...s.effect, speed } }))} />
        )}
      </section>
      {split && zoneSection('left', 'Left side')}
      {zoneSection('right', split ? 'Right side' : 'Sounds')}
      <details class="more">
        <summary>Reverb, chorus and tuning</summary>
        <Choice label="Reverb" options={[[-1, 'As is'] as const, ...REVERB_TYPES.map((n, i) => [i, n] as const)]} value={setup.reverbType ?? -1}
          set={(v) => change((s) => ({ ...s, reverbType: v < 0 ? null : v }))} />
        <Choice label="Reverb length" options={[[0, 'As is'] as const, ...REVERB_TIMES.map(([n, v]) => [v, n] as const)]} value={reverbTime ?? 0}
          set={(v) => change(({ reverbTime: _, ...s }) => (v === 0 ? s : { ...s, reverbTime: v }))} />
        <Choice label="Chorus" options={[[-1, 'As is'] as const, ...CHORUS_TYPES.map((n, i) => [i, n] as const)]} value={setup.chorusType ?? -1}
          set={(v) => change((s) => ({ ...s, chorusType: v < 0 ? null : v }))} />
        <Choice label="Tuning" options={TEMPERAMENT_NAMES.map((n) => [n, TEMPERAMENTS[n].name] as const)} value={temperament?.type ?? 'equal'}
          set={(type: TemperamentName) => tune({ type, key: temperament?.key ?? 0 })} />
        {temperament && (
          <Choice label="In the key of" options={NOTE_NAMES.map((n, i) => [i, n] as const)} value={temperament.key} set={(key) => tune({ ...temperament, key })} />
        )}
      </details>
      {foot}
      </div>
      )}
      {side === 'settings' && pager}
      {ideas && <IdeasSheet app={app} preset={preset} direction={ideas} choose={save} close={() => setIdeas(null)} />}
    </>
  );
}
