import type { ComponentChildren } from 'preact';
import type { KeysApp } from '../app';
import { FAMILIES, FAMILY_NAMES, familyOf, type Family } from '../presets/family';
import type { StageEntry } from '../stage/stage';
import { UsbIcon } from './icons';
import { summarize } from './labels';
import { hiddenReady } from './link';

/** One preset. Lit only when the piano really has it. */
export function Pad({ entry, app, number, onPlay }: { entry: StageEntry; app: KeysApp; number?: number; onPlay?: () => void }) {
  const { stage } = app;
  const { preset } = entry;
  const chosen = stage.selected && (stage.isGuest ? stage.current?.id === preset.id : stage.entries[stage.index]?.id === entry.id);
  const status = chosen ? stage.soundStatus().kind : null;
  const light = status === 'applied' ? 'on' : chosen ? 'waiting' : 'off';
  const summary = summarize(preset);
  return (
    <button type="button" class={`pad f-${familyOf(preset)} c-${preset.color}`} data-light={light} aria-pressed={chosen}
      data-cable={preset.expanded !== null && !hiddenReady(app) ? 'missing' : undefined}
      ref={(el) => { if (el && chosen && !el.dataset.seen) { el.dataset.seen = '1'; el.scrollIntoView({ block: 'nearest' }); } }}
      onClick={() => {
        const index = stage.entries.findIndex((e) => e.id === entry.id);
        if (index >= 0) stage.goTo(index);
        else stage.playFavorite(preset.id);
        onPlay?.();
      }}>
      <strong>{number !== undefined && `${number}. `}{preset.name || 'Untitled'}</strong>
      {summary !== preset.name && <small>{summary}</small>}
      {preset.expanded && <UsbIcon />}
    </button>
  );
}

/**
 * All presets: Piano and Organ side by side, like the panel of a stage keyboard.
 * A setlist: its songs in order.
 */
export function Pads({ app, add, onPlay }: { app: KeysApp; onPlay?: () => void; add?: (family: Family) => ComponentChildren }) {
  const { stage } = app;
  const { entries } = stage;
  if (stage.position.setlistId !== null && app.library.findSetlist(stage.position.setlistId)) {
    return (
      <div class="pads">
        {entries.map((entry, i) => <Pad key={entry.id} entry={entry} app={app} number={i + 1} onPlay={onPlay} />)}
      </div>
    );
  }
  return (
    <div class="families">
      {FAMILIES.map((family) => {
        const own = entries.filter((e) => familyOf(e.preset) === family);
        if (own.length === 0 && (family === 'other' || !add)) return null;
        return (
          <section key={family} class={`family f-${family}`} aria-label={FAMILY_NAMES[family]}>
            <h2>{FAMILY_NAMES[family]}</h2>
            <div class="pads">
              {own.map((entry) => <Pad key={entry.id} entry={entry} app={app} onPlay={onPlay} />)}
              {add?.(family)}
            </div>
          </section>
        );
      })}
    </div>
  );
}
