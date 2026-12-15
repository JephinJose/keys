import { useJob } from './hooks';
import { toneName } from '../protocol/tones';
import { usePager } from './Paged';
import { useState } from 'preact/hooks';
import type { KeysApp } from '../app';
import { FAMILIES, FAMILY_NAMES, familyOf } from '../presets/family';
import { MAX_FAVORITES } from '../store/library';
import { useChanges } from './hooks';
import type { Notice } from './MainScreen';
import { NoticeBar } from './NoticeBar';
import { OrderList } from './OrderList';
import { Pad } from './Pads';

/** Every preset in one place: play it, make it a favourite, change it, or put them in order. */
export function PresetsScreen({ app, edit, goNew, notice, setNotice }: {
  app: KeysApp;
  edit: (id: string, isNew?: boolean) => void;
  goNew: () => void;
  notice: Notice | null;
  setNotice: (notice: Notice | null) => void;
}) {
  const { library, stage, rig } = app;
  useChanges(library.onChange, stage.onChange, rig.session.onChange, rig.recaller.onChange, rig.player.onChange);
  const [ordering, setOrdering] = useState(false);
  const { presets } = library;
  const full = library.favorites.length >= MAX_FAVORITES;
  const [ref, pager] = usePager<HTMLDivElement>();
  const { busy, error, run } = useJob();
  const { recaller, session, player } = app.rig;
  const ready = session.snapshot.status === 'ready' && !player.playing;
  return (
    <main class="presets">
      <div class="presets-top">
        <h1>Presets</h1>
        {presets.length > 1 && (
          <button type="button" class="small" aria-pressed={ordering} onClick={() => setOrdering(!ordering)}>{ordering ? 'Done' : 'Change the order'}</button>
        )}
        <button type="button" class="small" disabled={!ready || busy} onClick={() => run(async () => {
          const values = await recaller.capture();
          if (!values) throw new Error('The piano did not answer. Nothing was saved. Try again.');
          edit(library.add(values.tone ? toneName(values.tone) : 'From the piano', values).id, true);
        })}>Save what's on the piano now</button>
        <button type="button" class="small" onClick={goNew}>New preset</button>
      </div>
      {error && <p role="alert">{error}</p>}
      <NoticeBar notice={notice} setNotice={setNotice} />
      {library.loaded && presets.length === 0 && <p>No presets yet. Tap New preset to make one.</p>}
      {!ordering && full && <p class="hint">All {MAX_FAVORITES} favourite places are taken. Tap a ★ to free one.</p>}
      <div class="preset-groups paged" ref={ref}>{pager}
        {FAMILIES.map((family) => {
          const items = presets.filter((p) => familyOf(p) === family);
          return items.length > 0 && (
            <section key={family} class={`family f-${family}`} aria-label={FAMILY_NAMES[family]}>
              <h2>{FAMILY_NAMES[family]}</h2>
              {ordering ? <OrderList items={items} move={(id, to) => library.movePreset(id, to)} /> : (
                <ul class="preset-rows">
                  {items.map((preset) => {
                    const favorite = library.isFavorite(preset.id);
                    const name = preset.name || 'Untitled';
                    return (
                      <li key={preset.id}>
                        <Pad entry={{ id: preset.id, preset }} app={app} />
                        <button type="button" class="star" aria-label={`Favourite ${name}`} aria-pressed={favorite} disabled={!favorite && full}
                          onClick={() => library.setFavorite(preset.id, !favorite)}>{favorite ? '★' : '☆'}</button>
                        <button type="button" class="edit" aria-label={`Edit ${name}`} onClick={() => edit(preset.id)}>Edit</button>
                      </li>
                    );
                  })}
                </ul>
              )}
            </section>
          );
        })}
      </div>
    </main>
  );
}
