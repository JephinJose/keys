import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { KeysApp } from '../src/app';
import { multiSplitPlayer } from '../src/multisplit/player';
import {
  HIGHEST, LOWEST, MAX_SECTIONS, MIN_KEYS, canDivide, canLayer, changeLayer, changeSection, createSetup, divide, firstKey, lastKey,
  loadSetups, moveSplit, newLayer, removeSection, sanitizeSetup, saveSetups, sectionAt, soundCount, withSound, type MultiSetup,
} from '../src/multisplit/setup';
import { createLayer, multiSetup, sanitizeExpanded, zonesOf } from '../src/presets/expanded';
import { emptyLibrary, parseLibrary } from '../src/store/library';
import { merge3, syncable } from '../src/store/librarySync';
import { otherSounds, summarize } from '../src/ui/labels';
import { LibraryStore } from '../src/store/libraryStore';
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
const [BASS, WURLY, STRINGS, PIANO, ORGAN] = ['33/0/67', '5/25/64', '50/0/71', '1/0/68', '17/0/69'];

/** Bass to B2, Wurly to B4, then strings an octave down. */
const setup = (patch: Partial<MultiSetup> = {}): MultiSetup => ({ ...createSetup('Test'), ...patch });

const connected = async () => {
  const library = new LibraryStore({ load: async () => ({ current: null, versions: [] }), save: async () => {} }, memory());
  await library.load();
  const app = new KeysApp('demo', memory(), library);
  const link = app.rig.transport as DemoTransport;
  void app.connect('demo');
  await tick(1500);
  const { piano } = link;
  const sounding = () => [...piano.gsNotes].map((k) => {
    const [channel, note] = k.split(':').map(Number);
    return `${piano.gsSounds.get(channel)}:${note}`;
  }).sort();
  const down = async (...notes: number[]) => { notes.forEach((n) => piano.keyDown(n)); await tick(10); };
  const up = async (...notes: number[]) => { notes.forEach((n) => piano.keyUp(n)); await tick(10); };
  const pedal = async (on: boolean) => { piano.pedal(on); await tick(10); };
  const player = multiSplitPlayer(app);
  const play = async (s: MultiSetup) => { const done = player.play(s); await tick(1000); return done; };
  return { app, link, piano, player, play, sounding, down, up, pedal };
};

describe('sections', () => {
  it('every key belongs to one section', () => {
    const s = setup();
    expect([LOWEST, 47, 48, 71, 72, HIGHEST].map((k) => sectionAt(s, k))).toEqual([0, 0, 1, 1, 2, 2]);
    expect(s.sections.map((_, i) => [firstKey(s, i), lastKey(s, i)])).toEqual([[21, 47], [48, 71], [72, 108]]);
  });

  it('a split point stops at the sections beside it and at the ends', () => {
    expect(moveSplit(setup(), 0, 60).splits).toEqual([60, 72]);
    expect(moveSplit(setup(), 0, 90).splits).toEqual([72 - MIN_KEYS, 72]);
    expect(moveSplit(setup(), 0, 0).splits).toEqual([LOWEST + MIN_KEYS, 72]);
    expect(moveSplit(setup(), 1, 127).splits).toEqual([48, HIGHEST + 1 - MIN_KEYS]);
  });

  it('divides up to four sections, and gives the keys of a removed one to its neighbour', () => {
    const four = divide(setup(), 1);
    expect(four.splits).toEqual([48, 60, 72]);
    expect(four.sections[2].layers[0].sound).toBe(PIANO);
    expect([four.sections.length, canDivide(four, 0), divide(four, 0) === four]).toEqual([MAX_SECTIONS, false, true]);
    expect(removeSection(four, 2).splits).toEqual([48, 72]);
    expect(removeSection(four, 0).splits).toEqual([60, 72]);
    const one = removeSection(removeSection(setup(), 0), 0);
    expect([one.splits, removeSection(one, 0) === one]).toEqual([[], true]);
  });

  it('three layers in a section, six sounds in all', () => {
    let s = setup();
    for (const at of [0, 0, 0, 1, 1]) if (canLayer(s, at)) s = changeSection(s, s.sections[at].id, (x) => ({ ...x, layers: [...x.layers, newLayer()] }));
    expect(s.sections.map((x) => x.layers.length)).toEqual([3, 2, 1]);
    expect([soundCount(s), canLayer(s, 1), canDivide(s, 2)]).toEqual([6, false, false]);
  });

  it('an organ brings an even touch, unless the player chose one', () => {
    expect(withSound(createLayer('a', WURLY), ORGAN)).toEqual({ sound: ORGAN, curve: 'organ' });
    expect(withSound({ ...createLayer('a', WURLY), curve: 'hard' }, ORGAN)).toEqual({ sound: ORGAN });
  });
});

