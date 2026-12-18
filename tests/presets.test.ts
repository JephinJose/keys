import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { KeysApp } from '../src/app';
import {
  MODE, PRESET_FIELDS, captureValues, createPreset, sanitizeValues, valuesToSend, type PresetValues,
} from '../src/presets/preset';
import { emptyLibrary, parseBackup, parseLibrary, toBackup } from '../src/store/library';
import { LibraryStore } from '../src/store/libraryStore';
import { ConflictError, type LibraryStorage, type StoredCurrent, type Version } from '../src/store/storage';
import type { DemoTransport } from '../src/transport/demo';
import { summarize } from '../src/ui/labels';

beforeEach(() => {
  vi.useFakeTimers({ now: new Date('2026-12-14T12:00:00Z') });
  vi.spyOn(console, 'warn').mockImplementation(() => {});
});
afterEach(() => {
  vi.restoreAllMocks();
  vi.useRealTimers();
});
const tick = (ms: number) => vi.advanceTimersByTimeAsync(ms);
const run = async <T>(p: Promise<T>, ms = 10_000): Promise<T> => {
  await tick(ms);
  return p;
};

/** Behaves like IndexedDB: copies data, saves atomically, checks the revision. */
class MemoryStorage implements LibraryStorage {
  current: StoredCurrent | null = null;
  versions: unknown = undefined;
  fail = false;
  saves = 0;
  async load() {
    if (this.fail) throw new Error('blocked');
    return structuredClone({ current: this.current, versions: this.versions });
  }
  async save(current: StoredCurrent, versions: Version[], expected: number) {
    await Promise.resolve();
    if (this.fail) throw new Error('quota');
    if (this.current && this.current.revision !== expected) throw new ConflictError(structuredClone(this.current));
    this.saves++;
    this.current = structuredClone(current);
    this.versions = structuredClone(versions);
  }
}
const openStore = async (storage = new MemoryStorage()) => {
  const store = new LibraryStore(storage);
  await run(store.load(), 2000);
  return { store, storage };
};
const reopen = async (storage: MemoryStorage) => (await openStore(storage)).store;

const full: PresetValues = {
  keyboardMode: MODE.split, tone: { category: 2, index: 0 }, splitLeftTone: { category: 1, index: 0 },
  dualTone2: { category: 2, index: 1 }, splitPoint: 55, splitLeftShift: 1, splitBalance: -3, dualTone2Shift: 1,
  dualBalance: 2, twinMode: 1, ambience: 3, brilliance: -1, keyTouch: 2, transpose: -2, masterVolume: 61,
  masterTuning: 441.2, metronomeTempo: 97, metronomeBeat: 2,
};

describe('preset values', () => {
  it('sends only what matters in the chosen mode', () => {
    const send = (values: PresetValues) => valuesToSend({ values, expanded: null });
    expect(Object.keys(send(full))).not.toEqual(expect.arrayContaining(['dualTone2']));
    expect(send(full)).toMatchObject({ splitPoint: 55, splitLeftTone: { category: 1, index: 0 } });
    expect(send({ ...full, keyboardMode: undefined })).toHaveProperty('dualTone2');
  });

  it('capture leaves volume, tuning and key touch alone unless the preset had them', () => {
    const captured = captureValues(full);
    expect(captured).toMatchObject({ ambience: 3, splitPoint: 55 });
    for (const f of ['masterVolume', 'masterTuning', 'keyTouch', 'transpose', 'dualTone2', 'twinMode']) expect(captured).not.toHaveProperty(f);
    expect(captureValues(full, { masterVolume: 10 }).masterVolume).toBe(61);
  });

  it('drops values the piano would not accept', () => {
    expect(sanitizeValues({ ambience: 9, transpose: 'x', tone: { category: 7, index: 0 }, splitPoint: 60, evil: 1 }))
      .toEqual({ splitPoint: 60 });
    expect(sanitizeValues({ tone: null, masterVolume: 12.5 })).toEqual({});
    expect(sanitizeValues('nope')).toEqual({});
  });

  it('summarises in plain words', () => {
    const sum = (values: PresetValues) => summarize({ values, expanded: null });
    expect(sum({ keyboardMode: 1, tone: { category: 2, index: 0 }, splitLeftTone: { category: 2, index: 7 }, ambience: 2 }))
      .toBe('Split: Accordion | Strings 1, ambience 2');
    expect(sum({})).toBe('Changes nothing yet');
    expect(sum({ brilliance: 1 })).toBe('Small changes only');
  });
});

