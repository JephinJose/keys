import { familyOfSound } from '../presets/family';
import { createOrgan } from '../presets/expanded';
import { usePager } from './Paged';
import type { ComponentChildren } from 'preact';
import { useState } from 'preact/hooks';
import type { KeysApp } from '../app';
import { layerFor, toHidden, twinOf } from '../presets/convert';
import { MODE, newId, isRelevant, type Preset, type PresetField, type PresetValues } from '../presets/preset';
import { paramDef, type NumberParam } from '../protocol/params';
import { toneName, type Tone } from '../protocol/tones';
import type { Save } from './Editor';
import { KeyboardStrip } from './KeyboardStrip';
import { DEFAULT_SPLIT, FIELD_NAMES, formatValue } from './labels';
import { LayoutPicker, type Layout, type SwitchLayout } from './LayoutPicker';
import { hiddenReady } from '../link';
import { IdeasSheet, type Direction } from './PlayControls';
import { pianoIdeas } from '../presets/convert';
import type { SoundChoice } from './SoundList';
import { SoundPicker } from './SoundPicker';
import { Mini, SideTabs, Strip, type Side } from './ToneParts';

type Patch = { [N in PresetField]?: PresetValues[N] | undefined };
/** `soon`: half-typed numbers should not reach the piano. */
export type Change = (patch: Patch, soon?: boolean) => void;

type ToneField = 'tone' | 'splitLeftTone' | 'dualTone2';
type NumberField = Exclude<PresetField, ToneField>;

const BASS: Tone = { category: 2, index: 18 };
const STRINGS: Tone = { category: 2, index: 0 };
/** Where a setting starts when it was left as is. */
const START: Partial<Record<NumberField, number>> = { ambience: 2, splitPoint: DEFAULT_SPLIT };

/** Minus, the value, plus. Quick to hit without looking closely. */
function Stepper({ field, value, change, label, beyond }: {
  field: NumberField; value: number | undefined; change: Change; label?: string;
  /** Pressed once more at an end: −1 or +1. */
  beyond?: (by: number) => void;
}) {
  const { min, max } = paramDef(field) as NumberParam;
  const name = label ?? FIELD_NAMES[field];
  const step = (by: number) => {
    const from = value ?? START[field] ?? Math.max(min, 0);
    change({ [field]: value === undefined ? from : Math.max(min, Math.min(max, from + by)) });
  };
  return (
    <div class="stepper" role="group" aria-label={name}>
      <span class="stepper-name">{name}</span>
      <button type="button" aria-label={`${name} down`} disabled={value === min && !beyond} onClick={() => (value === min ? beyond!(-1) : step(-1))}>−</button>
      <output>{value === undefined ? 'As is' : formatValue(field, value)}</output>
      <button type="button" aria-label={`${name} up`} disabled={value === max && !beyond} onClick={() => (value === max ? beyond!(1) : step(1))}>＋</button>
      <button type="button" class="clear" aria-label={`Leave ${name.toLowerCase()} as is`} disabled={value === undefined}
        onClick={() => change({ [field]: undefined })}>✕</button>
    </div>
  );
}

