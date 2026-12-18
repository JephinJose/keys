import { useEffect, useState } from 'preact/hooks';
import type { KeysApp } from '../app';
import { toneName } from '../protocol/tones';
import { BankNav, BankSlots } from './Banks';
import { PresetsSync } from './CloudPresets';
import { useChanges, useJob } from './hooks';
import type { Notice } from './MainScreen';
import { NoticeBar } from './NoticeBar';
import { OrderList } from './OrderList';
import { starters } from './NewPreset';

/** The presets bank by bank, as on Home: ‹ › turns the bank, Edit beside each preset. */
export function PresetsScreen({ app, edit, notice, setNotice }: {
  app: KeysApp;
  edit: (id: string, isNew?: boolean) => void;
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
  const create = (bankId: string, from: 'scratch' | 'piano') => run(async () => {
    const values = from === 'piano' ? await recaller.capture() : starters[0].values;
    if (!values) throw new Error('The piano did not answer. Nothing was saved. Try again.');
    const name = from === 'piano' ? (values.tone ? toneName(values.tone) : 'From the piano') : starters[0].name;
    const made = library.addToBank(name, values, null, bankId);
    if (!made) throw new Error('Every bank is full.');
    edit(made.id, true);
  });
  return (
    <main class="presets">
      <div class="presets-top">
        <h1 class="sr-only">Presets</h1>
        <BankNav app={app} />
        {bank && entries.length > 1 && (
          <button type="button" class="small" aria-label={ordering ? 'Done' : 'Change the order'} aria-pressed={ordering} onClick={() => setOrdering(!ordering)}>{ordering ? 'Done' : 'Order'}</button>
        )}
        <PresetsSync app={app} />
      </div>
      {error && <p role="alert">{error}</p>}
      <NoticeBar notice={notice} setNotice={setNotice} />
      {library.loaded && library.setlists.length === 0 && <p class="hint">Tap ＋ to make a bank, then ＋ in it to add presets.</p>}
      {bank && (ordering
        ? <OrderList items={entries.map(({ item, preset }) => ({ id: item.id, name: preset.name || 'Untitled', color: preset.color }))}
            move={(id, to) => library.moveInSetlist(bank.id, id, to)} />
        : <BankSlots app={app} bank={bank} edit={(id) => edit(id)} setNotice={setNotice}
            adding={{ create, canCapture: ready && !busy }} />)}
    </main>
  );
}