describe('backup files', () => {
  const library = { ...emptyLibrary(), presets: [createPreset('Ünïcode 🎹', full, 5)] };
  it('round trips everything', () => expect(parseBackup(toBackup(library))).toEqual(library));
  it.each([
    ['not json', '{', /not a Keys backup/],
    ['something else', '{"a":1}', /not a Keys backup/],
    ['newer format', '{"schema":99,"presets":[]}', /newer version/],
    ['damaged', '{"schema":1,"presets":[null]}', /damaged/],
  ])('rejects %s', (_n, json, message) => expect(() => parseBackup(json)).toThrow(message));
  it('repairs missing and duplicate fields', () => {
    const { presets } = parseLibrary({ schema: 1, presets: [{ id: 'a', values: { ambience: 1 } }, { id: 'a', color: 'plaid' }] });
    expect(presets[0]).toMatchObject({ id: 'a', name: 'Untitled', values: { ambience: 1 } });
    expect(presets[1].id).not.toBe('a');
    expect(presets[1].color).toBe('gray');
  });
});

describe('library store', () => {
  it('saves every edit and finds it again', async () => {
    const { store, storage } = await openStore();
    const p = store.add('Ballad', full);
    store.update(p.id, { name: 'Ballad in G', songKey: 'G' });
    await store.settled();
    expect((await reopen(storage)).presets).toEqual([{ ...store.find(p.id) }]);
    expect(store.find(p.id)).toMatchObject({ name: 'Ballad in G', songKey: 'G', values: full });
  });

  it('merges a burst of edits into few writes without losing the last one', async () => {
    const { store, storage } = await openStore();
    const p = store.add('x', {});
    for (let i = 0; i < 50; i++) store.update(p.id, { name: `name ${i}` });
    await store.settled();
    expect(storage.saves).toBeLessThan(5);
    expect((await reopen(storage)).find(p.id)!.name).toBe('name 49');
  });

  it('keeps three versions: spaced out for edits, always before a delete', async () => {
    const { store, storage } = await openStore();
    const p = store.add('a', {});
    for (let i = 0; i < 30; i++) store.update(p.id, { name: `typing ${i}` });
    expect(store.versions.length).toBeLessThanOrEqual(1);
    store.remove(p.id);
    expect(store.versions[0]).toMatchObject({ reason: 'Before deleting typing 29' });
    store.restore(store.versions[0]);
    expect(store.presets[0].name).toBe('typing 29');
    for (let i = 0; i < 20; i++) {
      await tick(11 * 60_000);
      store.update(p.id, { name: `day ${i}` });
    }
    await store.settled();
    const again = await reopen(storage);
    expect(again.versions).toHaveLength(3);
    expect(again.versions[0].library.presets[0].name).toBe('day 18');
  });

  it('undo puts a deleted preset back in its place', async () => {
    const { store } = await openStore();
    const [, b] = ['a', 'b', 'c'].map((n) => store.add(n, {}));
    const undo = store.remove(b.id);
    expect(store.presets.map((p) => p.name)).toEqual(['a', 'c']);
    undo();
    undo();
    expect(store.presets.map((p) => p.name)).toEqual(['a', 'b', 'c']);
  });

  it('import adds new presets and keeps the most recent edit', async () => {
    const { store: phone } = await openStore();
    const shared = phone.add('shared', {});
    const { store: tablet } = await openStore();
    tablet.importJson(phone.exportJson(), 'add');
    await tick(1000);
    tablet.update(shared.id, { name: 'edited on tablet' });
    phone.add('only on phone', {});
    expect(phone.importJson(tablet.exportJson(), 'add')).toMatchObject({ added: 0, updated: 1, unchanged: 0 });
    expect(phone.presets.map((p) => p.name)).toEqual(['edited on tablet', 'only on phone']);
    expect(phone.importJson(tablet.exportJson(), 'add')).toMatchObject({ added: 0, updated: 0, unchanged: 1 });
    phone.importJson(tablet.exportJson(), 'replace');
    expect(phone.presets).toHaveLength(1);
    expect(phone.versions[0].library.presets).toHaveLength(2);
  });

  it('a bad file changes nothing', async () => {
    const { store } = await openStore();
    store.add('a', {});
    expect(() => store.importJson('{"schema":1,"presets":[null]}', 'replace')).toThrow();
    expect(store.presets).toHaveLength(1);
  });

  it('reminds about a backup after a week, until exported', async () => {
    const { store, storage } = await openStore();
    store.add('a', {});
    expect(store.needsBackup).toBe(false);
    await tick(8 * 24 * 3600_000);
    expect(store.needsBackup).toBe(true);
    expect((await reopen(storage)).needsBackup).toBe(true);
    store.markExported();
    store.markUsed(store.presets[0].id);
    await tick(8 * 24 * 3600_000);
    expect(store.needsBackup).toBe(false);
  });

  it('opens the last good version when the stored library is damaged', async () => {
    const { store, storage } = await openStore();
    const a = store.add('good', {});
    store.remove(a.id);
    await store.settled();
    storage.current!.library = { nonsense: true };
    const again = await reopen(storage);
    expect(again.presets.map((p) => p.name)).toEqual(['good']);
    expect(again.problem).toMatch(/damaged/);
  });

  it('says so when saving fails, and recovers', async () => {
    const { store, storage } = await openStore();
    storage.fail = true;
    const p = store.add('a', {});
    await run(store.settled(), 2000);
    expect(store.problem).toMatch(/could not be saved/);
    storage.fail = false;
    store.update(p.id, { name: 'b' });
    await store.settled();
    expect(store.problem).toBeNull();
    expect((await reopen(storage)).presets[0].name).toBe('b');
  });

  it('tries a failed save once more before saying so', async () => {
    const { store, storage } = await openStore();
    storage.fail = true;
    store.add('a', {});
    setTimeout(() => { storage.fail = false; }, 500);
    await run(store.settled(), 2000);
    expect(store.problem).toBeNull();
    expect((await reopen(storage)).presets.map((p) => p.name)).toEqual(['a']);
  });

  it('recovers an edit that was still being saved when the page closed', async () => {
    const data = new Map<string, string>();
    const journal = { get: (k: string) => data.get(k) ?? null, set: (k: string, v: string) => void data.set(k, v) };
    const storage = new MemoryStorage();
    const store = new LibraryStore(storage, journal);
    await store.load();
    store.add('saved', {});
    await store.settled();
    store.keepUnsaved();
    expect(data.size).toBe(0); // nothing pending, nothing to keep
    const before = structuredClone(storage.current);
    store.add('last second', {});
    store.keepUnsaved();
    await store.settled();
    storage.current = before; // the write never made it
    const again = new LibraryStore(storage, journal);
    await again.load();
    expect(again.presets.map((p) => p.name)).toEqual(['saved', 'last second']);
    await again.settled();
    expect(data.get('keys.unsaved')).toBe('');
    expect((storage.current!.library as { presets: unknown[] }).presets).toHaveLength(2);
  });

  it('keeps the work of a second window in the history', async () => {
    const { store: one, storage } = await openStore();
    const two = await reopen(storage);
    one.add('from one', {});
    await one.settled();
    two.add('from two', {});
    await two.settled();
    expect(two.presets.map((p) => p.name)).toEqual(['from two']);
    expect(two.versions[0]).toMatchObject({ reason: 'Saved in another window' });
    expect(two.versions[0].library.presets[0].name).toBe('from one');
  });
});

