import type { ComponentChildren } from 'preact';
import { useState } from 'preact/hooks';
import type { KeysApp } from '../app';
import { hiddenReady } from '../link';
import {
  MAX_OCTAVE, MAX_SOUNDS, canDivide, canLayer, changeLayer, changeSection, divide, firstKey, lastKey, moveSplit, newLayer, removeSection,
  soundCount, withSound, type Sections,
} from '../multisplit/setup';
import { addLevel, followsTouch, levelNames, movePoint, removeLevel, touchSection } from '../multisplit/touch';
import { newId } from '../presets/preset';
import { CURVES, MAX_BLEND, MAX_SHAPE, soundName, type Curve, type Layer, type Touch } from '../presets/expanded';
import { noteName, signed } from './labels';
import { usePager } from './Paged';
import { SoundPicker } from './SoundPicker';
import { SplitKeyboard } from './SplitKeyboard';
import { Mini, SideTabs, Strip, type Side } from './ToneParts';
import { TouchGraph } from './TouchGraph';
import './multisplit.css';

const CURVE_NAMES: Record<Curve, string> = { linear: 'Normal', soft: 'Light', hard: 'Heavy', organ: 'Even' };

/** − and + for a number, dark at either end. */
const step = (value: number, by: number, min: number, max: number, set: (v: number) => void) => ({
  down: value > min ? () => set(Math.max(min, value - by)) : undefined,
  up: value < max ? () => set(Math.min(max, value + by)) : undefined,
});

