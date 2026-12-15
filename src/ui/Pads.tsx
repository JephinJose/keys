import { GRAND_ID } from '../presets/preset';
import type { ComponentChildren } from 'preact';
import { useEffect, useLayoutEffect, useRef, useState } from 'preact/hooks';
import type { KeysApp } from '../app';
import { FAMILIES, FAMILY_NAMES, familyOf, type Family } from '../presets/family';
import type { StageEntry } from '../stage/stage';
import { UsbIcon } from './icons';
import { otherSounds, summarize } from './labels';
import { hiddenReady } from '../link';
import { useHold } from './hooks';
import { BankBar, BankSlots } from './Banks';

/** One preset. Lit only when the piano really has it. */
export function Pad({ entry, app, onPlay, onHold }: { entry: StageEntry; app: KeysApp; onPlay?: () => void; onHold?: () => void }) {
  const hold = useHold(600, onHold);
  const { stage } = app;
  const { preset } = entry;
  // Lit only while it plays its own sounds: other ones set in Tone are not this preset.
  const chosen = stage.selected && (stage.isGuest ? stage.current?.id === preset.id : stage.entries[stage.index]?.id === entry.id)
    && !(stage.current && otherSounds(preset, stage.current));
  const status = chosen ? stage.soundStatus().kind : null;
  const light = status === 'applied' ? 'on' : chosen ? 'waiting' : 'off';
  const summary = summarize(preset);
  return (
    <button type="button" {...hold} class={`pad f-${familyOf(preset)} c-${preset.color}${onHold ? ' hold' : ''}${preset.id === GRAND_ID ? ' fixed' : ''}`} data-light={light} aria-pressed={chosen}
      data-cable={preset.expanded !== null && !hiddenReady(app) ? 'missing' : undefined}
      onClick={() => {
        const index = stage.entries.findIndex((e) => e.id === entry.id);
        if (index >= 0) stage.goTo(index);
        else stage.playFavorite(preset.id);
        onPlay?.();
      }}>
      <strong>{preset.name || 'Untitled'}</strong>
      {summary !== preset.name && preset.id !== GRAND_ID && <small>{summary}</small>}
      {preset.expanded && <UsbIcon />}
    </button>
  );
}

/**
 * All presets: Piano and Organ side by side, like the panel of a stage keyboard.
 */
export function Pads({ app, add, onPlay, edit }: { app: KeysApp; onPlay?: () => void; add?: (family: Family) => ComponentChildren; edit?: (id: string) => void }) {
  const { stage } = app;
  const { entries } = stage;
  const bank = app.library.findSetlist(stage.position.setlistId);
  // There is no "All": with banks, one of them is always up.
  const first = app.library.setlists[0]?.id;
  useEffect(() => { if (!bank && first) stage.show(first); }, [bank, first, stage]);
  return (
    <div class="bankview">
      <BankBar app={app} />
      {bank ? <BankSlots app={app} bank={bank} onPlay={onPlay} edit={edit} /> : (
    <div class="families">
      {FAMILIES.map((family) => {
        const own = entries.filter((e) => familyOf(e.preset) === family);
        if (own.length === 0 && (family === 'other' || !add)) return null;
        return <Family key={family} app={app} family={family} entries={own} onPlay={onPlay} extra={add?.(family)} edit={edit} />;
      })}
    </div>
      )}
    </div>
  );
}

/** How many pads fit in the box, from the grid's own columns and row height. Nothing scrolls. */
export function useFit() {
  const ref = useRef<HTMLDivElement>(null);
  const [fit, setFit] = useState(0);
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const measure = () => {
      const css = getComputedStyle(el);
      const cols = css.gridTemplateColumns.split(' ').length;
      const row = parseFloat(css.gridAutoRows) || 64;
      const gap = parseFloat(css.rowGap) || 0;
      setFit(Math.max(1, cols * Math.max(1, Math.floor((el.clientHeight + gap) / (row + gap)))));
    };
    measure();
    const watch = new ResizeObserver(measure);
    watch.observe(el);
    return () => watch.disconnect();
  }, []);
  return [ref, fit] as const;
}

/** One section of the panel, in banks that fit: ‹ › turns the bank, like a stage keyboard. */
function Family({ app, family, entries, onPlay, extra, edit }: { app: KeysApp; family: Family; entries: StageEntry[]; onPlay?: () => void; extra?: ComponentChildren; edit?: (id: string) => void }) {
  const [ref, fit] = useFit();
  const [page, setPage] = useState(0);
  const { stage } = app;
  const total = entries.length + (extra ? 1 : 0);
  const size = fit || total || 1;
  const pages = Math.max(1, Math.ceil(total / size));
  // The bank with the chosen preset comes up by itself.
  const chosen = stage.selected ? entries.findIndex((e) => stage.isGuest ? stage.current?.id === e.preset.id : stage.entries[stage.index]?.id === e.id) : -1;
  const [followed, setFollowed] = useState(-1);
  if (chosen >= 0 && chosen !== followed) { setFollowed(chosen); setPage(Math.floor(chosen / size)); }
  const at = Math.min(page, pages - 1);
  const items = [...entries.map((entry) => <Pad key={entry.id} entry={entry} app={app} onPlay={onPlay} onHold={edit && (() => edit(entry.preset.id))} />), extra].slice(at * size, at * size + size);
  return (
    <section class={`family f-${family}`} aria-label={FAMILY_NAMES[family]}>
      <div class="family-head">
        <h2>{FAMILY_NAMES[family]}</h2>
        {pages > 1 && (
          <div class="bank">
            <button type="button" aria-label="Previous bank" disabled={at === 0} onClick={() => setPage(at - 1)}>‹</button>
            <span>{at + 1}/{pages}</span>
            <button type="button" aria-label="Next bank" disabled={at === pages - 1} onClick={() => setPage(at + 1)}>›</button>
          </div>
        )}
      </div>
      <div class="pads" ref={ref}>{items}</div>
    </section>
  );
}
