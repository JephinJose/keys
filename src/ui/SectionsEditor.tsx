import type { ComponentChildren } from 'preact';
import { useState } from 'preact/hooks';
import type { KeysApp } from '../app';
import { hiddenReady } from '../link';
import {
  MAX_OCTAVE, MAX_SOUNDS, canDivide, canLayer, changeLayer, changeSection, divide, firstKey, lastKey, moveSplit, newLayer, removeSection,
  withSound, type Sections,
} from '../multisplit/setup';
import { CURVES, MAX_SHAPE, soundName, type Curve, type Layer } from '../presets/expanded';
import { noteName, signed } from './labels';
import { usePager } from './Paged';
import { SoundPicker } from './SoundPicker';
import { SplitKeyboard } from './SplitKeyboard';
import { Mini, SideTabs, Strip, type Side } from './ToneParts';
import './multisplit.css';

const CURVE_NAMES: Record<Curve, string> = { linear: 'Normal', soft: 'Light', hard: 'Heavy', organ: 'Even' };

/** − and + for a number, dark at either end. */
const step = (value: number, by: number, min: number, max: number, set: (v: number) => void) => ({
  down: value > min ? () => set(Math.max(min, value - by)) : undefined,
  up: value < max ? () => set(Math.min(max, value + by)) : undefined,
});

