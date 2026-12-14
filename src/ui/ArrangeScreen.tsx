import type { KeysApp } from '../app';
import { FAMILIES, FAMILY_NAMES, familyOf } from '../presets/family';
import { useChanges } from './hooks';
import { OrderList } from './OrderList';

export function ArrangeScreen({ app: { library } }: { app: KeysApp }) {
  useChanges(library.onChange);
  return (
    <main>
      <h1>Change the order</h1>
      {library.presets.length === 0 && <p>No presets yet.</p>}
      {FAMILIES.map((family) => {
        const items = library.presets.filter((p) => familyOf(p) === family);
        return items.length > 0 && (
          <section key={family} aria-label={FAMILY_NAMES[family]}>
            <h2>{FAMILY_NAMES[family]}</h2>
            <OrderList items={items} move={(id, to) => library.movePreset(id, to)} />
          </section>
        );
      })}
    </main>
  );
}
