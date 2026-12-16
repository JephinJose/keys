import { usePager } from './Paged';
import type { ComponentChildren } from 'preact';
import { useState } from 'preact/hooks';
import type { KeysApp } from '../app';
import { brighten, layerFor, pianoIdeas, toBuiltIn, twinOf } from '../presets/convert';
import {
  CURVES, LOWER_ORGAN, EFFECTS, EFFECT_NAMES, FLAT, MAX_GAIN, MAX_SHAPE, isFlat, soundName,
  type Curve, type Eq, type Speed, type ExpandedSetup, type Layer, type ZoneName,
} from '../presets/expanded';
import type { Preset } from '../presets/preset';
import { familyOfSound } from '../presets/family';
import type { Save } from './Editor';
import { KeyboardStrip } from './KeyboardStrip';
import { DEFAULT_SPLIT, signed } from './labels';
import { LayoutPicker, type Layout, type SwitchLayout } from './LayoutPicker';
import { hiddenReady, linkType } from '../link';
import { IdeasSheet, type Direction } from './PlayControls';
import type { SoundChoice } from './SoundList';
import { SoundPicker } from './SoundPicker';
import { Mini, SideTabs, Strip, type Side } from './ToneParts';

const CURVE_NAMES: Record<Curve, string> = { linear: 'Normal', soft: 'Light', hard: 'Heavy', organ: 'Even' };
const BASS = '33/0/67';
const STRINGS = '50/0/71';

function LatencyHint({ app }: { app: KeysApp }) {
  const { roundTrip } = app.findings;
  const bluetooth = linkType(app.rig.transport) === 'Bluetooth';
  if (roundTrip) return roundTrip.ok ? null : <p role="alert">{roundTrip.verdict}</p>;
  return bluetooth
    ? <p class="hint">Over Bluetooth, notes may come late. Measure it in Lab under Timing, or use a USB cable.</p>
    : null;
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
  const setPicking = (at: { zone: ZoneName; layerId: string }) => setTarget(at);
  const usb = hiddenReady(app);

  const change = (edit: (now: ExpandedSetup) => ExpandedSetup) => {
    // Read the latest version: two quick edits must not undo each other.
    const { stage } = app;
    const now = (stage.current?.id === preset.id ? stage.current : library.find(preset.id))?.expanded;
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
  /** Alone on the keyboard, a built-in tone makes the preset the piano's own again; layered, its twin plays through the app. */
  const alone = layout === 'one' && setup.right.length === 1;
  const pick = (zone: ZoneName, layer: Layer, choice: SoundChoice) => {
    if ('sound' in choice) return changeLayer(zone, layer.id, withSound(layer, choice.sound));
    if (!alone) return changeLayer(zone, layer.id, withSound(layer, twinOf(choice.tone)));
    save({ expanded: null, values: toBuiltIn(preset, setup, choice.tone) });
  };

  const step = (value: number, by: number, min: number, max: number, set: (v: number) => void) => ({
    down: value > min ? () => set(Math.max(min, value - by)) : undefined,
    up: value < max ? () => set(Math.min(max, value + by)) : undefined,
  });
  /** One of a few named choices, stepped like a number. */
  const cycle = <T,>(label: string, options: readonly (readonly [T, string])[], value: T, set: (v: T) => void) => {
    const at = Math.max(0, options.findIndex(([v]) => v === value));
    return <Mini label={label} value={options[at][1]} down={at > 0 ? () => set(options[at - 1][0]) : undefined}
      up={at < options.length - 1 ? () => set(options[at + 1][0]) : undefined} />;
  };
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
      <section class={`layer-settings ${split ? zone : ''}`} key={layer.id} aria-label={soundName(layer.sound)}>
        <div class="layer-head">
          <h2>{soundName(layer.sound)}</h2>
          <div class="chips">
            {setup.effect && <button type="button" aria-pressed={layer.effect} onClick={() => set({ effect: !layer.effect })}>Effect</button>}
          </div>
        </div>
        <div class="minis">
          <Mini label="Transpose" value={signed(layer.transpose)} {...step(layer.transpose, 1, -11, 11, (v) => set({ transpose: v }))} />
          {level('reverb', 'Reverb')}
          {level('chorus', 'Chorus')}
          {shape('attack', 'Attack')}
          {shape('release', 'Release')}
          {cycle('Touch', CURVES.map((c) => [c, CURVE_NAMES[c]] as const), layer.curve, (curve) => set({ curve }))}
        </div>
      </section>
    );
  };

  const { brightness = 0, eq = FLAT } = setup;
  const gain = (band: keyof Eq, label: string) => <Mini label={label} value={signed(eq[band])} {...step(eq[band], 1, -MAX_GAIN, MAX_GAIN, (db) => change(({ eq: old = FLAT, ...s }) => {
    const next = { ...old, [band]: db };
    return isFlat(next) ? s : { ...s, eq: next };
  }))} />;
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
      name={soundName(layer.sound)} on={aim?.layerId === layer.id} choose={() => setPicking({ zone, layerId: layer.id })}>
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
        <SoundPicker key={`${layout}-${aim.layerId}`} app={app} selected={{ sound: picked.sound }} live={live} pick={(choice) => pick(aim.zone, picked, choice)} />
      ) : (
      <div class="editor-main paged tone-settings" ref={ref}>
      {/* One page for the sound chosen on the left: its own settings, then the tone and effect it shares. */}
      {picked && aim && layerBox(aim.zone, picked)}
      {!picked && <p role="alert">No sound here yet, so these keys are silent.</p>}
      <section>
        <h2>Tone</h2>
        <div class="minis">
          <Mini label="Brightness" value={signed(brightness / 10)} down={() => brighter(-10)} up={() => brighter(10)} />
          {gain('low', 'Low')}
          {!setup.effect && gain('mid', 'Middle')}
          {gain('high', 'High')}
          {cycle('Effect', [['', 'None'] as const, ...EFFECT_NAMES.map((n) => [n, EFFECTS[n].name] as const)], setup.effect?.type ?? '',
            (type) => change((s) => ({ ...s, effect: type === '' ? null : { type, speed: EFFECTS[type].speeds[0] } })))}
          {setup.effect && cycle('Speed', EFFECTS[setup.effect.type].speeds.map((v) => [v, v[0].toUpperCase() + v.slice(1)] as const), setup.effect.speed,
            (speed: Speed) => change((s) => ({ ...s, effect: s.effect && { ...s.effect, speed } })))}
        </div>
      </section>
      {foot}
      </div>
      )}
      {side === 'settings' && pager}
      {ideas && <IdeasSheet app={app} preset={preset} direction={ideas} choose={save} close={() => setIdeas(null)} />}
    </>
  );
}
