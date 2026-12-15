import { useState } from 'preact/hooks';
import type { KeysApp } from '../app';
import { familyOf } from '../presets/family';
import { BANK_SIZE, MAX_BANKS, type Setlist } from '../store/library';
import { useHold } from './hooks';
import { Pad, useFit } from './Pads';
import { HoldButton } from './stage/HoldButton';

/** All, then up to six banks. Tap to switch, hold to rename or delete. */
export function BankBar({ app }: { app: KeysApp }) {
  const { stage, library } = app;
  const [editing, setEditing] = useState<string | null>(null);
  const banks = library.setlists.slice(0, MAX_BANKS);
  const current = library.findSetlist(stage.position.setlistId)?.id ?? null;
  const add = () => {
    const bank = library.addSetlist(`Bank ${banks.length + 1}`);
    stage.show(bank.id);
    setEditing(bank.id);
  };
  const bank = editing ? library.findSetlist(editing) : undefined;
  return (
    <div class="bankbar" role="group" aria-label="Banks">
      <button type="button" aria-pressed={current === null} onClick={() => stage.show(null)}>All</button>
      {banks.map((b) => <BankTab key={b.id} app={app} bank={b} on={b.id === current} edit={() => setEditing(b.id)} />)}
      {banks.length < MAX_BANKS && <button type="button" class="add" aria-label="New bank" onClick={add}>＋</button>}
      {bank && <BankSheet app={app} bank={bank} close={() => setEditing(null)} />}
    </div>
  );
}

function BankTab({ app, bank, on, edit }: { app: KeysApp; bank: Setlist; on: boolean; edit: () => void }) {
  const hold = useHold(600, edit);
  return (
    <button type="button" {...hold} class="hold" aria-pressed={on} onClick={() => app.stage.show(bank.id)}>
      <span>{bank.name || 'Untitled'}</span>
    </button>
  );
}

function BankSheet({ app, bank, close }: { app: KeysApp; bank: Setlist; close: () => void }) {
  const { library, stage } = app;
  return (
    <div class="overlay" role="dialog" aria-label="Bank">
      <div class="overlay-head">
        <input class="name" aria-label="Bank name" value={bank.name} maxLength={24} ref={(el) => { if (el && !el.dataset.seen) { el.dataset.seen = '1'; el.focus(); } }}
          onFocus={(e) => e.currentTarget.select()}
          onInput={(e) => library.updateSetlist(bank.id, { name: e.currentTarget.value })}
          onKeyDown={(e) => e.key === 'Enter' && close()} />
        <button type="button" class="done" onClick={close}>Done</button>
      </div>
      <p class="hint">A bank holds up to {BANK_SIZE} presets. Tap an empty slot to fill it, hold a preset to take it out.</p>
      <HoldButton ms={800} class="panic" onHold={() => { library.removeSetlist(bank.id); stage.show(null); close(); }}>
        Hold: Delete bank
      </HoldButton>
    </div>
  );
}

/** The bank's six slots, always all on screen. */
export function BankSlots({ app, bank, onPlay }: { app: KeysApp; bank: Setlist; onPlay?: () => void }) {
  const { stage, library } = app;
  const [picking, setPicking] = useState(false);
  const entries = stage.entries.slice(0, BANK_SIZE);
  const empty = BANK_SIZE - entries.length;
  return (
    <div class="bank-slots" role="group" aria-label={bank.name}>
      {entries.map((entry) => (
        <Pad key={entry.id} entry={entry} app={app} onPlay={onPlay}
          onHold={() => library.updateSetlist(bank.id, { items: bank.items.filter((i) => i.id !== entry.id) })} />
      ))}
      {Array.from({ length: empty }, (_, i) => (
        <button key={`e${i}`} type="button" class="pad add" aria-label="Add a preset to this bank" onClick={() => setPicking(true)}>＋</button>
      ))}
      {picking && <PresetPicker app={app} bank={bank} close={() => setPicking(false)} />}
    </div>
  );
}

/** Every preset, a bank of pads at a time. Tap adds; it closes once the bank is full. */
function PresetPicker({ app, bank, close }: { app: KeysApp; bank: Setlist; close: () => void }) {
  const { library } = app;
  const [ref, fit] = useFit();
  const [page, setPage] = useState(0);
  const inBank = new Set(bank.items.map((i) => i.presetId));
  const presets = library.presets.filter((p) => !inBank.has(p.id));
  const size = fit || presets.length || 1;
  const pages = Math.max(1, Math.ceil(presets.length / size));
  const at = Math.min(page, pages - 1);
  return (
    <div class="overlay" role="dialog" aria-label={`Add to ${bank.name}`}>
      <div class="overlay-head">
        <h2>Add to {bank.name}</h2>
        {pages > 1 && (
          <div class="bank">
            <button type="button" aria-label="Previous page" disabled={at === 0} onClick={() => setPage(at - 1)}>‹</button>
            <span>{at + 1}/{pages}</span>
            <button type="button" aria-label="Next page" disabled={at === pages - 1} onClick={() => setPage(at + 1)}>›</button>
          </div>
        )}
        <button type="button" class="done" onClick={close}>Done</button>
      </div>
      <div class="pads" ref={ref}>
        {presets.length === 0 && <p class="hint">Every preset is in this bank already.</p>}
        {presets.slice(at * size, at * size + size).map((p) => (
          <button key={p.id} type="button" class={`pad f-${familyOf(p)} c-${p.color}`} onClick={() => {
            library.addToSetlist(bank.id, p.id);
            if (bank.items.length + 1 >= BANK_SIZE) close();
          }}><strong>{p.name || 'Untitled'}</strong></button>
        ))}
      </div>
    </div>
  );
}
