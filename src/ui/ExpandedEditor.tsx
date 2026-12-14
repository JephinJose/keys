import { useState } from 'preact/hooks';
import type { KeysApp } from '../app';
import {
  CURVES, DEFAULT_SOUND, EFFECTS, EFFECT_NAMES, MAX_LAYERS, createLayer, soundName,
  type Curve, type EffectName, type Speed, type ExpandedSetup, type Layer, type ZoneName,
} from '../presets/expanded';
import { newId } from '../presets/preset';
import { CHORUS_TYPES, REVERB_TYPES } from '../protocol/gs';
import { noteName } from './labels';
import { SoundPicker } from './SoundPicker';

const CURVE_NAMES: Record<Curve, string> = { linear: 'Normal', soft: 'Soft, easier to play loud', hard: 'Hard, more control when quiet' };
const DEFAULT_SPLIT = 54; // the piano's own default, F♯3
const signed = (n: number) => (n > 0 ? `+${n}` : String(n));
const range = (min: number, max: number) => Array.from({ length: max - min + 1 }, (_, i) => min + i);

function LatencyHint({ app }: { app: KeysApp }) {
  const { roundTrip } = app.findings;
  const { kind, transport } = app.rig;
  const bluetooth = kind === 'web-bluetooth' || /bluetooth/i.test(transport.name ?? '');
  if (roundTrip) return roundTrip.ok ? null : <p role="alert">{roundTrip.verdict}</p>;
  return bluetooth
    ? <p class="hint">Over Bluetooth, notes may come late. Measure it in Lab under Timing, or use a USB cable.</p>
    : null;
}

export function ExpandedEditor({ app, id, setup }: { app: KeysApp; id: string; setup: ExpandedSetup }) {
  const { library } = app;
  const [picking, setPicking] = useState<{ zone: ZoneName; layerId: string } | null>(null);

  const change = (edit: (now: ExpandedSetup) => ExpandedSetup) => {
    // Read the latest version: two quick edits must not undo each other.
    const now = library.find(id)?.expanded;
    if (!now) return;
    library.update(id, { expanded: edit(now) });
    const updated = library.find(id);
    if (updated) app.rig.recaller.refresh(updated);
  };
  const changeLayer = (zone: ZoneName, layerId: string, patch: Partial<Layer>) =>
    change((s) => ({ ...s, [zone]: s[zone].map((l) => (l.id === layerId ? { ...l, ...patch } : l)) }));

  const layerBox = (zone: ZoneName, layer: Layer, index: number) => {
    const at = `${zone}-${index}`;
    const set = (patch: Partial<Layer>) => changeLayer(zone, layer.id, patch);
    const slider = (field: 'volume' | 'reverb' | 'chorus', label: string) => (
      <div class="field">
        <label for={`${at}-${field}`}>{label}</label>
        <div class="slider">
          <input id={`${at}-${field}`} type="range" min={0} max={127} value={layer[field]}
            onInput={(e) => set({ [field]: Number(e.currentTarget.value) })} />
          <output>{layer[field]}</output>
        </div>
      </div>
    );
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
        <button type="button" class="plain sound-button" onClick={() => setPicking({ zone, layerId: layer.id })}>
          {soundName(layer.sound)}<small>Change sound</small>
        </button>
        {slider('volume', 'Volume')}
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
          {slider('reverb', 'Reverb')}
          {slider('chorus', 'Chorus')}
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
          const layer = createLayer(newId(), DEFAULT_SOUND);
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

  const picked = picking && setup[picking.zone].find((l) => l.id === picking.layerId);
  return (
    <>
      <LatencyHint app={app} />
      <section>
        <h2>Keyboard</h2>
        <div class="field">
          <label for="split">Right side starts at</label>
          <div>
            <select id="split" value={String(setup.split ?? '')} onChange={(e) => {
              const v = e.currentTarget.value;
              change((s) => {
                const split = v === '' ? null : Number(v);
                const left = split !== null && s.left.length === 0 ? [createLayer(newId(), DEFAULT_SOUND)] : s.left;
                return { ...s, split, left };
              });
            }}>
              <option value="">No split</option>
              {range(22, 108).map((n) => (
                <option key={n} value={String(n)}>{noteName(n)}{n === DEFAULT_SPLIT ? ' (usual)' : ''}</option>
              ))}
            </select>
          </div>
        </div>
      </section>
      {setup.split !== null && zoneSection('left', 'Left side')}
      {zoneSection('right', setup.split === null ? 'Sounds' : 'Right side')}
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
        {effect('chorusType', 'Chorus type', CHORUS_TYPES)}
      </section>
      {picking && picked && (
        <SoundPicker library={library} selected={picked.sound} live={app.rig.recaller.playingId === id}
          pick={(sound) => changeLayer(picking.zone, picking.layerId, { sound })} close={() => setPicking(null)} />
      )}
    </>
  );
}