describe('saving', () => {
  it('comes back as it was', () => {
    const store = memory();
    const setups = [setup(), divide(setup({ name: 'Four' }), 2)];
    saveSetups(store, { setups, chosen: setups[1].id });
    expect(loadSetups(store)).toEqual({ setups, chosen: setups[1].id });
  });

  it('starts with a setup when there is nothing, or nothing readable', () => {
    for (const stored of [null, '{', '[]', '{"setups":[{"sections":[]}, 3]}']) {
      const store = memory();
      if (stored) store.set('keys.multisplit', stored);
      const { setups, chosen } = loadSetups(store);
      expect([setups.length, setups[0].id === chosen]).toEqual([1, true]);
    }
  });

  it('repairs split points, octaves and too many sounds', () => {
    const layers = Array.from({ length: 5 }, () => createLayer('x', WURLY));
    const s = sanitizeSetup({ name: 'Odd', splits: [70, 50], sections: [{ octave: 9, layers }, { layers }, { layers: [{ sound: 'gone' }] }, {}, {}] })!;
    expect(s.sections).toHaveLength(MAX_SECTIONS);
    expect(s.sections.map((x) => x.layers.length)).toEqual([3, 1, 1, 1]);
    expect(s.sections[0].octave).toBe(0);
    expect(s.splits).toHaveLength(3);
    expect(s.splits).toEqual([...s.splits].sort((a, b) => a - b));
    expect(sanitizeSetup({ sections: [{ layers }, { layers }], splits: [60] })!.splits).toEqual([60]);
  });
});

describe('playing', () => {
  it('each section plays its own sound in its own octave, with the piano itself silent', async () => {
    const { piano, play, sounding, down, up } = await connected();
    expect(await play(setup())).toBe(true);
    expect(piano.localControl).toBe(false);
    await down(47, 48, 71, 72);
    expect(sounding()).toEqual([`${BASS}:47`, `${WURLY}:48`, `${WURLY}:71`, `${STRINGS}:60`].sort());
    await up(47, 48, 71, 72);
    expect([sounding(), [...piano.panelNotes], piano.violations]).toEqual([[], [], []]);
  });

  it('the section octave moves all its layers, on top of their own', async () => {
    const { play, sounding, down } = await connected();
    let s = setup();
    s = changeSection(s, s.sections[1].id, (x) => ({ ...x, octave: 1, layers: [...x.layers, { ...createLayer('p', PIANO), octave: -2 }] }));
    await play(s);
    await down(60);
    expect(sounding()).toEqual([`${WURLY}:72`, `${PIANO}:48`].sort());
  });

  it('a split point and an octave can move under a held key', async () => {
    const { play, sounding, down, up } = await connected();
    const s = setup();
    await play(s);
    await down(50);
    await play(changeSection(moveSplit(s, 0, 55), s.sections[0].id, (x) => ({ ...x, octave: 1 })));
    await down(52);
    expect(sounding()).toEqual([`${WURLY}:50`, `${BASS}:64`].sort());
    await up(50, 52);
    expect(sounding()).toEqual([]);
  });

  it('another setup leaves the held chord alone until it is let go', async () => {
    const { play, sounding, down, up, pedal } = await connected();
    await play(setup());
    await down(60);
    await play(divide(setup(), 1));
    await down(62);
    expect(sounding()).toEqual([`${WURLY}:60`, `${PIANO}:62`].sort());
    await up(60, 62);
    await pedal(true);
    await pedal(false);
    expect(sounding()).toEqual([]);
  });

  it('volume changes at once, and a layer can ignore the pedal', async () => {
    const { piano, play, pedal } = await connected();
    let s = setup();
    await play(s);
    await pedal(true);
    expect(piano.gsSustain.size).toBe(3);
    const [bass] = s.sections[0].layers;
    s = changeLayer(changeLayer(s, bass.id, { pedal: false }), bass.id, { volume: 40 });
    const sent = piano.received.length;
    await play(s);
    expect(piano.gsControls.get('2:7')).toBe(40);
    expect(piano.received.length - sent).toBeLessThan(6); // only what changed
    expect([...piano.gsSustain].map((c) => piano.gsSounds.get(c)).sort()).toEqual([WURLY, STRINGS].sort());
  });

  it('never uses channel 1, where the piano has its own sound, or 10, and stays within six channels', async () => {
    const { piano, play } = await connected();
    let s = divide(setup(), 1);
    for (const at of [0, 1]) s = changeSection(s, s.sections[at].id, (x) => ({ ...x, layers: [...x.layers, newLayer()] }));
    await play(s);
    await play(changeLayer(s, s.sections[0].layers[0].id, { sound: ORGAN }));
    expect([...piano.gsSounds.keys()].sort((a, b) => a - b)).toEqual([2, 3, 4, 5, 6, 7, 11, 12, 13, 14, 15, 16]);
  });
});

