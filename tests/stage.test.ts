import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { KeysApp } from '../src/app';
import { fromHex, toHex } from '../src/protocol/bytes';
import { noteOn } from '../src/protocol/channel';
import { SettingsStore } from '../src/settings';
import { actionFor, keyId } from '../src/stage/input';
import { ScreenAwake } from '../src/stage/wakeLock';
import { emptyLibrary, mergeLibraries, parseBackup, parseLibrary } from '../src/store/library';
import { LibraryStore } from '../src/store/libraryStore';
import { byFamily } from '../src/presets/family';
import type { DemoTransport } from '../src/transport/demo';

beforeEach(() => {
  vi.useFakeTimers();
  vi.spyOn(console, 'warn').mockImplementation(() => {});
});
afterEach(() => {
  vi.restoreAllMocks();
  vi.useRealTimers();
});
const tick = (ms: number) => vi.advanceTimersByTimeAsync(ms);
const memory = () => {
  const data = new Map<string, string>();
  return { get: (k: string) => data.get(k) ?? null, set: (k: string, v: string) => void data.set(k, v) };
};
const noStorage = { load: async () => ({ current: null, versions: [] }), save: async () => {} };

const gig = async (kv = memory(), library = new LibraryStore(noStorage), connect = true) => {
  if (!library.loaded) await library.load();
  if (library.presets.length === 0) {
    const set = library.addSetlist('Gig');
    [1, 2, 3, 4].forEach((n) => library.addToSetlist(set.id, library.add(`Song ${n}`, { ambience: n }).id));
  }
  const app = new KeysApp('demo', kv, library);
  const link = app.rig.transport as DemoTransport;
  if (connect) {
    void app.connect('demo');
    await tick(1500);
    expect(app.rig.session.snapshot.status).toBe('ready');
  }
  const key = (k: string, extra = {}) => {
    const e = { key: k, code: k, repeat: false, preventDefault: vi.fn(), stopPropagation: vi.fn(), ...extra };
    app.stage.handleKey(e as unknown as KeyboardEvent);
    return e;
  };
  return { app, stage: app.stage, link, piano: link.piano, library, kv, key, setlist: library.setlists[0] };
};

describe('stepping through a gig', () => {
  it('opening sends the first song, Next sends the following ones, and it stops at the end', async () => {
    const { stage, piano, setlist } = await gig();
    stage.open(setlist.id);
    expect(stage.soundStatus().kind).toBe('sending');
    await tick(500);
    expect(piano.get('ambience')).toBe(1);
    expect(stage.soundStatus()).toEqual({ kind: 'applied' });
    for (const n of [2, 3, 4, 4]) {
      stage.step('next');
      await tick(500);
      expect(piano.get('ambience')).toBe(n);
    }
    expect(stage.upcoming).toBeNull();
    stage.step('previous');
    expect(stage.current!.name).toBe('Song 3');
  });

  it('a preset is never twice in one bank', async () => {
    const { library, setlist } = await gig();
    const before = library.findSetlist(setlist.id)!.items.length;
    library.addToSetlist(setlist.id, library.presets[0].id);
    expect(library.findSetlist(setlist.id)!.items).toHaveLength(before);
  });

  it('a favourite does not lose the place in the setlist', async () => {
    const { stage, library, piano, setlist } = await gig();
    stage.open(setlist.id, 1);
    stage.playFavorite(library.presets[3].id);
    await tick(500);
    expect([piano.get('ambience'), stage.index, stage.isGuest]).toEqual([4, 1, true]);
    stage.step('previous');
    await tick(500);
    expect([piano.get('ambience'), stage.isGuest]).toEqual([2, false]);
    stage.playFavorite(library.presets[3].id);
    stage.step('next');
    expect(stage.current!.name).toBe('Song 3');
  });

  it('shows what the piano says, not what we sent', async () => {
    const { stage, piano, setlist } = await gig();
    piano.stuck.add('ambience');
    stage.open(setlist.id, 2);
    await tick(3000);
    expect(stage.soundStatus()).toEqual({ kind: 'partial', fields: ['ambience'] });
    piano.stuck.clear();
    stage.apply();
    await tick(500);
    expect(stage.soundStatus().kind).toBe('applied');
    piano.panelSet('ambience', 0);
    await tick(50);
    expect(stage.soundStatus()).toEqual({ kind: 'differs', fields: ['ambience'] });
  });
});

