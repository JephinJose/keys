import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { KeysApp } from '../src/app';
import { multiSplitPlayer } from '../src/multisplit/player';
import { changeLayer, divide, loadSetups, saveSetups, sectionName, soundCount, type MultiSetup, type Sections } from '../src/multisplit/setup';
import { STARTERS, TOUCH_TONES, addLevel, createTouch, followsTouch, movePoint, removeLevel, touchSection } from '../src/multisplit/touch';
import { HARDEST, POINT_GAP, SOFTEST, createLayer, multiSetup, sanitizeSections, touchGain, velocityFor, type Touch } from '../src/presets/expanded';
import { CC } from '../src/protocol/channel';
import { LibraryStore } from '../src/store/libraryStore';
import type { DemoTransport } from '../src/transport/demo';
import { summarize } from '../src/ui/labels';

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
const [GRAND, STRINGS, BRASS, BASS] = ['1/0/68', '50/0/71', '62/121/0', '33/0/67'];
const ALL = Array.from({ length: 127 }, (_, i) => i + 1);
const touch = (patch: Partial<Touch> = {}): Touch => ({ points: [50, 90], blend: 30, add: false, ...patch });

describe('levels of touch', () => {
  it('soft, medium and hard are each heard alone, and blend without a dip', () => {
    const at = (v: number) => [0, 1, 2].map((level) => touchGain(touch(), level, v));
    expect([at(20), at(70), at(120)]).toEqual([[1, 0, 0], [0, 1, 0], [0, 0, 1]].map((r) => r.map((g) => expect.closeTo(g, 5))));
    for (const v of ALL) expect(at(v).reduce((sum, g) => sum + g * g, 0)).toBeCloseTo(1, 5);
  });

  it('keeps every level heard with the widest blend and the closest points', () => {
    const close = touch({ points: [SOFTEST, SOFTEST + POINT_GAP], blend: 60 });
    for (const level of [0, 1, 2]) expect(Math.max(...ALL.map((v) => touchGain(close, level, v)))).toBeCloseTo(1, 5);
    const far = touch({ points: [HARDEST - POINT_GAP, HARDEST], blend: 60 });
    expect(touchGain(far, 2, 127)).toBeCloseTo(1, 5);
  });

  it('without a blend it switches at the point itself', () => {
    const hard = touch({ points: [64], blend: 0 });
    expect([63, 64].map((v) => [touchGain(hard, 0, v), touchGain(hard, 1, v)].map(Math.round))).toEqual([[1, 0], [0, 1]]);
  });

  it('adds instead of changing when asked', () => {
    expect([0, 1, 2].map((level) => touchGain(touch({ add: true }), level, 127))).toEqual([1, 1, 1]);
    expect(touchGain(touch({ add: true }), 1, 20)).toBe(0);
  });

  it('a level plays with the strike it got, softer in a fade, or not at all', () => {
    const layer = createLayer('a', GRAND);
    expect(velocityFor(layer, 100)).toBe(100);
    expect(velocityFor(layer, 120, touch(), 2)).toBe(120);
    expect(velocityFor(layer, 20, touch(), 2)).toBeNull();
    // Half the power each at the point: about 3 dB down, which is 84% of the velocity.
    expect([0, 1].map((level) => velocityFor(layer, 50, touch(), level))).toEqual([42, 42]);
  });

  it('points stay apart and inside the keyboard\'s range', () => {
    expect(movePoint(touch(), 0, 200).points).toEqual([80, 90]);
    expect(movePoint(touch(), 0, -5).points).toEqual([SOFTEST, 90]);
    expect(movePoint(touch(), 1, 200).points).toEqual([50, HARDEST]);
  });

  it('adding and removing levels always leaves one point fewer than levels', () => {
    let section = touchSection();
    for (const count of [2, 3]) {
      section = addLevel(section);
      expect([section.layers.length, section.touch!.points.length]).toEqual([count, count - 1]);
      expect(sanitizeSections({ sections: [section], splits: [] }, () => 'x')).toEqual({ sections: [section], splits: [] });
    }
    expect(removeLevel(section, 0).touch!.points).toEqual(section.touch!.points.slice(1));
    expect(removeLevel(section, 2).touch!.points).toEqual(section.touch!.points.slice(0, 1));
    const one = removeLevel(removeLevel(section, 1), 0);
    expect([one.touch!.points, removeLevel(one, 0) === one]).toEqual([[], true]);
    const high = touchSection([createLayer('a', GRAND), createLayer('b', GRAND)], { points: [HARDEST] });
    expect(sanitizeSections({ sections: [addLevel(high, 'c')], splits: [] }, () => 'x')!.sections[0]).toEqual(addLevel(high, 'c'));
  });

  it('every starting point is sound as it is, and fits the six channels', () => {
    for (const { make } of STARTERS) {
      const setup = make();
      expect(sanitizeSections(setup, () => 'x')).toEqual(setup);
      expect([followsTouch(setup), soundCount(setup) <= 6]).toEqual([true, true]);
    }
  });

  it('repairs damaged points, and saves apart from the multi-splits', () => {
    const [layers, broken] = [[createLayer('a', GRAND), createLayer('b', BRASS)], { points: ['x', 3], blend: 999 }];
    expect(sanitizeSections({ sections: [{ id: 's', layers, touch: broken }] }, () => 'x')!.sections[0].touch).toEqual({ points: [70], blend: 24, add: false });
    const store = memory();
    const library = loadSetups(store, TOUCH_TONES);
    saveSetups(store, { ...library, setups: [{ ...library.setups[0], name: 'Mine' }] }, TOUCH_TONES);
    expect(loadSetups(store, TOUCH_TONES).setups[0].name).toBe('Mine');
    expect(loadSetups(store).setups[0].name).toBe('Multi-split 1');
  });

  it('is named by its sounds, each once', () => {
    expect(sectionName(STARTERS[0].make().sections[0])).toBe('Concert Piano(GP1)');
    expect(summarize({ values: {}, expanded: multiSetup(STARTERS[0].make()) })).toBe('Concert Piano(GP1), by touch');
    expect(summarize({ values: {}, expanded: multiSetup(STARTERS[3].make()) })).toMatch(/^Split: .+ \| Concert Piano\(GP1\)$/);
  });
});

