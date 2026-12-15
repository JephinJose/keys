import { usePager } from './Paged';
import type { ComponentChildren } from 'preact';
import { useState } from 'preact/hooks';
import type { KeysApp } from '../app';
import { brighten, layerFor, pianoIdeas, toBuiltIn } from '../presets/convert';
import {
  CURVES, DEFAULT_SOUND, LOWER_ORGAN, EFFECTS, EFFECT_NAMES, FLAT, MAX_GAIN, MAX_LAYERS, MAX_SHAPE, isFlat, soundName,
  type Curve, type EffectName, type Eq, type Speed, type ExpandedSetup, type Layer, type ZoneName,
} from '../presets/expanded';
import type { Preset } from '../presets/preset';
import { TEMPERAMENTS, TEMPERAMENT_NAMES, type Temperament, type TemperamentName } from '../presets/temperament';
import { CHORUS_TYPES, REVERB_TYPES } from '../protocol/gs';
import { familyOfSound } from '../presets/family';
import type { Save } from './Editor';
import { KeyboardStrip } from './KeyboardStrip';
import { DEFAULT_SPLIT, NOTE_NAMES, noteName, signed } from './labels';
import { LayoutPicker, type Layout } from './LayoutPicker';
import { hiddenReady, linkType } from '../link';
import { IdeasSheet, type Direction } from './PlayControls';
import type { SoundChoice } from './SoundList';
import { SoundPicker } from './SoundPicker';
import { Mini, SideTabs, Strip, type Side } from './ToneParts';

