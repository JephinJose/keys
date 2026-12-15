import { familyOfSound } from '../presets/family';
import { createOrgan } from '../presets/expanded';
import { usePager } from './Paged';
import type { ComponentChildren } from 'preact';
import { useEffect, useState } from 'preact/hooks';
import type { KeysApp } from '../app';
import { layerFor, toHidden, twinOf } from '../presets/convert';
import { MODE, newId, isRelevant, isValid, type Preset, type PresetField, type PresetValues } from '../presets/preset';
import { paramDef, type NumberParam } from '../protocol/params';
import { toneName, type Tone } from '../protocol/tones';
import type { Save } from './Editor';
import { UsbIcon } from './icons';
import { KeyboardStrip } from './KeyboardStrip';
import { DEFAULT_SPLIT, FIELD_NAMES, formatValue } from './labels';
import { LayoutPicker, type Layout } from './LayoutPicker';
import { hiddenReady } from '../link';
import { IdeasSheet, type Direction } from './PlayControls';
import { pianoIdeas } from '../presets/convert';
import type { SoundChoice } from './SoundList';
import { SoundPicker } from './SoundPicker';
import { SideTabs, Strip, type Side } from './ToneParts';

const LEAVE = 'Leave as is';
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

function NumberSelect({ field, value, change }: { field: NumberField; value: number | undefined; change: Change }) {
  const { min, max } = paramDef(field) as NumberParam;
  return (
    <select id={field} value={value === undefined ? '' : String(value)} onChange={(e) => {
      const v = e.currentTarget.value;
      change({ [field]: v === '' ? undefined : Number(v) });
    }}>
      <option value="">{LEAVE}</option>
      {Array.from({ length: max - min + 1 }, (_, i) => min + i).map((n) => (
        <option value={String(n)} key={n}>{formatValue(field, n)}</option>
      ))}
    </select>
  );
}

function NumberInput({ field, value, change }: { field: NumberField; value: number | undefined; change: Change }) {
  const { min, max, scale } = paramDef(field) as NumberParam;
  const [text, setText] = useState(value === undefined ? '' : String(value));
  // Follow outside changes such as a new capture, but not our own half-typed text.
  useEffect(() => {
    setText((t) => ((t === '' ? undefined : Number(t)) === value ? t : value === undefined ? '' : String(value)));
  }, [value]);
  const parse = (t: string): number => Math.round(Number(t.replace(',', '.')) * scale) / scale;
  const bad = text !== '' && !isValid(field, parse(text));
  return (
    <>
      <input id={field} type="text" inputMode="decimal" placeholder={LEAVE} value={text} aria-invalid={bad}
        onInput={(e) => {
          const t = e.currentTarget.value.trim();
          setText(t);
          if (t === '') change({ [field]: undefined }, true);
          else if (isValid(field, parse(t))) change({ [field]: parse(t) }, true);
        }} />
      {bad && <small class="bad">Use {min} to {max}. Still saved as {value === undefined ? LEAVE.toLowerCase() : value}.</small>}
    </>
  );
}

/** The last one is what matters least. */
const MORE: NumberField[] = ['masterTuning', 'metronomeTempo', 'metronomeBeat', 'keyTouch'];

/** A preset made of the FP-30's own sounds and settings. */
export function PanelEditor({ app, preset, change, save, live, head, sound: shared, foot, fresh = false }: {
  app: KeysApp;
  fresh?: boolean;
  preset: Preset;
  change: Change;
  save: Save;
  live: boolean;
  /** Above the keyboard, below it, and below the settings. */
  head: ComponentChildren;
  sound: ComponentChildren;
  foot: ComponentChildren;
}) {
  const { values } = preset;
  const [target, setTarget] = useState<ToneField>('tone');
  const [side, setSide] = useState<Side>(fresh ? 'sounds' : 'settings');
  const mode = values.keyboardMode;
  const usb = hiddenReady(app);
  const choose = (layout: Layout) => {
    if (layout === 'split2') {
      setTarget('tone');
      setSide('sounds');
      // Only the app can do this one, so the sounds become hidden ones.
      const setup = toHidden({ ...values, keyboardMode: MODE.split });
      return save({ expanded: { ...setup, right: [...setup.right, layerFor(twinOf(values.dualTone2 ?? STRINGS))] } });
    }
    // The main sound comes up on the right, ready to change.
    setTarget('tone');
    setSide('sounds');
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


  const steppers = (...fields: NumberField[]) =>
    fields.filter((f) => isRelevant(f, mode)).map((f) => <Stepper key={f} field={f} value={values[f]} change={change} />);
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
        <SoundPicker app={app} selected={values[aim] ? { tone: values[aim]! } : null} live={live} pick={(choice) => pick(aim, choice)}
          leave={aim === 'tone' ? undefined : () => change({ [aim]: undefined })} />
      ) : (
      <div class="editor-main paged" ref={ref}>{pager}
      {shared}
      {mode === MODE.split && <section aria-label="Split">{steppers('splitPoint')}</section>}
      {mode === MODE.twin && <p class="hint">Both halves of the keyboard play the same notes, for two players.</p>}
      <section aria-label="Settings">
        {isRelevant('brilliance', mode) && <Stepper field="brilliance" value={values.brilliance} change={change} beyond={beyond} />}
        {steppers('ambience')}
      </section>

      <details class="more">
        <summary>More settings</summary>
        {MORE.map((field) => {
          const Control = ['masterVolume', 'masterTuning', 'metronomeTempo'].includes(field) ? NumberInput : NumberSelect;
          return (
            <div class="field" key={field}>
              <label for={field}>{FIELD_NAMES[field]}</label>
              <div><Control field={field} value={values[field]} change={change} /></div>
            </div>
          );
        })}
        <label class="check">
          <input type="checkbox" checked={mode === MODE.twin} onChange={(e) => change({ keyboardMode: e.currentTarget.checked ? MODE.twin : MODE.single })} />
          Twin piano, for two players
        </label>
        {mode === MODE.twin && (
          <div class="field">
            <label for="twinMode">{FIELD_NAMES.twinMode}</label>
            <div><NumberSelect field="twinMode" value={values.twinMode} change={change} /></div>
          </div>
        )}
        {values.tone && (
          <div class="box">
            <p>Equalizer, effects, temperament, attack and release work on the hidden version of this sound.</p>
            <button type="button" class="plain" disabled={!usb} onClick={() => save({ expanded: toHidden(values) })}>
              Use the hidden version <UsbIcon />
            </button>
            {!usb && <p class="hint">Connect the piano with a USB cable first.</p>}
          </div>
        )}
      </details>
      {foot}
      </div>
      )}
      {ideas && <IdeasSheet app={app} preset={preset} direction={ideas} choose={save} close={() => setIdeas(null)} />}
    </>
  );
}