/** Strings, with brass from 84, and bass below middle C's octave. */
const setup = (): Sections => ({
  sections: [touchSection([createLayer('bass', BASS)]), touchSection([createLayer('s', STRINGS), createLayer('b', BRASS)], { points: [84], blend: 0 })],
  splits: [48],
});
const connected = async () => {
  const library = new LibraryStore({ load: async () => ({ current: null, versions: [] }), save: async () => {} }, memory());
  await library.load();
  const app = new KeysApp('demo', memory(), library);
  void app.connect('demo');
  await tick(1500);
  const { piano } = app.rig.transport as DemoTransport;
  const sounding = () => [...piano.gsNotes].map((k) => {
    const [channel, note] = k.split(':').map(Number);
    return `${piano.gsSounds.get(channel)}:${note}`;
  }).sort();
  const strike = async (note: number, velocity: number) => { piano.keyDown(note, velocity); await tick(10); };
  const up = async (...notes: number[]) => { notes.forEach((n) => piano.keyUp(n)); await tick(10); };
  /** The brightness each channel in use has, by sound. */
  const cutoffs = () => [...piano.gsSounds].map(([c, sound]) => `${sound}=${piano.gsControls.get(`${c}:${CC.cutoff}`)}`);
  return { app, piano, library, sounding, strike, up, cutoffs };
};

describe.each(['the page under Utilities', 'a preset'])('played by %s', (who) => {
  const start = async (s = setup()) => {
    const all = await connected();
    if (who === 'a preset') {
      const preset = all.library.addToBank('Touch', {}, multiSetup(s))!;
      all.app.stage.show(all.library.setlists[0].id);
      all.app.stage.setPlayable(true);
      all.app.stage.play(preset.id);
      await tick(1500);
      return { ...all, change: async (next: Sections) => { all.app.stage.tweak({ expanded: multiSetup(next) }); await tick(200); } };
    }
    const player = multiSplitPlayer(all.app);
    const play = async (next: Sections) => { void player.play({ id: 'x', name: 'x', ...next } as MultiSetup); await tick(1000); };
    await play(s);
    return { ...all, change: play };
  };

  it('the strike picks the sound, in its own section only', async () => {
    const { strike, up, sounding, piano } = await start();
    await strike(60, 40);
    await strike(64, 110);
    await strike(40, 120);
    expect(sounding()).toEqual([`${BASS}:40`, `${BRASS}:64`, `${STRINGS}:60`].sort());
    await up(40, 60, 64);
    expect(sounding()).toEqual([]);
    expect(piano.violations).toEqual([]);
  });

  it('a held key keeps its sound when its point moves, and still lets go', async () => {
    const { strike, up, sounding, change } = await start();
    const s = setup();
    await strike(60, 70);
    await change({ ...s, sections: [s.sections[0], { ...s.sections[1], touch: { ...s.sections[1].touch!, points: [60] } }] });
    expect(sounding()).toEqual([`${STRINGS}:60`]);
    await strike(62, 70);
    expect(sounding()).toEqual([`${BRASS}:62`, `${STRINGS}:60`].sort());
    await up(60, 62);
    expect(sounding()).toEqual([]);
  });

  it('each level has its own brightness, heard at once when changed', async () => {
    const s = changeLayer(setup(), 'b', { brightness: 20 });
    const { cutoffs, change } = await start(s);
    expect(cutoffs()).toContain(`${BRASS}=84`);
    expect(cutoffs()).toContain(`${STRINGS}=64`);
    await change(changeLayer(s, 'b', { brightness: -30 }));
    expect(cutoffs()).toContain(`${BRASS}=34`);
  });
});

it('a section split off in a touch tone can follow the touch as well', () => {
  const two = divide(createTouch('x'), 0, touchSection());
  expect(two.sections.map((s) => s.touch?.points.length)).toEqual([2, 0]);
});
