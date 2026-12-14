import { useEffect, useState } from 'preact/hooks';
import { MODE, isRelevant, isValid, type PresetField, type PresetValues } from '../presets/preset';
import { paramDef, type NumberParam } from '../protocol/params';
import { toneName, type Tone } from '../protocol/tones';
import { KeyboardStrip } from './KeyboardStrip';
import { DEFAULT_SPLIT, FIELD_NAMES, formatValue } from './labels';
import { TonePicker } from './TonePicker';

const LEAVE = 'Leave as is';
type Patch = { [N in PresetField]?: PresetValues[N] | undefined };
/** `soon`: half-typed numbers should not reach the piano. */
export type Change = (patch: Patch, soon?: boolean) => void;

type ToneField = 'tone' | 'splitLeftTone' | 'dualTone2';
type NumberField = Exclude<PresetField, ToneField>;

const MODES = [['One sound', MODE.single], ['Split', MODE.split], ['Two together', MODE.dual], ['Twin', MODE.twin]] as const;
const BASS: Tone = { category: 2, index: 18 };
const STRINGS: Tone = { category: 2, index: 0 };
/** Where a setting starts when it was left as is. */
const START: Partial<Record<NumberField, number>> = { ambience: 2, splitPoint: DEFAULT_SPLIT };

/** Minus, the value, plus. Quick to hit without looking closely. */
function Stepper({ field, value, change }: { field: NumberField; value: number | undefined; change: Change }) {
  const { min, max } = paramDef(field) as NumberParam;
  const name = FIELD_NAMES[field];
  const step = (by: number) => {
    const from = value ?? START[field] ?? Math.max(min, 0);
    change({ [field]: value === undefined ? from : Math.max(min, Math.min(max, from + by)) });
  };
  return (
    <div class="stepper" role="group" aria-label={name}>
      <span class="stepper-name">{name}</span>
      <button type="button" aria-label={`${name} down`} disabled={value === min} onClick={() => step(-1)}>−</button>
      <output>{value === undefined ? 'As is' : formatValue(field, value)}</output>
      <button type="button" aria-label={`${name} up`} disabled={value === max} onClick={() => step(1)}>＋</button>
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

/** A preset made of the FP-30's own sounds and settings. */
export function PanelEditor({ values, change, live }: { values: PresetValues; change: Change; live: boolean }) {
  const [picking, setPicking] = useState<ToneField | null>(null);
  const mode = values.keyboardMode;
  const choose = (next: number) => change({
    keyboardMode: next,
    // A new split or pair should sound like one straight away.
    ...(next === MODE.split && !values.splitLeftTone && { splitLeftTone: BASS }),
    ...(next === MODE.split && values.splitPoint === undefined && { splitPoint: DEFAULT_SPLIT }),
    ...(next === MODE.dual && !values.dualTone2 && { dualTone2: STRINGS }),
  });

  const sound = (field: ToneField, label: string, side = '') => (
    <button type="button" class={`sound-button ${side}`} onClick={() => setPicking(field)}>
      <small>{label}</small>{values[field] ? toneName(values[field]) : 'As is'}
    </button>
  );
  const steppers = (...fields: NumberField[]) =>
    fields.filter((f) => isRelevant(f, mode)).map((f) => <Stepper key={f} field={f} value={values[f]} change={change} />);

  return (
    <>
      <section aria-label="Sound">
        <div class="segments" role="group" aria-label="Keyboard">
          {(mode === undefined || !values.tone) && (
            <button type="button" aria-pressed={mode === undefined} onClick={() => change({ keyboardMode: undefined })}>As is</button>
          )}
          {MODES.map(([label, m]) => (
            <button type="button" key={m} aria-pressed={mode === m} onClick={() => choose(m)}>{label}</button>
          ))}
        </div>
        {mode === MODE.split ? (
          <>
            <KeyboardStrip split={values.splitPoint ?? DEFAULT_SPLIT} min={35} max={95} onSplit={(note) => change({ splitPoint: note })} />
            <div class="sides">
              {sound('splitLeftTone', 'Left hand', 'left')}
              {sound('tone', 'Right hand', 'right')}
            </div>
            <p class="hint">Touch the keyboard to move the split.</p>
            {steppers('splitPoint', 'splitLeftShift', 'splitBalance')}
          </>
        ) : mode === MODE.dual ? (
          <>
            <div class="sides">
              {sound('tone', 'Main sound')}
              {sound('dualTone2', 'Second sound')}
            </div>
            {steppers('dualTone2Shift', 'dualBalance')}
          </>
        ) : sound('tone', 'Sound')}
        {mode === MODE.twin && <p class="hint">Both halves of the keyboard play the same notes, for two players.</p>}
      </section>

      <section aria-label="Settings">
        {steppers('transpose', 'ambience', 'brilliance')}
      </section>

      <details class="more">
        <summary>More settings</summary>
        {(['keyTouch', 'twinMode', 'masterVolume', 'masterTuning', 'metronomeTempo', 'metronomeBeat'] as NumberField[])
          .filter((f) => isRelevant(f, mode) && (f !== 'twinMode' || mode === MODE.twin)).map((field) => {
            const Control = ['masterVolume', 'masterTuning', 'metronomeTempo'].includes(field) ? NumberInput : NumberSelect;
            return (
              <div class="field" key={field}>
                <label for={field}>{FIELD_NAMES[field]}</label>
                <div><Control field={field} value={values[field]} change={change} /></div>
              </div>
            );
          })}
      </details>
      {picking && (
        <TonePicker selected={values[picking]} live={live} pick={(tone) => change({ [picking]: tone })} close={() => setPicking(null)} />
      )}
    </>
  );
}
