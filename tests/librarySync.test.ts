import { expect, it } from 'vitest';
import { createPreset } from '../src/presets/preset';
import { emptyLibrary } from '../src/store/library';
import { merge3, syncable } from '../src/store/librarySync';

const lib = (...presets: ReturnType<typeof createPreset>[]) => syncable({ ...emptyLibrary(), presets });
const p = (id: string, name: string, updatedAt = 1) => ({ ...createPreset(name, {}, updatedAt), id, updatedAt });
const names = (s: ReturnType<typeof syncable>) => s.presets.map((x) => x.name);

it('takes each side\'s own changes, deletions included', () => {
  const base = lib(p('a', 'A'), p('b', 'B'), p('c', 'C'));
  const local = lib(p('a', 'A here', 2), p('b', 'B'), p('c', 'C'), p('d', 'D new here'));
  const cloud = lib(p('a', 'A'), p('c', 'C cloud', 2));
  expect(names(merge3(base, local, cloud))).toEqual(['A here', 'C cloud', 'D new here']);
});

it('a preset changed on both sides keeps the newer edit; an edit beats a delete', () => {
  const base = lib(p('a', 'A'), p('b', 'B'));
  const local = lib(p('a', 'A here', 5), p('b', 'B edited', 3));
  const cloud = lib(p('a', 'A cloud', 9));
  expect(names(merge3(base, local, cloud))).toEqual(['A cloud', 'B edited']);
});

it('a new device with no sync yet adds its presets to the cloud\'s', () => {
  const merged = merge3(syncable(emptyLibrary()), lib(p('x', 'Mine')), lib(p('y', 'Theirs')));
  expect(names(merged).sort()).toEqual(['Mine', 'Theirs']);
});