describe('capture and recall', () => {
  const connected = async () => {
    const library = new LibraryStore(new MemoryStorage());
    await library.load();
    const app = new KeysApp('demo', { get: () => null, set: () => {} }, library);
    const link = app.rig.transport as DemoTransport;
    expect(await run(app.connect('demo'), 3000)).toBe(true);
    return { app, link, library, piano: link.piano, ...app.rig };
  };

  it('what was captured comes back after the piano was changed', async () => {
    const { piano, recaller } = await connected();
    for (const f of PRESET_FIELDS) piano.panelSet(f, full[f] as never);
    const captured = (await run(recaller.capture({ transpose: 1 })))!;
    piano.powerCycle();
    piano.remoteEnabled = true;
    const before = piano.get('masterVolume');
    const result = await run(recaller.recall(createPreset('p', captured)));
    expect(result).toMatchObject({ status: 'verified', failed: [] });
    expect(piano.get('transpose')).toBe(-2);
    expect(piano.get('metronomeTempo')).toBe(97);
    expect(piano.get('splitLeftTone')).toEqual({ category: 1, index: 0 });
    expect(piano.get('masterVolume')).toBe(before);
    expect(piano.violations).toEqual([]);
  });

  it('captures transpose 0 even though the piano did not announce it', async () => {
    const { piano, recaller } = await connected();
    piano.panelSet('transpose', 3);
    piano.panelSet('transpose', 0);
    expect((await run(recaller.capture({ transpose: 3 })))!.transpose).toBe(0);
  });

  it('a full preset is applied within a second', async () => {
    const { recaller } = await connected();
    const { keyboardMode: _any, ...everything } = full;
    const result = await run(recaller.recall(createPreset('p', everything)));
    expect(result).toMatchObject({ status: 'verified', count: 17 });
    expect(result!.ms).toBeLessThan(1000);
  });

  it('reports partial and failed recalls honestly', async () => {
    const { piano, recaller } = await connected();
    piano.stuck.add('ambience');
    expect(await run(recaller.recall(createPreset('p', { ambience: 4, brilliance: 1 }))))
      .toMatchObject({ status: 'partial', failed: ['ambience'] });
    expect(await run(recaller.recall(createPreset('p', { ambience: 4 })))).toMatchObject({ status: 'failed' });
    piano.silent = true;
    expect(await run(recaller.recall(createPreset('p', { ambience: 2 })))).toMatchObject({ status: 'failed' });
  });

  it('never claims success without a piano, even for an empty preset', async () => {
    const { app, recaller } = await connected();
    await run(app.disconnect());
    expect(await run(recaller.recall(createPreset('p', {})))).toMatchObject({ status: 'failed' });
  });

  it('stepping fast ends exactly like stepping slowly', async () => {
    const a = createPreset('a', { tone: { category: 1, index: 1 }, transpose: 3, ambience: 4, brilliance: 1 });
    const b = createPreset('b', { tone: { category: 2, index: 4 }, ambience: 1 });
    const { piano, recaller } = await connected();
    const first = recaller.recall(a);
    await tick(40);
    const second = recaller.recall(b);
    await tick(5000);
    expect(await first).toBeNull();
    expect(await second).toMatchObject({ status: 'verified', count: 2 });
    expect([piano.get('tone'), piano.get('transpose'), piano.get('ambience'), piano.get('brilliance')])
      .toEqual([{ category: 2, index: 4 }, 3, 1, 1]);
  });

  it('notices when the player changes something afterwards', async () => {
    const { piano, recaller } = await connected();
    await run(recaller.recall(createPreset('p', { ambience: 1, transpose: 2 })));
    expect(recaller.changedSince()).toEqual([]);
    piano.panelSet('ambience', 3);
    piano.panelSet('brilliance', 1);
    await tick(50);
    expect(recaller.changedSince()).toEqual(['ambience']);
  });

  it('a panel preset gives the keys back first', async () => {
    const { piano, guard, recaller } = await connected();
    guard.take(() => {});
    await run(recaller.recall(createPreset('p', { ambience: 1 })));
    expect(piano.localControl).toBe(true);
    expect(guard.active).toBe(false);
  });

  it('remembers when a preset was used, but not when it failed', async () => {
    const { app, library, piano } = await connected();
    const p = library.add('p', { ambience: 1 });
    piano.silent = true;
    await run(app.recall(p), 7000);
    expect(library.find(p.id)!.lastUsedAt).toBeNull();
    piano.silent = false;
    await tick(10_000);
    await run(app.recall(p));
    expect(library.find(p.id)!.lastUsedAt).toBeGreaterThan(0);
    expect(app.findings.recalls.map((r) => r.status)).toEqual(['verified', 'failed']);
  });
});
