import { useState } from 'preact/hooks';
import type { KeysApp } from '../app';
import { familyOf } from '../presets/family';
import { BANK_SIZE, MAX_BANKS, type Setlist } from '../store/library';
import { GRAND, GRAND_ID } from '../presets/preset';
import { useHold } from './hooks';
import { Pad } from './Pads';
import type { StageEntry } from '../stage/stage';
import type { Notice } from './MainScreen';
import { EditIcon } from './icons';
import { Confirm } from './Confirm';
import { HoldButton } from './stage/HoldButton';

/** Home: the bank that is up, and › to the next. Banks are made and changed on the Presets page. */
export function BankBar({ app }: { app: KeysApp }) {
  const { stage, library } = app;
  const banks = library.setlists.slice(0, MAX_BANKS);
  const at = banks.findIndex((b) => b.id === stage.position.setlistId);
  if (at < 0) return null;
  return (
    <div class="bankbar" role="group" aria-label="Banks">
      {banks.length > 1 && (
        <button type="button" class="next" aria-label="Previous bank" onClick={() => stage.show(banks[(at + banks.length - 1) % banks.length].id)}>‹</button>
      )}
      <span class="bank-now">{banks[at].name || 'Untitled'}</span>
      {banks.length > 1 && (
        <button type="button" class="next" aria-label="Next bank" onClick={() => stage.show(banks[(at + 1) % banks.length].id)}>›</button>
      )}
    </div>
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
      <p class="hint">A bank holds the Grand Piano and up to {BANK_SIZE - 1} presets of yours. Deleting it also deletes the presets that are in no other bank.</p>
      <HoldButton ms={800} class="panic" onHold={() => { library.removeSetlist(bank.id); stage.show(library.setlists[0]?.id ?? null); close(); }}>
        Hold: Delete bank
      </HoldButton>
    </div>
  );
}

/** One bank at a time: ‹ name ›, and ＋ for a new one. Hold the name to rename or delete it. */
export function BankNav({ app }: { app: KeysApp }) {
  const { stage, library } = app;
  const [editing, setEditing] = useState<string | null>(null);
  const banks = library.setlists.slice(0, MAX_BANKS);
  const at = banks.findIndex((b) => b.id === stage.position.setlistId);
  const hold = useHold(600, () => at >= 0 && setEditing(banks[at].id));
  const add = () => {
    const bank = library.addSetlist(`Bank ${banks.length + 1}`);
    stage.show(bank.id);
    setEditing(bank.id);
  };
  const bank = editing ? library.findSetlist(editing) : undefined;
  return (
    <div class="bank banknav" role="group" aria-label="Banks">
      <button type="button" aria-label="Previous bank" disabled={at <= 0} onClick={() => stage.show(banks[at - 1].id)}>‹</button>
      <button type="button" {...hold} class="hold bank-name" disabled={at < 0}>{at >= 0 ? banks[at].name || 'Untitled' : 'No banks'}</button>
      <button type="button" aria-label="Next bank" disabled={at < 0 || at === banks.length - 1} onClick={() => stage.show(banks[at + 1].id)}>›</button>
      {banks.length < MAX_BANKS && <button type="button" class="add" aria-label="New bank" onClick={add}>＋</button>}
      {bank && <BankSheet app={app} bank={bank} close={() => setEditing(null)} />}
    </div>
  );
}

export interface Adding {
  /** A new preset in this bank, from scratch or from what the piano has now. */
  create: (bankId: string, from: 'scratch' | 'piano') => void;
  /** Can the piano be asked now. */
  canCapture: boolean;
}

/**
 * The bank's six slots, always all on screen. Home: tap plays, hold edits.
 * With `adding` (the Presets page): an Edit key on each, hold takes a preset out, ＋ fills a slot.
 */