/**
 * The keyboard with its split points, the chosen section below it and its sounds beside that. For the pages
 * under Utilities and for a preset. Where the sound follows the touch, layers are levels, with a tab for their graph.
 */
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
  const byTouch = followsTouch(setup);
  const [side, setSide] = useState<Side>(byTouch ? 'touch' : 'sounds');
  const index = Math.max(0, setup.sections.findIndex((s) => s.id === at?.section));
  const section = setup.sections[index];
  const layer = section.layers.find((l) => l.id === at?.layer) ?? section.layers[0];
  const setLayer = (patch: Partial<Layer>, id = layer.id) => change((s) => changeLayer(s, id, patch));
  const [ref, pager] = usePager<HTMLDivElement>();
  const level = section.layers.indexOf(layer);
  const { touch } = section;
  const names = levelNames(section.layers.length, touch?.add ?? false);
  const setTouch = (edit: (touch: Touch) => Touch) => change((s) => changeSection(s, section.id, (now) => (now.touch ? { ...now, touch: edit(now.touch) } : now)));

  const send = (field: 'reverb' | 'chorus', label: string) =>
    <Mini label={label} value={String(Math.round(layer[field] / 16))} {...step(layer[field], 16, 0, 127, (v) => setLayer({ [field]: v }))} />;
  const shape = (field: 'attack' | 'release', label: string) => {
    const value = layer[field] ?? 0;
    return <Mini label={label} value={signed(value / 10)} {...step(value, 10, -MAX_SHAPE, MAX_SHAPE, (v) => setLayer({ [field]: v || undefined }))} />;
  };
  const bright = (l: Layer) => <Mini label="Brightness" value={signed((l.brightness ?? 0) / 10)}
    {...step(l.brightness ?? 0, 10, -MAX_SHAPE, MAX_SHAPE, (v) => setLayer({ brightness: v || undefined }, l.id))} />;
  const octave = (l: Layer) => <Mini label="Octave" value={signed(l.octave)} {...step(l.octave, 1, -3, 3, (v) => setLayer({ octave: v }, l.id))} />;
  const curve = CURVES.indexOf(layer.curve);
  const warning = !hiddenReady(app) ? ' It needs the piano on a USB cable.'
    : byTouch && app.rig.session.state.values.keyTouch === 0 ? ' Key touch is on Fix, so every strike counts the same. Change it on the piano.' : '';

  return (
    <>
      <SplitKeyboard setup={setup} keys={app.rig.keys} chosen={index} choose={(i) => setAt({ section: setup.sections[i].id, layer: '' })}
        move={(i, to) => { if (now().splits[i] !== moveSplit(now(), i, to).splits[i]) change((s) => moveSplit(s, i, to)); }} />

      <div class={`ms-side s${index}${touch ? ' touch' : ''}`}>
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
            <Strip key={l.id} side="" label={touch ? names[i] : i === 0 ? 'Main sound' : `Layer ${i + 1}`} name={soundName(l.sound)} on={l.id === layer.id}
              choose={() => setAt({ section: section.id, layer: l.id })}>
              {/* What a level is for is its colour. Its octave is in Settings. */}
              {touch ? bright(l) : octave(l)}
              <Mini label="Volume" value={String(l.volume)} {...step(l.volume, 8, 0, 127, (volume) => setLayer({ volume }, l.id))} />
              {section.layers.length > 1 && (
                <button type="button" class="ms-remove" aria-label={`Remove ${soundName(l.sound)}`}
                  onClick={() => change((s) => changeSection(s, section.id, (now) => removeLevel(now, now.layers.findIndex((x) => x.id === l.id))))}>✕</button>
              )}
            </Strip>
          ))}
        </div>
        <div class="ms-actions">
          <button type="button" disabled={!canLayer(setup, index)} onClick={() => {
            const id = newId();
            change((s) => (canLayer(s, index) ? changeSection(s, section.id, (now) => (now.touch ? addLevel(now, id) : { ...now, layers: [...now.layers, { ...newLayer(), id }] })) : s));
            setAt({ section: section.id, layer: id });
            setSide(touch ? 'touch' : 'sounds');
          }}>{touch ? 'Add level' : 'Add layer'}</button>
          <button type="button" disabled={!canDivide(setup, index)} onClick={() => {
            change((s) => divide(s, index, byTouch ? touchSection() : undefined));
            setAt({ section: now().sections[index + 1]?.id ?? section.id, layer: '' });
            setSide('sounds');
          }}>Split here</button>
          <button type="button" class="danger" disabled={setup.sections.length < 2} onClick={() => { change((s) => removeSection(s, index)); setAt(null); }}>Remove section</button>
        </div>
        {children}
        <p class={warning ? 'hint' : 'hint plain'}>Up to {MAX_SOUNDS} sounds in all.{warning}</p>
      </div>

      <div class="ms-main">
        <SideTabs side={side} choose={setSide} touch={byTouch} />
        {side === 'touch' && touch ? (
          <div class={`tt s${index}`}>
            <TouchGraph setup={setup} index={index} names={names} chosen={level} session={app.rig.session}
              choose={(i) => setAt({ section: section.id, layer: section.layers[i].id })}
              move={(point, to) => { const at = now().sections[index]?.touch; if (at && movePoint(at, point, to).points[point] !== at.points[point]) setTouch((t) => movePoint(t, point, to)); }} />
            {touch.points.length === 0
              ? <p class="hint">{soundCount(setup) < MAX_SOUNDS ? 'One sound, however hard you play. Add a level to change it with your touch.' : 'All 6 sounds are in use. Remove one to add a level here.'}</p>
              : (
                <div class="minis">
                  {touch.points.map((point, i) => (
                    <Mini key={i} label={`${names[i + 1].replace('+ ', '')} from`} value={String(point)}
                      down={movePoint(touch, i, point - 1).points[i] < point ? () => setTouch((t) => movePoint(t, i, t.points[i] - 2)) : undefined}
                      up={movePoint(touch, i, point + 1).points[i] > point ? () => setTouch((t) => movePoint(t, i, t.points[i] + 2)) : undefined} />
                  ))}
                  <Mini label="Blend" value={touch.blend === 0 ? 'Off' : String(touch.blend)} {...step(touch.blend, 6, 0, MAX_BLEND, (blend) => setTouch((t) => ({ ...t, blend })))} />
                  <Mini label="Harder play" value={touch.add ? 'Adds' : 'Swaps'} {...step(Number(touch.add), 1, 0, 1, (add) => setTouch((t) => ({ ...t, add: add === 1 })))} />
                </div>
              )}
          </div>
        ) : side === 'sounds'
          ? <SoundPicker key={layer.id} app={app} selected={{ sound: layer.sound }} builtIn={false} pick={(choice) => { if ('sound' in choice) setLayer(withSound(layer, choice.sound)); }} />
          : (
            <>
              <div class="tone-settings paged" ref={ref}>
                <section aria-label={soundName(layer.sound)}>
                  <h2>{soundName(layer.sound)}</h2>
                  <div class="minis">
                    <Mini label="Transpose" value={signed(layer.transpose)} {...step(layer.transpose, 1, -11, 11, (transpose) => setLayer({ transpose }))} />
                    {touch ? octave(layer) : bright(layer)}
                    {send('reverb', 'Reverb')}
                    {send('chorus', 'Chorus')}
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