/** A preset made of the FP-30's own sounds and settings. */
export function PanelEditor({ app, preset, change, save, live, head, foot, fresh = false, switchLayout }: {
  switchLayout: SwitchLayout;
  app: KeysApp;
  fresh?: boolean;
  preset: Preset;
  change: Change;
  save: Save;
  live: boolean;
  /** Above the keyboard, and below the settings. */
  head: ComponentChildren;
  foot: ComponentChildren;
}) {
  const { values } = preset;
  const [target, setTarget] = useState<ToneField>('tone');
  const [side, setSide] = useState<Side>(fresh ? 'sounds' : 'settings');
  const mode = values.keyboardMode;
  const usb = hiddenReady(app);
  const choose = (layout: Layout) => {
    setTarget('tone');
    setSide('sounds');
    switchLayout(layout, () => make(layout));
  };
  const make = (layout: Layout) => {
    if (layout === 'split2') {
      // Only the app can do this one, so the sounds become hidden ones.
      const setup = toHidden({ ...values, keyboardMode: MODE.split });
      return save({ expanded: { ...setup, right: [...setup.right, layerFor(twinOf(values.dualTone2 ?? STRINGS))] } });
    }
    change({
      keyboardMode: { one: MODE.single, two: MODE.dual, split: MODE.split }[layout],
      // A new split or pair should sound like one straight away.
      ...(layout === 'split' && !values.splitLeftTone && { splitLeftTone: BASS }),
      ...(layout === 'split' && values.splitPoint === undefined && { splitPoint: DEFAULT_SPLIT }),
      ...(layout === 'two' && !values.dualTone2 && { dualTone2: STRINGS }),
    });
  };
  const layout: Layout | undefined = mode === MODE.split ? 'split' : mode === MODE.dual ? 'two' : mode === MODE.single ? 'one' : undefined;
  const pick = (field: ToneField, choice: SoundChoice) => {
    if ('tone' in choice) return change({ [field]: choice.tone });
    // A hidden organ on its own comes with its rotary speaker, ready to play.
    if (field === 'tone' && mode !== MODE.split && mode !== MODE.dual && familyOfSound(choice.sound) === 'organ') {
      return save({ expanded: createOrgan(newId(), choice.sound) });
    }
    // One hidden sound takes the others along: the piano plays either its own sounds or hidden ones.
    const setup = toHidden(values, field === 'tone' ? choice.sound : undefined);
    const second = layerFor(choice.sound);
    save({
      expanded: field === 'splitLeftTone' ? { ...setup, left: [second] }
        : field === 'dualTone2' ? { ...setup, right: [setup.right[0], second] } : setup,
    });
  };


  const [ideas, setIdeas] = useState<Direction | null>(null);
  const beyond = (by: number) => {
    const direction = by > 0 ? 'brighter' : 'mellower';
    if (pianoIdeas(preset, direction).length) setIdeas(direction);
  };

  const [ref, pager] = usePager<HTMLDivElement>();
  const strip = (field: ToneField, label: string, where: '' | 'left' | 'right', ...fields: NumberField[]) => (
    <Strip side={where} label={label} name={values[field] ? toneName(values[field]) : 'As is'} on={side === 'sounds' && target === field}
      choose={() => { setTarget(field); setSide('sounds'); }}>
      {fields.filter((f) => isRelevant(f, mode)).map((f) => (
        <Stepper key={f} field={f} value={values[f]} change={change} label={f.endsWith('Shift') ? 'Octave' : 'Balance'} />
      ))}
    </Strip>
  );
  // A slot that is gone, after the layout changed, gives the list back to the main sound.
  const slots: ToneField[] = mode === MODE.split ? ['splitLeftTone', 'tone'] : mode === MODE.dual ? ['tone', 'dualTone2'] : ['tone'];
  const aim = slots.includes(target) ? target : 'tone';
  return (
    <>
      <div class="editor-side">
        {head}
        <LayoutPicker value={layout} usb={usb} choose={choose} />
        <KeyboardStrip split={mode === MODE.split ? values.splitPoint ?? DEFAULT_SPLIT : null} keys={app.rig.keys} min={35} max={95}
          onSplit={mode === MODE.split ? (note) => change({ splitPoint: note }) : undefined} />
        <div class="strips">
          {mode === MODE.split ? (
            <>
              {strip('splitLeftTone', 'Left hand', 'left', 'splitLeftShift', 'splitBalance')}
              {strip('tone', 'Right hand', 'right')}
            </>
          ) : mode === MODE.dual ? (
            <>
              {strip('tone', 'Main sound', '')}
              {strip('dualTone2', 'Second sound', '', 'dualTone2Shift', 'dualBalance')}
            </>
          ) : strip('tone', 'Sound', '')}
        </div>
      </div>
      <SideTabs side={side} choose={setSide} />
      {side === 'sounds' ? (
        <SoundPicker key={`${layout}-${aim}`} app={app} selected={values[aim] ? { tone: values[aim]! } : null} live={live} pick={(choice) => pick(aim, choice)}
          leave={aim === 'tone' ? undefined : () => change({ [aim]: undefined })} />
      ) : (
      <div class="editor-main paged tone-settings" ref={ref}>
      <section aria-label="Tone">
        <h2>Tone</h2>
        <div class="minis">
          {(['brilliance', 'ambience'] as const).filter((f) => isRelevant(f, mode)).map((field) => {
            const { min, max } = paramDef(field) as NumberParam;
            const value = values[field];
            const from = value ?? START[field] ?? 0;
            const set = (by: number) => () => {
              if (value !== undefined && from + by > max) return field === 'brilliance' ? beyond(1) : undefined;
              if (value !== undefined && from + by < min) return field === 'brilliance' ? beyond(-1) : undefined;
              change({ [field]: value === undefined ? from : from + by });
            };
            const more = field === 'brilliance';
            return (
              <Mini key={field} label={FIELD_NAMES[field]} value={value === undefined ? 'As is' : formatValue(field, value)}
                down={value !== min || more ? set(-1) : undefined} up={value !== max || more ? set(1) : undefined} />
            );
          })}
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