describe('the main screen', () => {
  const families = async () => {
    const library = new LibraryStore(noStorage);
    await library.load();
    const tone = (category: number, index: number) => ({ tone: { category, index } });
    const add = (name: string, values: object) => library.add(name, values);
    return { library, presets: [add('Strings', tone(2, 0)), add('Jazz organ', tone(2, 3)), add('Grand', tone(0, 0)), add('Church', tone(2, 5)), add('E-piano', tone(1, 0))] };
  };
  const names = (list: readonly { name: string }[]) => list.map((p) => p.name).join(', ');

  it('lists pianos first, then organs, then the rest, and Next follows that order', async () => {
    const { library } = await families();
    const { stage } = await gig(memory(), library);
    expect(names(stage.entries.map((e) => e.preset))).toBe('Grand, E-piano, Jazz organ, Church, Strings');
    stage.setPlayable(true);
    expect([stage.selected, stage.upcoming!.name]).toEqual([false, 'Grand']);
    stage.step('previous');
    expect(stage.selected).toBe(false);
    stage.step('next');
    expect([stage.current!.name, stage.upcoming!.name]).toEqual(['Grand', 'E-piano']);
  });

  it('arranging stays inside a family', async () => {
    const { library, presets } = await families();
    library.movePreset(presets[3].id, 0);
    expect(names(byFamily(library.presets))).toBe('Grand, E-piano, Church, Jazz organ, Strings');
    library.movePreset(presets[2].id, 99);
    expect(names(byFamily(library.presets))).toBe('E-piano, Grand, Church, Jazz organ, Strings');
  });

  it('switching lists keeps the sound and the preset', async () => {
    const { stage, piano, setlist, library } = await gig();
    stage.setPlayable(true);
    stage.play(library.presets[2].id);
    await tick(500);
    piano.received.length = 0;
    stage.show(setlist.id);
    expect([stage.index, stage.selected, stage.soundStatus().kind]).toEqual([2, true, 'applied']);
    stage.show(null);
    library.updateSetlist(setlist.id, { items: setlist.items.slice(0, 1) });
    stage.show(setlist.id);
    expect([stage.selected, stage.active]).toEqual([false, false]);
    await tick(200);
    expect(piano.received.filter((m) => m[7] === 0x12)).toEqual([]);
  });

  it('a preset tapped while disconnected goes out later, but nothing is sent unasked', async () => {
    const { stage, piano, link, library } = await gig();
    stage.setPlayable(true);
    link.available = false;
    link.drop();
    await tick(1000);
    stage.play(library.presets[3].id);
    link.available = true;
    await tick(6000);
    expect(piano.get('ambience')).toBe(4);
  });

  it('edits to the preset that is playing are sent at once, and only what changed', async () => {
    const { app, stage, piano, library } = await gig();
    stage.setPlayable(true);
    const { id } = library.presets[0];
    stage.play(id);
    await tick(500);
    piano.received.length = 0;
    for (const ambience of [2, 3, 1, 3, 4, 1]) { // ends where it began
      library.update(id, { values: { ...library.find(id)!.values, ambience } });
      app.rig.recaller.refresh(library.find(id)!);
      await tick(7);
    }
    await tick(600);
    expect([piano.get('ambience'), stage.soundStatus().kind]).toEqual([1, 'applied']);
    const written = new Set(piano.received.filter((m) => m[7] === 0x12).map((m) => toHex(m.slice(8, 12))));
    expect([...written]).toEqual(['01 00 02 1A']);
  });
});