describe('giving the keys back', () => {
  it('stops every note, and the piano has its own split again', async () => {
    const { piano, player, play, sounding, down } = await connected();
    piano.panelSet('keyboardMode', 1);
    await tick(10);
    await play(setup());
    expect(piano.get('keyboardMode')).toBe(0);
    await down(40, 60);
    player.stop();
    await tick(500);
    expect([sounding(), piano.localControl, piano.get('keyboardMode'), player.playing]).toEqual([[], true, 1, false]);
  });

  it('Panic and a tone button end it, and a link that comes back does not restart it', async () => {
    const { app, link, piano, player, play } = await connected();
    await play(setup());
    app.panic();
    await tick(500);
    expect([player.playing, player.active, piano.localControl]).toEqual([false, false, true]);
    await play(setup());
    piano.panelSet('tone', { category: 1, index: 0 });
    await tick(500);
    expect([player.playing, piano.localControl]).toEqual([false, true]);
    link.drop();
    await tick(4000);
    expect([app.rig.session.snapshot.status, player.playing]).toEqual(['ready', false]);
  });

  it('goes on after a lost link, with nothing left hanging', async () => {
    const { link, piano, player, play, sounding, down } = await connected();
    await play(setup());
    await down(60);
    link.drop();
    await tick(10);
    expect(player.playing).toBe(false);
    await tick(4000);
    expect([player.playing, piano.localControl, sounding()]).toEqual([true, false, []]);
  });

  it('lets go in the background, and goes on when Keys is back', async () => {
    const { app, piano, player, play } = await connected();
    await play(setup());
    app.leave();
    await tick(100);
    expect([player.playing, piano.localControl]).toEqual([false, true]);
    app.returned();
    player.resume();
    await tick(1000);
    expect([player.playing, piano.localControl]).toEqual([true, false]);
  });

  it('stopping while it still prepares never takes the keys', async () => {
    const { piano, player } = await connected();
    void player.play(setup());
    player.stop();
    await tick(1000);
    expect([player.playing, piano.localControl]).toEqual([false, true]);
  });

  it('a preset takes over, and the presets keep their own state', async () => {
    const { app, piano, player, play } = await connected();
    const transpose = app.globals.sharedTranspose;
    await play(setup());
    player.stop();
    app.stage.setPlayable(true);
    app.stage.play('grand-piano');
    await tick(1500);
    expect([player.playing, piano.localControl, app.stage.soundStatus(), app.globals.sharedTranspose]).toEqual([false, true, { kind: 'applied' }, transpose]);
  });
});