/** The keyboard with its split points, the chosen section below it and its sounds beside that. For the Multi-split page and for a preset. */
export function SectionsEditor({ app, setup, now, change, children }: {
  app: KeysApp;
  setup: Sections;
  /** Read when a button is tapped, so two quick edits never undo each other. */
  now: () => Sections;
  change: (edit: <S extends Sections>(setup: S) => S) => void;
  /** Between the buttons and the hint. */
  children?: ComponentChildren;
}) {
  const [at, setAt] = useState<{ section: string; layer: string } | null>(null);
  const [side, setSide] = useState<Side>('sounds');
  const index = Math.max(0, setup.sections.findIndex((s) => s.id === at?.section));
  const section = setup.sections[index];
  const layer = section.layers.find((l) => l.id === at?.layer) ?? section.layers[0];
  const setLayer = (patch: Partial<Layer>, id = layer.id) => change((s) => changeLayer(s, id, patch));
  const [ref, pager] = usePager<HTMLDivElement>();

  const level = (field: 'reverb' | 'chorus', label: string) =>
    <Mini label={label} value={String(Math.round(layer[field] / 16))} {...step(layer[field], 16, 0, 127, (v) => setLayer({ [field]: v }))} />;
  const shape = (field: 'attack' | 'release', label: string) => {
    const value = layer[field] ?? 0;
    return <Mini label={label} value={signed(value / 10)} {...step(value, 10, -MAX_SHAPE, MAX_SHAPE, (v) => setLayer({ [field]: v || undefined }))} />;
  };
  const curve = CURVES.indexOf(layer.curve);

  return (
    <>
      <SplitKeyboard setup={setup} keys={app.rig.keys} chosen={index} choose={(i) => setAt({ section: setup.sections[i].id, layer: '' })}
        move={(i, to) => { if (now().splits[i] !== moveSplit(now(), i, to).splits[i]) change((s) => moveSplit(s, i, to)); }} />

      <div class={`ms-side s${index}`}>
        <div class="ms-head" role="group" aria-label={`Section ${index + 1}`}>
          <Mini label="Section octave" value={signed(section.octave)}
            {...step(section.octave, 1, -MAX_OCTAVE, MAX_OCTAVE, (octave) => change((s) => changeSection(s, section.id, (now) => ({ ...now, octave }))))} />
          {index > 0 && <Edge label="From" value={firstKey(setup, index)} move={(by) => change((s) => moveSplit(s, index - 1, s.splits[index - 1] + by))}
            can={(by) => moveSplit(setup, index - 1, setup.splits[index - 1] + by).splits[index - 1] !== setup.splits[index - 1]} />}
          {index < setup.splits.length && <Edge label="To" value={lastKey(setup, index)} move={(by) => change((s) => moveSplit(s, index, s.splits[index] + by))}
            can={(by) => moveSplit(setup, index, setup.splits[index] + by).splits[index] !== setup.splits[index]} />}
        </div>
        <div class="strips">
          {section.layers.map((l, i) => (
            <Strip key={l.id} side="" label={i === 0 ? 'Main sound' : `Layer ${i + 1}`} name={soundName(l.sound)} on={l.id === layer.id}
              choose={() => setAt({ section: section.id, layer: l.id })}>
              <Mini label="Octave" value={signed(l.octave)} {...step(l.octave, 1, -3, 3, (octave) => setLayer({ octave }, l.id))} />
              <Mini label="Volume" value={String(l.volume)} {...step(l.volume, 8, 0, 127, (volume) => setLayer({ volume }, l.id))} />
              {section.layers.length > 1 && (
                <button type="button" class="ms-remove" aria-label={`Remove ${soundName(l.sound)}`}
                  onClick={() => change((s) => changeSection(s, section.id, (now) => (now.layers.length > 1 ? { ...now, layers: now.layers.filter((x) => x.id !== l.id) } : now)))}>✕</button>
              )}
            </Strip>
          ))}
        </div>
        <div class="ms-actions">
          <button type="button" disabled={!canLayer(setup, index)} onClick={() => {
            const made = newLayer();
            change((s) => (canLayer(s, index) ? changeSection(s, section.id, (now) => ({ ...now, layers: [...now.layers, made] })) : s));
            setAt({ section: section.id, layer: made.id });
            setSide('sounds');
          }}>Add layer</button>
          <button type="button" disabled={!canDivide(setup, index)} onClick={() => {
            change((s) => divide(s, index));
            setAt({ section: now().sections[index + 1]?.id ?? section.id, layer: '' });
            setSide('sounds');
          }}>Split here</button>
          <button type="button" class="danger" disabled={setup.sections.length < 2} onClick={() => { change((s) => removeSection(s, index)); setAt(null); }}>Remove section</button>
        </div>
        {children}
        <p class="hint">Up to {MAX_SOUNDS} sounds in all.{!hiddenReady(app) && ' It needs the piano on a USB cable.'}</p>
      </div>

      <div class="ms-main">
        <SideTabs side={side} choose={setSide} />
        {side === 'sounds'
          ? <SoundPicker key={layer.id} app={app} selected={{ sound: layer.sound }} builtIn={false} pick={(choice) => { if ('sound' in choice) setLayer(withSound(layer, choice.sound)); }} />
          : (
            <>
              <div class="tone-settings paged" ref={ref}>
                <section aria-label={soundName(layer.sound)}>
                  <h2>{soundName(layer.sound)}</h2>
                  <div class="minis">
                    <Mini label="Transpose" value={signed(layer.transpose)} {...step(layer.transpose, 1, -11, 11, (transpose) => setLayer({ transpose }))} />
                    {level('reverb', 'Reverb')}
                    {level('chorus', 'Chorus')}
                    {shape('attack', 'Attack')}
                    {shape('release', 'Release')}
                    <Mini label="Touch" value={CURVE_NAMES[layer.curve]} {...step(curve, 1, 0, CURVES.length - 1, (i) => setLayer({ curve: CURVES[i] }))} />
                    <Mini label="Pedal" value={layer.pedal ? 'On' : 'Off'} {...step(Number(layer.pedal), 1, 0, 1, (on) => setLayer({ pedal: on === 1 }))} />
                  </div>
                </section>
              </div>
              {pager}
            </>
          )}
      </div>
    </>
  );
}

/** Where a section starts or ends, one key at a time. */
function Edge({ label, value, move, can }: { label: string; value: number; move: (by: number) => void; can: (by: number) => boolean }) {
  return <Mini label={label} value={noteName(value)} down={can(-1) ? () => move(-1) : undefined} up={can(1) ? () => move(1) : undefined} />;
}