describe('when the link fails during a gig', () => {
  it('a song chosen while disconnected goes out when the piano is back', async () => {
    const { stage, piano, link, setlist } = await gig();
    stage.open(setlist.id);
    await tick(500);
    link.available = false;
    link.drop();
    await tick(2000);
    stage.step('next');
    stage.step('next');
    expect(stage.soundStatus()).toEqual({ kind: 'offline', willSend: true });
    expect(piano.get('ambience')).toBe(1);
    link.available = true;
    await tick(6000);
    expect(piano.get('ambience')).toBe(3);
    expect(stage.soundStatus().kind).toBe('applied');
  });

  it('a drop in the middle of sending is finished after reconnecting', async () => {
    const { stage, piano, link, setlist } = await gig();
    stage.open(setlist.id, 3);
    await tick(5);
    link.drop();
    await tick(5000);
    expect(piano.get('ambience')).toBe(4);
  });

  it('reconnecting changes nothing by itself when no song was chosen', async () => {
    const { stage, piano, link, setlist } = await gig();
    stage.open(setlist.id);
    await tick(500);
    piano.panelSet('ambience', 0);
    link.drop();
    await tick(5000);
    expect(piano.get('ambience')).toBe(0);
    expect(stage.soundStatus().kind).toBe('differs');
  });

  it('keeps trying on stage when the first connection fails', async () => {
    const { app, stage, link, setlist } = await gig(memory(), undefined, false);
    link.available = false;
    void app.connect('demo');
    stage.open(setlist.id);
    await tick(12_000);
    expect(app.rig.session.snapshot.status).toBe('disconnected');
    link.available = true;
    await tick(7000);
    expect(app.rig.session.snapshot.status).toBe('ready');
    expect(stage.soundStatus().kind).toBe('applied');
  });

  it('does not reconnect after disconnecting on purpose', async () => {
    const { app, stage, setlist } = await gig();
    stage.open(setlist.id);
    void app.disconnect();
    await tick(30_000);
    expect(app.rig.session.snapshot.status).toBe('disconnected');
  });
});

describe('crash recovery', () => {
  it('comes back on stage at the same song without touching the sound', async () => {
    const first = await gig();
    first.stage.open(first.setlist.id, 2);
    await tick(500);
    const second = await gig(first.kv, first.library);
    expect([second.stage.active, second.stage.index, second.stage.current!.name]).toEqual([true, 2, 'Song 3']);
    expect(second.piano.received.filter((m) => m[7] === 0x12 && m[10] === 0x02)).toEqual([]);
    second.stage.unlock();
    expect((await gig(first.kv, first.library)).stage.active).toBe(false);
  });

  it('survives a setlist that changed or disappeared', async () => {
    const { stage, library, setlist } = await gig();
    stage.open(setlist.id, 2);
    library.moveInSetlist(setlist.id, setlist.items[2].id, 0);
    expect([stage.index, stage.current!.name]).toEqual([0, 'Song 3']);
    // Its presets were in no other bank, so they go with it.
    library.removeSetlist(setlist.id);
    expect(stage.title).toBe('All presets');
    expect(library.presets).toHaveLength(0);
    const kv = memory();
    kv.set('keys.stage', '{"setlistId":5,"index":-3,"active":"yes"}');
    expect((await gig(kv)).stage.active).toBe(false);
  });

  it('never resumes the demo piano', async () => {
    const { kv } = await gig();
    expect(kv.get('keys.lastLink')).toBeNull();
  });
});