export function BankSlots({ app, bank, onPlay, edit, adding, setNotice }: {
  app: KeysApp;
  bank: Setlist;
  onPlay?: () => void;
  edit?: (id: string) => void;
  adding?: Adding;
  setNotice?: (notice: Notice) => void;
}) {
  const { stage, library } = app;
  const [picking, setPicking] = useState(false);
  const [asking, setAsking] = useState<StageEntry | null>(null);
  const entries = stage.entries.slice(0, BANK_SIZE - 1);
  const empty = BANK_SIZE - 1 - entries.length;
  /** Out of the bank. A preset in no other bank is deleted, with Undo. */
  const takeOut = (entry: StageEntry) => {
    const items = bank.items;
    library.updateSetlist(bank.id, { items: items.filter((i) => i.id !== entry.id) });
    const name = entry.preset.name || 'Untitled';
    if (library.banksOf(entry.preset.id).length > 0) {
      return setNotice?.({ text: `Took ${name} out of ${bank.name}.`, undo: () => library.updateSetlist(bank.id, { items }) });
    }
    const restore = library.remove(entry.preset.id);
    setNotice?.({ text: `Deleted ${name}: it was in no other bank.`, undo: () => { restore(); library.updateSetlist(bank.id, { items }); } });
  };
  return (
    <div class={`bank-slots${adding ? ' manage' : ''}`} role="group" aria-label={bank.name}>
      {/* Always first, and fixed: nothing to edit, move or take out. */}
      <Pad key="grand" entry={{ id: GRAND_ID, preset: GRAND }} app={app} onPlay={onPlay} />
      {entries.map((entry) => adding ? (
        <div key={entry.id} class="slot">
          {/* In no other bank, taking it out deletes it: that is asked first. */}
          <Pad entry={entry} app={app} onPlay={onPlay}
            onHold={() => (library.banksOf(entry.preset.id).length > 1 ? takeOut(entry) : setAsking(entry))} />
          {edit && (
            <button type="button" class="edit" aria-label={`Edit ${entry.preset.name || 'Untitled'}`} onClick={() => edit(entry.preset.id)}>
              <EditIcon /><span>Edit</span>
            </button>
          )}
        </div>
      ) : <Pad key={entry.id} entry={entry} app={app} onPlay={onPlay} onHold={edit && (() => edit(entry.preset.id))} />)}
      {Array.from({ length: empty }, (_, i) => adding
        ? <button key={`e${i}`} type="button" class="pad add" aria-label="Add a preset to this bank" onClick={() => setPicking(true)}>＋</button>
        : <div key={`e${i}`} class="pad empty" aria-hidden="true" />)}
      {asking && (
        <Confirm title={`Delete ${asking.preset.name || 'Untitled'}?`} text={`It is in no other bank, so taking it out of ${bank.name} deletes it.`}
          action="Delete" cancel={() => setAsking(null)} confirm={() => { takeOut(asking); setAsking(null); }} />
      )}
      {picking && adding && <AddSheet app={app} bank={bank} adding={adding} close={() => setPicking(false)} />}
    </div>
  );
}

/** ＋ in a bank: a new preset, or one from the other banks, bank by bank. Closes once the bank is full. */
function AddSheet({ app, bank, adding, close }: { app: KeysApp; bank: Setlist; adding: Adding; close: () => void }) {
  const { library } = app;
  const here = new Set(bank.items.map((i) => i.presetId));
  const others = library.setlists.filter((s) => s.id !== bank.id)
    .map((s) => ({ bank: s, presets: library.entries(s).map((e) => e.preset).filter((p) => !here.has(p.id)) }))
    .filter((g) => g.presets.length > 0);
  return (
    <div class="overlay add-sheet" role="dialog" aria-label={`Add to ${bank.name}`}>
      <div class="overlay-head">
        <h2>Add to {bank.name}</h2>
        <button type="button" class="done" onClick={close}>Done</button>
      </div>
      <div class="add-new">
        <button type="button" onClick={() => { close(); adding.create(bank.id, 'scratch'); }}>New preset</button>
        <button type="button" disabled={!adding.canCapture} onClick={() => { close(); adding.create(bank.id, 'piano'); }}>Save what the piano has now</button>
      </div>
      <div class="add-banks">
        {others.length === 0 && <p class="hint">The presets of other banks show up here.</p>}
        {others.map(({ bank: from, presets }) => (
          <section key={from.id} aria-label={from.name}>
            <h3>{from.name || 'Untitled'}</h3>
            <div class="pads">
              {presets.map((p) => (
                <button key={p.id} type="button" class={`pad f-${familyOf(p)} c-${p.color}`} onClick={() => {
                  library.addToSetlist(bank.id, p.id);
                  if (bank.items.length + 1 >= BANK_SIZE - 1) close();
                }}><strong>{p.name || 'Untitled'}</strong></button>
              ))}
            </div>
          </section>
        ))}
      </div>
    </div>
  );
}
