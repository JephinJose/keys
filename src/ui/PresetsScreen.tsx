import { useEffect, useState } from 'preact/hooks';
import type { KeysApp } from '../app';
import { toneName } from '../protocol/tones';
import { FAMILIES, FAMILY_NAMES, familyOf } from '../presets/family';
import { BankNav, BankSlots } from './Banks';
import { useChanges, useJob } from './hooks';
import type { Notice } from './MainScreen';
import { NoticeBar } from './NoticeBar';
import { OrderList } from './OrderList';
import { Pads } from './Pads';

/** The presets bank by bank, as on Home: ‹ › turns the bank, Edit beside each preset. */
export function PresetsScreen({ app, edit, goNew, notice, setNotice }: {
  app: KeysApp;
  edit: (id: string, isNew?: boolean) => void;
  goNew: () => void;
  notice: Notice | null;
  setNotice: (notice: Notice | null) => void;
}) {
  const { library, stage } = app;
  const { recaller, session, player } = app.rig;
  useChanges(library.onChange, stage.onChange, session.onChange, recaller.onChange, player.onChange);
  const [ordering, setOrdering] = useState(false);
  const { busy, error, run } = useJob();
  const ready = session.snapshot.status === 'ready' && !player.playing;
  const bank = library.findSetlist(stage.position.setlistId);
  const first = library.setlists[0]?.id;
  useEffect(() => { if (!bank && first) stage.show(first); }, [bank, first, stage]);
  const entries = bank ? library.entries(bank) : [];
  return (
    <main class="presets">
      <div class="presets-top">
        <h1 class="sr-only">Presets</h1>
        {library.presets.length > 0 && <BankNav app={app} />}
        <span class="topbar-gap" />
        {(bank ? entries.length : library.presets.length) > 1 && (
          <button type="button" class="small" aria-label={ordering ? 'Done' : 'Change the order'} aria-pressed={ordering} onClick={() => setOrdering(!ordering)}>{ordering ? 'Done' : 'Order'}</button>
        )}
        <button type="button" class="small" disabled={!ready || busy} onClick={() => run(async () => {
          const values = await recaller.capture();
          if (!values) throw new Error('The piano did not answer. Nothing was saved. Try again.');
          edit(library.addUnique(values.tone ? toneName(values.tone) : 'From the piano', values).id, true);
        })}>From piano</button>
        <button type="button" class="small" aria-label="New preset" onClick={goNew}>New</button>
      </div>
      {error && <p role="alert">{error}</p>}
      <NoticeBar notice={notice} setNotice={setNotice} />
      {library.loaded && library.presets.length === 0 && <p>No presets yet. Tap New to make one.</p>}
      {bank ? (
        ordering
          ? <OrderList items={entries.map(({ item, preset }) => ({ id: item.id, name: preset.name || 'Untitled', color: preset.color }))}
              move={(id, to) => library.moveInSetlist(bank.id, id, to)} />
          : <BankSlots app={app} bank={bank} edit={(id) => edit(id)} />
      ) : ordering
        ? FAMILIES.map((family) => {
          const items = library.presets.filter((p) => familyOf(p) === family);
          return items.length > 0 && (
            <section key={family} class={`family f-${family}`} aria-label={FAMILY_NAMES[family]}>
              <h2>{FAMILY_NAMES[family]}</h2>
              <OrderList items={items.map((p) => ({ id: p.id, name: p.name || 'Untitled', color: p.color }))} move={(id, to) => library.movePreset(id, to)} />
            </section>
          );
        })
        : library.presets.length > 0 && <Pads app={app} edit={(id) => edit(id)} />}
    </main>
  );
}