describe('pedals and triggers', () => {
  it('default pedal keys step, once per press', async () => {
    const { stage, key, setlist } = await gig();
    stage.open(setlist.id);
    const e = key(' ', { code: 'Space' });
    expect(stage.index).toBe(1);
    expect(e.preventDefault).toHaveBeenCalled();
    key('PageDown');
    key('PageDown', { repeat: true });
    expect(stage.index).toBe(1); // bounce
    await tick(200);
    key('PageDown');
    expect(stage.index).toBe(2);
    await tick(200);
    key('ArrowUp');
    expect(stage.index).toBe(1);
  });

  it('keys do nothing outside Stage view, and other keys are left alone', async () => {
    const { stage, key, setlist } = await gig();
    expect(key('ArrowDown').preventDefault).not.toHaveBeenCalled();
    stage.open(setlist.id);
    expect(key('a').preventDefault).not.toHaveBeenCalled();
    expect(key('ArrowRight', { metaKey: true }).preventDefault).not.toHaveBeenCalled();
    expect(stage.index).toBe(0);
  });

  it('remembers chosen keys', () => {
    const kv = memory();
    const settings = new SettingsStore(kv);
    settings.set({ pedalKeys: { next: ['ArrowDown', keyId({ key: 'Unidentified', code: 'F13' })], previous: ['ArrowRight'] } });
    const { pedalKeys } = new SettingsStore(kv).values;
    expect(actionFor(pedalKeys, 'ArrowRight')).toBe('previous');
    expect(actionFor(pedalKeys, 'F13')).toBe('next');
    kv.set('keys.settings', '{broken');
    expect(actionFor(new SettingsStore(kv).values.pedalKeys, 'ArrowRight')).toBe('next');
  });

  it('the top key or the soft pedal can step, only when chosen', async () => {
    const { app, stage, piano, link, setlist } = await gig();
    stage.open(setlist.id);
    const press = async (hex: string) => { link.piano.onSend(fromHex(hex)); await tick(200); };
    await press('90 6C 40');
    expect(stage.index).toBe(0);
    app.settings.set({ trigger: { type: 'note', note: 108 } });
    piano.keyDown(108);
    await tick(200);
    piano.keyUp(108);
    piano.keyDown(60);
    await tick(200);
    expect(stage.index).toBe(1);
    app.settings.set({ trigger: { type: 'soft-pedal' } });
    for (const v of ['20', '50', '7F', '60']) await press(`B0 43 ${v}`); // one slow press
    expect(stage.index).toBe(2);
    await press('B0 43 00');
    await press('B0 43 7F');
    expect(stage.index).toBe(3);
  });
});

describe('panic', () => {
  it('silences all 16 channels, hands the keys back and stays connected', async () => {
    const { app, piano } = await gig();
    app.rig.guard.take(() => {});
    for (const ch of [1, 7, 16]) piano.receive(noteOn(ch, 60, 90));
    piano.receive(fromHex('B6 40 7F'));
    piano.received.length = 0;
    expect(app.panic()).toBe(true);
    await tick(100);
    expect([piano.gsNotes.size, piano.gsSustain.size, piano.localControl]).toEqual([0, 0, true]);
    expect(toHex(piano.received[0])).toBe('B0 7A 7F');
    await run(app.disconnect());
    expect(app.panic()).toBe(false);
  });
  it('also stops a take that is playing back', async () => {
    const { app, piano } = await gig();
    const take = { id: 't', at: 0, ms: 5000, events: [[0, 0x90, 60, 80], [2000, 0x90, 64, 80], [4000, 0x80, 64, 0]] as never };
    expect(await app.recorder.play(take)).toBe(true);
    await tick(500);
    expect(app.panic()).toBe(true);
    piano.received.length = 0;
    await tick(5000);
    expect([app.recorder.playing, piano.received.filter((m) => m[0] === 0x90)]).toEqual([null, []]);
  });

  it('a take that is playing waits when the link drops', async () => {
    const { app, link } = await gig();
    const take = { id: 't', at: 0, ms: 5000, events: [[0, 0x90, 60, 80], [4000, 0x80, 60, 0]] as never };
    await app.recorder.play(take);
    await tick(1000);
    link.drop();
    await tick(0);
    expect([app.recorder.playing, app.recorder.paused]).toEqual(['t', true]);
    await tick(3000);
    expect(app.rig.session.snapshot.status).toBe('ready');
  });
  const run = async (p: Promise<unknown>) => { await tick(1000); await p; };
});