describe('as a preset', () => {
  /** A bank with a plain preset, the multi-split and an ordinary split, with the multi-split up. */
  const onStage = async (s = setup()) => {
    const all = await connected();
    const { library, stage } = all.app;
    const plain = library.addToBank('Plain', { ambience: 1 })!;
    const multi = library.addToBank('Multi', {}, multiSetup(s))!;
    const split = library.addToBank('Split', {}, { ...multiSetup(s), multi: undefined, split: 60, left: [createLayer('a', ORGAN)], right: [createLayer('b', PIANO)] })!;
    stage.show(library.setlists[0].id);
    stage.setPlayable(true);
    const up = async (id: string) => { stage.play(id); await tick(1500); };
    await up(multi.id);
    return { ...all, library, stage, plain, multi, split, choose: up };
  };

  it('plays every section with its own sound and octave', async () => {
    const { stage, piano, down, up, sounding } = await onStage();
    expect(stage.soundStatus().kind).toBe('applied');
    await down(47, 48, 71, 72);
    expect(sounding()).toEqual([`${BASS}:47`, `${WURLY}:48`, `${WURLY}:71`, `${STRINGS}:60`].sort());
    await up(47, 48, 71, 72);
    expect(sounding()).toEqual([]);
    expect(piano.violations).toEqual([]);
  });

  it('the keyboard transpose moves the notes, never the split points', async () => {
    const { app, down, sounding } = await onStage();
    app.globals.setTranspose(3);
    await tick(1500);
    await down(47, 48);
    expect(sounding()).toEqual([`${BASS}:50`, `${WURLY}:51`].sort());
  });

  it('a held chord keeps its sound when a split point moves, and when another preset takes over', async () => {
    const { stage, multi, split, choose, down, up, sounding } = await onStage();
    await down(50);
    stage.tweak({ expanded: { ...multi.expanded!, multi: moveSplit(multi.expanded!.multi!, 0, 55) } });
    await tick(200);
    expect(sounding()).toEqual([`${WURLY}:50`]);
    await down(51);
    expect(sounding()).toEqual([`${BASS}:51`, `${WURLY}:50`].sort());
    await choose(split.id);
    expect(sounding()).toEqual([`${BASS}:51`, `${WURLY}:50`].sort());
    await down(40);
    expect(sounding()).toContain(`${ORGAN}:40`);
    await up(40, 50, 51);
    expect(sounding()).toEqual([]);
  });

  it('back to a panel preset gives the keys back', async () => {
    const { plain, piano, choose } = await onStage();
    expect(piano.localControl).toBe(false);
    await choose(plain.id);
    expect(piano.localControl).toBe(true);
  });

  it('saved over the preset that is up, it plays once the presets are back on screen', async () => {
    const { stage, library, plain, choose, piano, down, sounding } = await onStage();
    await choose(plain.id);
    stage.setPlayable(false); // on the Multi-split page
    library.update(plain.id, { values: {}, expanded: multiSetup(setup()) });
    await tick(1500);
    expect(piano.localControl).toBe(true);
    stage.setPlayable(true);
    await tick(1500);
    expect([piano.localControl, stage.soundStatus().kind]).toEqual([false, 'applied']);
    await down(47);
    expect(sounding()).toEqual([`${BASS}:47`]);
  });

  it('survives saving, loading and syncing', async () => {
    const { library, multi } = await onStage();
    const copy = parseLibrary(JSON.parse(JSON.stringify(library.library)));
    expect(copy.presets.find((p) => p.id === multi.id)!.expanded).toEqual(multi.expanded);
    const none = syncable(emptyLibrary());
    expect(merge3(none, none, syncable(copy)).presets.find((p) => p.id === multi.id)!.expanded).toEqual(multi.expanded);
    // Saved twice, also after a reload, it is the same preset.
    library.applySynced(copy);
    expect(library.findSame({}, multiSetup(setup()))?.id).toBe(multi.id);
  });

  it('the format before it still opens, and damaged sections are repaired', () => {
    expect([4, 5].map((schema) => parseLibrary({ ...emptyLibrary(), schema }).schema)).toEqual([6, 6]);
    let n = 0;
    const id = () => `n${++n}`;
    const fixed = sanitizeExpanded({ split: 60, left: [createLayer('a', PIANO)], multi: { sections: [{ layers: [{ sound: 'nope' }], octave: 9 }, {}], splits: ['x'] } }, id)!;
    expect([fixed.split, fixed.left, fixed.right]).toEqual([null, [], []]);
    expect(zonesOf(fixed).map((z) => z.layers.map((l) => [l.sound, l.octave]))).toEqual([[[PIANO, 0]], [[PIANO, 0]]]);
    expect(fixed.multi!.splits).toEqual([65]);
    expect(sanitizeExpanded({ multi: { sections: [] } }, id)).not.toHaveProperty('multi');
  });

  it('is described by all its sounds', () => {
    const now = { values: {}, expanded: multiSetup(setup()) };
    expect(summarize(now)).toMatch(/^Split: .+ \| Wurly 200 \| .+/);
    const other = { values: {}, expanded: multiSetup(setup()) };
    expect(otherSounds(now, other)).toBe(false);
    expect(otherSounds(now, { values: {}, expanded: multiSetup(removeSection(setup(), 0)) })).toBe(true);
  });
});