const CURVE_NAMES: Record<Curve, string> = { linear: 'Normal', soft: 'Soft, easier to play loud', hard: 'Hard, more control when quiet', organ: 'Organ, always equally loud' };
const BASS = '33/0/67';
const STRINGS = '50/0/71';
const REVERB_TIMES = [['Very short', 20], ['Short', 45], ['Medium', 64], ['Long', 90], ['Very long', 120]] as const;
const range = (min: number, max: number) => Array.from({ length: max - min + 1 }, (_, i) => min + i);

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
export function ExpandedEditor({ app, preset, setup, save, live, head, sound, foot, fresh = false }: {
  app: KeysApp;
  fresh?: boolean;
  preset: Preset;
  setup: ExpandedSetup;
  save: Save;
  live: boolean;
  head: ComponentChildren;
  sound: ComponentChildren;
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
  const choose = (next: Layout) => { setTarget(null); setSide('sounds'); change((s) => {
    const two = next === 'two' || next === 'split2';
    const lower = familyOfSound(s.right[0]?.sound ?? '') === 'organ' ? LOWER_ORGAN : BASS;
    return {
      ...s,
      split: next === 'split' || next === 'split2' ? s.split ?? DEFAULT_SPLIT : null,
      left: next !== 'one' && next !== 'two' && s.left.length === 0 ? [layerFor(lower)] : s.left,
      right: !two ? s.right.slice(0, 1) : s.right.length < 2 ? [...s.right, layerFor(STRINGS)] : s.right,
    };
  }); };
  /** Alone on the keyboard, so it may also be one of the piano's own sounds. */
  const alone = layout === 'one' && setup.right.length === 1;
  const pick = (zone: ZoneName, layer: Layer, choice: SoundChoice) => {
    if ('sound' in choice) return changeLayer(zone, layer.id, withSound(layer, choice.sound));
    save({ expanded: null, values: toBuiltIn(preset, setup, choice.tone) });
  };

  const layerBox = (zone: ZoneName, layer: Layer, index: number) => {
    const at = `${zone}-${index}`;
    const set = (patch: Partial<Layer>) => changeLayer(zone, layer.id, patch);
    const level = (field: 'volume' | 'reverb' | 'chorus', label: string) => (
      <div class="field">
        <label for={`${at}-${field}`}>{label}</label>
        <div class="slider">
          <input id={`${at}-${field}`} type="range" min={0} max={127} value={layer[field]}
            onInput={(e) => set({ [field]: Number(e.currentTarget.value) })} />
          <output>{layer[field]}</output>
        </div>
      </div>
    );
    const envelope = (field: 'attack' | 'release', label: string) => {
      const value = layer[field] ?? 0;
      return (
        <div class="field">
          <label for={`${at}-${field}`}>{label}</label>
          <div class="slider">
            <input id={`${at}-${field}`} type="range" min={-MAX_SHAPE} max={MAX_SHAPE} value={value}
              onInput={(e) => set({ [field]: Number(e.currentTarget.value) || undefined })} />
            <output>{signed(value)}</output>
          </div>
        </div>
      );
    };
    const shift = (field: 'octave' | 'transpose', label: string, max: number) => (
      <div class="field">
        <label for={`${at}-${field}`}>{label}</label>
        <div>
          <select id={`${at}-${field}`} value={String(layer[field])} onChange={(e) => set({ [field]: Number(e.currentTarget.value) })}>
            {range(-max, max).map((n) => <option key={n} value={String(n)}>{signed(n)}</option>)}
          </select>
        </div>
      </div>
    );
    return (
      <div class="box layer" key={layer.id}>
        <button type="button" class={`sound-button ${split ? zone : ''}`} onClick={() => setPicking({ zone, layerId: layer.id })}>
          <small>Change sound</small>{soundName(layer.sound)}
        </button>
        {level('volume', 'Volume')}
        {shift('octave', 'Octave', 3)}
        <details>
          <summary>More</summary>
          {shift('transpose', 'Transpose', 11)}
          <div class="field">
            <label for={`${at}-curve`}>Touch</label>
            <div>
              <select id={`${at}-curve`} value={layer.curve} onChange={(e) => set({ curve: e.currentTarget.value as Curve })}>
                {CURVES.map((c) => <option key={c} value={c}>{CURVE_NAMES[c]}</option>)}
              </select>
            </div>
          </div>
          {level('reverb', 'Reverb')}
          {level('chorus', 'Chorus')}
          {envelope('attack', 'Attack, slower to the right')}
          {envelope('release', 'Release, longer to the right')}
          <label class="check">
            <input type="checkbox" checked={layer.pedal} onChange={(e) => set({ pedal: e.currentTarget.checked })} />
            Follows the pedals
          </label>
          {setup.effect && (
            <label class="check">
              <input type="checkbox" checked={layer.effect} onChange={(e) => set({ effect: e.currentTarget.checked })} />
              Uses the {EFFECTS[setup.effect.type].name.toLowerCase()}
            </label>
          )}
        </details>
        <button type="button" class="plain" aria-label={`Remove ${soundName(layer.sound)}`}
          onClick={() => change((s) => ({ ...s, [zone]: s[zone].filter((l) => l.id !== layer.id) }))}>Remove</button>
      </div>
    );
  };

  const zoneSection = (zone: ZoneName, title: string) => (
    <section aria-label={title}>
      <h2>{title}</h2>
      {setup[zone].length === 0 && <p role="alert">No sound here yet, so these keys are silent.</p>}
      {setup[zone].map((layer, i) => layerBox(zone, layer, i))}
      {setup[zone].length < MAX_LAYERS && (
        <button type="button" class="plain" onClick={() => {
          const layer = layerFor(setup[zone].length ? STRINGS : DEFAULT_SOUND);
          change((s) => ({ ...s, [zone]: [...s[zone], layer] }));
          setPicking({ zone, layerId: layer.id });
        }}>{setup[zone].length ? 'Add a layer' : 'Add a sound'}</button>
      )}
    </section>
  );
  const effect = (field: 'reverbType' | 'chorusType', label: string, names: readonly string[]) => (
    <div class="field">
      <label for={field}>{label}</label>
      <div>
        <select id={field} value={String(setup[field] ?? '')} onChange={(e) => {
          const v = e.currentTarget.value;
          change((s) => ({ ...s, [field]: v === '' ? null : Number(v) }));
        }}>
          <option value="">Leave as is</option>
          {names.map((name, i) => <option key={name} value={String(i)}>{name}</option>)}
        </select>
      </div>
    </div>
  );

  const slider = (field: string, label: string, value: number, limit: number, set: (value: number) => void, unit = '') => (
    <div class="field">
      <label for={field}>{label}</label>
      <div class="slider">
        <input id={field} type="range" min={-limit} max={limit} value={value} onInput={(e) => set(Number(e.currentTarget.value))} />
        <output>{signed(value)}{unit}</output>
      </div>
    </div>
  );
  const { brightness = 0, eq = FLAT, temperament, reverbTime } = setup;
  const gain = (band: keyof Eq, label: string) => slider(`eq-${band}`, label, eq[band], MAX_GAIN, (db) => change(({ eq: old = FLAT, ...s }) => {
    const next = { ...old, [band]: db };
    return isFlat(next) ? s : { ...s, eq: next };
  }), ' dB');
  const tune = (next: Temperament) => change(({ temperament: _, ...s }) => (next.type === 'equal' ? s : { ...s, temperament: next }));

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
        <SoundPicker app={app} selected={{ sound: picked.sound }} live={live} builtIn={alone} pick={(choice) => pick(aim.zone, picked, choice)} />
      ) : (
      <div class="editor-main paged" ref={ref}>{pager}
        {split && (
          <>
            <div class="field">
              <label for="split">Right side starts at</label>
              <div>
                <select id="split" value={String(setup.split)} onChange={(e) => splitAt(Number(e.currentTarget.value))}>
                  {range(22, 108).map((n) => (
                    <option key={n} value={String(n)}>{noteName(n)}{n === DEFAULT_SPLIT ? ' (usual)' : ''}</option>
                  ))}
                </select>
              </div>
            </div>
          </>
        )}
        {sound}
      {split && zoneSection('left', 'Left side')}
      {zoneSection('right', split ? 'Right side' : 'Sounds')}
      <section>
        <h2>Tone</h2>
        {slider('brightness', 'Brightness', brightness, MAX_SHAPE, (v) => {
          change((s) => brighten(s, v - (s.brightness ?? 0)));
          const direction = v > 0 ? 'brighter' : 'mellower';
          if (Math.abs(v) === MAX_SHAPE && pianoIdeas(preset, direction).length) setIdeas(direction);
        })}
        {gain('low', 'Low')}
        {!setup.effect && gain('mid', 'Middle')}
        {gain('high', 'High')}
        {setup.effect && <p class="hint">With an effect on, the piano has no room for the middle band.</p>}
      </section>
      <section>
        <h2>Effects</h2>
        <div class="field">
          <label for="effect">Effect</label>
          <div>
            <select id="effect" value={setup.effect?.type ?? ''} onChange={(e) => {
              const type = e.currentTarget.value as EffectName | '';
              change((s) => ({ ...s, effect: type === '' ? null : { type, speed: EFFECTS[type].speeds[0] } }));
            }}>
              <option value="">None</option>
              {EFFECT_NAMES.map((name) => <option key={name} value={name}>{EFFECTS[name].name}</option>)}
            </select>
          </div>
        </div>
        {setup.effect && (
          <>
            <div class="field">
              <label for="effect-speed">Effect speed</label>
              <div>
                <select id="effect-speed" value={setup.effect.speed} onChange={(e) => {
                  const speed = e.currentTarget.value as Speed;
                  change((s) => ({ ...s, effect: s.effect && { ...s.effect, speed } }));
                }}>
                  {EFFECTS[setup.effect.type].speeds.map((s) => <option key={s} value={s}>{s[0].toUpperCase() + s.slice(1)}</option>)}
                </select>
              </div>
            </div>
            <p class="hint">The piano has one effect. To keep a sound out of it, open More on that sound.</p>
          </>
        )}
        {effect('reverbType', 'Reverb type', REVERB_TYPES)}
        <div class="field">
          <label for="reverbTime">Reverb length</label>
          <div>
            <select id="reverbTime" value={String(reverbTime ?? '')} onChange={(e) => {
              const v = e.currentTarget.value;
              change(({ reverbTime: _, ...s }) => (v === '' ? s : { ...s, reverbTime: Number(v) }));
            }}>
              <option value="">Leave as is</option>
              {REVERB_TIMES.map(([label, v]) => <option key={v} value={String(v)}>{label}</option>)}
            </select>
          </div>
        </div>
        {effect('chorusType', 'Chorus type', CHORUS_TYPES)}
      </section>
      <section>
        <h2>Temperament</h2>
        <div class="field">
          <label for="temperament">Tuning</label>
          <div>
            <select id="temperament" value={temperament?.type ?? 'equal'} onChange={(e) =>
              tune({ type: e.currentTarget.value as TemperamentName, key: temperament?.key ?? 0 })}>
              {TEMPERAMENT_NAMES.map((name) => <option key={name} value={name}>{TEMPERAMENTS[name].name}</option>)}
            </select>
          </div>
        </div>
        {temperament && (
          <div class="field">
            <label for="temperament-key">In the key of</label>
            <div>
              <select id="temperament-key" value={String(temperament.key)} onChange={(e) => tune({ ...temperament, key: Number(e.currentTarget.value) })}>
                {NOTE_NAMES.map((name, i) => <option key={name} value={String(i)}>{name}</option>)}
              </select>
            </div>
          </div>
        )}
      </section>
      {foot}
      </div>
      )}
      {ideas && <IdeasSheet app={app} preset={preset} direction={ideas} choose={save} close={() => setIdeas(null)} />}
    </>
  );
}