describe('setlists in the library', () => {
  it('reorders, duplicates and undoes', async () => {
    const { library, setlist } = await gig();
    const names = (id = setlist.id) => library.entries(library.findSetlist(id)!).map((e) => e.preset.name.slice(-1)).join('');
    library.moveInSetlist(setlist.id, setlist.items[0].id, 2);
    expect(names()).toBe('2314');
    library.moveInSetlist(setlist.id, setlist.items[0].id, 99);
    expect(names()).toBe('2341');
    const copy = library.duplicateSetlist(setlist.id)!;
    const undoPreset = library.remove(library.presets[1].id);
    expect([names(), names(copy.id)]).toEqual(['341', '341']);
    undoPreset();
    expect(names()).toBe('2341');
    const undo = library.removeSetlist(setlist.id);
    expect(library.library.currentSetlistId).toBeNull();
    undo();
    expect(library.library.currentSetlistId).toBe(setlist.id);
  });

  it('upgrades a library saved by the previous version', () => {
    const old = { schema: 1, presets: [{ id: 'a', name: 'Old song', values: { ambience: 2 } }] };
    expect(parseLibrary(old)).toMatchObject({
      schema: 4, presets: [{ id: 'a', name: 'Old song', values: { ambience: 2 }, expanded: null }], setlists: [], favorites: [], favoriteSounds: [],
    });
  });

  it('backups carry setlists and favourites, and never dangling songs', async () => {
    const { library, setlist } = await gig();
    library.setFavorite(library.presets[0].id, true);
    library.setFavorite(library.presets[1].id, true);
    library.remove(library.presets[1].id);
    const copy = parseBackup(library.exportJson());
    expect(copy.setlists[0].items).toHaveLength(3);
    expect(copy.favorites).toEqual([library.presets[0].id]);
    expect(mergeLibraries(emptyLibrary(), copy).library).toMatchObject({ currentSetlistId: setlist.id, favorites: copy.favorites });
  });

  it('holds at most twelve favourites', async () => {
    const { library } = await gig();
    const ids = Array.from({ length: 13 }, (_, i) => library.add(`f${i}`, {}).id);
    expect(ids.map((id) => library.setFavorite(id, true))).toEqual([...Array(12).fill(true), false]);
  });
});

describe('keeping the screen on', () => {
  const doc = () => Object.assign(new EventTarget(), { visibilityState: 'visible' }) as unknown as Document & { visibilityState: string };
  it('takes the lock again after the page was hidden', async () => {
    const locks: { released: boolean; release: () => Promise<void> }[] = [];
    const request = async () => {
      const lock = { released: false, release: async () => { lock.released = true; } };
      locks.push(lock);
      return lock;
    };
    const d = doc();
    const awake = new ScreenAwake({ wakeLock: { request } } as unknown as Navigator, d);
    awake.start();
    await tick(0);
    expect(awake.working).toBe(true);
    locks[0].released = true;
    d.dispatchEvent(new Event('visibilitychange'));
    await tick(0);
    expect(locks).toHaveLength(2);
    awake.stop();
    expect(locks[1].released).toBe(true);
  });
  it('asks for one lock at a time, so stop() releases every lock it took', async () => {
    const locks: { released: boolean; release: () => Promise<void> }[] = [];
    const open: (() => void)[] = [];
    const answer = () => open.splice(0).forEach((f) => f());
    const request = () => new Promise((resolve) => {
      open.push(() => {
        const lock = { released: false, release: async () => { lock.released = true; } };
        locks.push(lock);
        resolve(lock);
      });
    });
    const d = doc();
    const awake = new ScreenAwake({ wakeLock: { request } } as unknown as Navigator, d);
    awake.start();
    d.dispatchEvent(new Event('visibilitychange')); // while the first request is open
    answer();
    await tick(0);
    expect(locks).toHaveLength(1);
    awake.stop();
    expect(locks.every((l) => l.released)).toBe(true);
  });
  it('uses Bluefy\'s switch, and admits when nothing works', async () => {
    const dim = vi.fn();
    const bluefy = new ScreenAwake({ bluetooth: { setScreenDimEnabled: dim } } as unknown as Navigator, doc());
    bluefy.start();
    await tick(0);
    expect([dim.mock.calls, bluefy.working]).toEqual([[[false]], true]);
    const refused = new ScreenAwake({ wakeLock: { request: async () => { throw new Error(); } } } as unknown as Navigator, doc());
    refused.start();
    await tick(0);
    expect(refused.working).toBe(false);
  });
});
