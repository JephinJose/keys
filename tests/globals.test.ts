import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { KeysApp } from '../src/app';
import { createLayer, createOrgan, createSetup, sanitizeExpanded, type ExpandedSetup } from '../src/presets/expanded';
import { TEMPERAMENTS, TEMPERAMENT_NAMES, centsFor } from '../src/presets/temperament';
import type { PresetValues } from '../src/presets/preset';
import { scaleTuning } from '../src/protocol/gs';
import { toHex } from '../src/protocol/bytes';
import { parseRoland } from '../src/protocol/sysex';
import { parseLibrary } from '../src/store/library';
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
const PIANO = '1/0/68';
const DRUMS = '33/120/0';
const hidden = (patch: Partial<ExpandedSetup> = {}, sound = PIANO): ExpandedSetup => ({ ...createSetup([createLayer('a', sound)]), ...patch });

const start = async (...songs: [name: string, values: PresetValues, expanded?: ExpandedSetup][]) => {
  const library = new LibraryStore({ load: async () => ({ current: null, versions: [] }), save: async () => {} }, memory());
  await library.load();
  const presets = songs.map(([name, values, expanded]) => library.add(name, values, expanded));
  const app = new KeysApp('demo', memory(), library);
  app.stage.setPlayable(true);
  const link = app.rig.transport as DemoTransport;
  const { piano } = link;
  const connect = async () => { void app.connect('demo'); await tick(1500); };
  const play = async (i: number) => { app.stage.play(presets[i].id); await tick(700); };
  const notes = () => [...piano.gsNotes].map((k) => Number(k.split(':')[1])).sort((a, b) => a - b);
  /** Which note sounds for a key. Asked of an FP-30 that ignores a transpose from an app, as the real one does. */
  const pitch = async (key: number) => {
    piano.keyDown(key);
    await tick(20);
    const sounding = piano.localControl ? [key] : notes();
    piano.keyUp(key);
    await tick(20);
    return sounding[0];
  };
  return { app, stage: app.stage, globals: app.globals, library, presets, link, piano, connect, play, notes, pitch };
};
const TONE = { tone: { category: 0, index: 1 } };

describe('transpose belongs to the keyboard', () => {
  it('starts with what the piano has, and stays when presets change', async () => {
    const { globals, piano, connect, play, stage, pitch } = await start(['A', TONE], ['B', { ambience: 1 }]);
    piano.panelSet('transpose', 2);
    await connect();
    expect(globals.transpose).toBe(2);
    await play(0);
    await play(1);
    expect([await pitch(60), stage.soundStatus().kind]).toEqual([62, 'applied']);
  });

  it('follows the buttons of the piano, also the reset to 0 it does not announce', async () => {
    const { globals, piano, connect, play } = await start(['A', TONE]);
    await connect();
    await play(0);
    piano.panelSet('transpose', -3);
    await tick(50);
    expect(globals.transpose).toBe(-3);
    piano.panelSet('transpose', 0);
    await tick(6000);
    expect(globals.transpose).toBe(0);
  });

  it('a transpose saved in a preset is ignored: the keyboard decides', async () => {
    const { globals, connect, play, pitch } = await start(['A', TONE], ['Own', { ...TONE, transpose: 4 }]);
    await connect();
    globals.setTranspose(1);
    await tick(1000);
    expect(await pitch(60)).toBe(61);
    await play(1);
    expect([await pitch(60), globals.transpose]).toEqual([61, 1]);
    await play(0);
    expect([await pitch(60), globals.transpose]).toEqual([61, 1]);
  });

  it('quick taps end on the last value', async () => {
    const { globals, connect, play, stage, pitch } = await start(['A', TONE]);
    await connect();
    for (const prepare of [async () => {}, () => play(0)]) {
      await prepare();
      for (const v of [1, 2, 3, 2, -1]) { globals.setTranspose(v); await tick(15); }
      await tick(1500);
      expect([await pitch(60), globals.transpose]).toEqual([59, -1]);
    }
    expect(stage.soundStatus().kind).toBe('applied');
    globals.setTranspose(99);
    expect(globals.transpose).toBe(5);
  });

  it('works for the sounds of a piano that ignores the command', async () => {
    const { app, globals, piano, connect, play, pitch, stage } = await start(['A', { ...TONE, ambience: 3 }]);
    piano.stuck.add('transpose');
    await connect();
    await play(0);
    expect([piano.localControl, await pitch(60)]).toEqual([true, 60]);
    globals.setTranspose(3);
    await tick(1000);
    expect([await pitch(60), stage.soundStatus().kind]).toEqual([63, 'applied']);
    // The twin of the sound, with the tone controls still working on it.
    expect(app.rig.player.playing).toBe(true);
    stage.tweak({ values: { brilliance: 1 } });
    await tick(500);
    expect([await pitch(60), stage.soundStatus().kind]).toEqual([63, 'applied']);
    // Volume is the keyboard's too.
    for (const masterVolume of [40, 70, 40]) { globals.set('masterVolume', masterVolume); await tick(5); }
    await tick(500);
    expect(piano.get('masterVolume')).toBe(40);
    // At 0 the piano plays itself again, with everything set.
    globals.setTranspose(0);
    await tick(1000);
    expect([piano.localControl, piano.get('tone'), piano.get('brilliance'), piano.get('ambience'), stage.soundStatus().kind])
      .toEqual([true, TONE.tone, 1, 3, 'applied']);
    expect(await pitch(60)).toBe(60);
  });

  it('stays after a visit to a screen where nothing is played', async () => {
    const { globals, piano, connect, play, pitch, stage } = await start(['A', TONE]);
    piano.stuck.add('transpose');
    await connect();
    await play(0);
    globals.setTranspose(2);
    await tick(1000);
    stage.setPlayable(false);
    await tick(8000);
    expect(piano.localControl).toBe(true);
    stage.setPlayable(true);
    await tick(1000);
    expect([globals.transpose, await pitch(60)]).toEqual([2, 62]);
  });

  it("moves the piano's own sound when no preset was chosen, and puts it back", async () => {
    const { app, globals, piano, connect, pitch } = await start(['A', TONE]);
    piano.stuck.add('transpose');
    piano.panelSet('keyboardMode', 2);
    await connect();
    globals.setTranspose(2);
    await tick(1500);
    piano.keyDown(60);
    await tick(20);
    expect(piano.gsNotes.size).toBe(2); // both sounds of Dual
    piano.keyUp(60);
    await tick(20);
    expect(await pitch(60)).toBe(62);
    globals.setTranspose(0);
    await tick(1500);
    expect([piano.localControl, piano.get('keyboardMode')]).toEqual([true, 2]);
    globals.setTranspose(2);
    await tick(1500);
    app.panic();
    await tick(6000);
    expect([piano.localControl, globals.transpose]).toEqual([true, 0]);
  });

  it('a split keeps both sides', async () => {
    const { globals, connect, play, pitch } = await start(['S', { ...TONE, keyboardMode: 1, splitPoint: 54, splitLeftTone: { category: 2, index: 18 } }]);
    await connect();
    globals.setTranspose(2);
    await tick(800);
    await play(0);
    expect([await pitch(40), await pitch(60)]).toEqual([42, 62]);
  });

  it('hidden sounds are moved by the app, and a held note still ends', async () => {
    const { globals, piano, connect, play, notes } = await start(['H', {}, hidden()]);
    await connect();
    globals.setTranspose(2);
    await tick(800);
    await play(0);
    expect(piano.get('transpose')).toBe(0);
    piano.keyDown(60);
    await tick(10);
    globals.setTranspose(3);
    piano.keyDown(64);
    await tick(10);
    expect(notes()).toEqual([62, 67]);
    piano.keyUp(60);
    piano.keyUp(64);
    await tick(10);
    expect(notes()).toEqual([]);
  });

  it('the piano gets it back together with its keys', async () => {
    const { app, globals, piano, connect, play } = await start(['H', {}, hidden()]);
    await connect();
    globals.setTranspose(2);
    await tick(800);
    await play(0);
    app.panic();
    await tick(1000);
    expect([piano.localControl, piano.get('transpose'), globals.transpose]).toEqual([true, 2, 2]);
  });

  it('a tone button on the piano ends the hidden sound and plays the tone it chose', async () => {
    const { stage, piano, connect, play, notes } = await start(['H', {}, hidden()]);
    await connect();
    await play(0);
    expect(piano.localControl).toBe(false);
    piano.panelSet('tone', { category: 1, index: 2 });
    await tick(700);
    expect([piano.localControl, stage.selected, stage.throughApp]).toEqual([true, false, false]);
    expect(piano.get('tone')).toEqual({ category: 1, index: 2 });
    piano.keyDown(60);
    await tick(10);
    expect(notes()).toEqual([]); // the piano plays it itself
  });

  it('also when the button picks the tone the piano had before', async () => {
    const { stage, piano, connect, play } = await start(['H', {}, hidden()]);
    await connect();
    const before = piano.get('tone');
    await play(0);
    piano.panelSet('tone', before);
    await tick(700);
    expect([piano.localControl, stage.selected, piano.get('tone')]).toEqual([true, false, before]);
  });

  it('transposed, the tone a button chose is played by the app, still transposed', async () => {
    const { stage, globals, piano, connect, play, pitch } = await start(['H', {}, hidden()]);
    await connect();
    globals.setTranspose(2);
    await tick(800);
    await play(0);
    piano.panelSet('tone', { category: 1, index: 0 });
    await tick(700);
    expect([stage.selected, stage.throughApp, piano.get('tone')]).toEqual([false, true, { category: 1, index: 0 }]);
    expect(await pitch(60)).toBe(62);
  });

  it("the app's own reads of the tone do not count as a button", async () => {
    const { app, stage, piano, connect, play } = await start(['H', {}, hidden()]);
    await connect();
    await play(0);
    const read = app.rig.session.readParam('tone');
    await tick(700);
    expect(await read).toEqual(piano.get('tone'));
    expect([piano.localControl, stage.selected]).toEqual([false, true]);
  });

  it('the speakers setting follows FUNCTION and the highest F or F sharp', async () => {
    const { app, piano, connect } = await start();
    await connect();
    expect(app.rig.session.state.values.speakerMode).toBe(1);
    piano.panelSet('speakerMode', 0);
    await tick(50);
    expect(app.rig.session.state.values.speakerMode).toBe(0);
  });

  it('switching the piano off and on does not change the key of the song', async () => {
    const { globals, piano, link, connect, play } = await start(['A', TONE]);
    await connect();
    globals.setTranspose(3);
    await tick(800);
    await play(0);
    link.drop();
    piano.powerCycle();
    await tick(6000);
    expect(globals.transpose).toBe(3);
  });

  it('does not move drum kits', async () => {
    const { globals, piano, connect, play, notes } = await start(['D', {}, hidden({}, DRUMS)]);
    await connect();
    globals.setTranspose(2);
    await tick(800);
    await play(0);
    piano.keyDown(36);
    await tick(10);
    expect(notes()).toEqual([36]);
  });

  it('a 0 saved by older versions no longer counts as a choice', () => {
    const { presets } = parseLibrary({ schema: 3, presets: [
      { id: 'a', values: { transpose: 0, ambience: 1 } }, { id: 'b', values: { transpose: 2 } }, { id: 'c' },
    ] });
    expect(presets.map((p) => p.values)).toEqual([{ ambience: 1 }, { transpose: 2 }, {}]);
  });
});

describe('volume', () => {
  it('a slide sends few messages and ends right', async () => {
    const { globals, piano, connect } = await start();
    await connect();
    piano.received.length = 0;
    for (let v = 50; v <= 90; v++) { globals.set('masterVolume', v); await tick(4); }
    expect(globals.value('masterVolume')).toBe(90);
    await tick(1000);
    expect([piano.get('masterVolume'), globals.value('masterVolume')]).toEqual([90, 90]);
    expect(piano.received.length).toBeLessThan(12);
    piano.panelSet('masterVolume', 20);
    await tick(20);
    expect(globals.value('masterVolume')).toBe(20);
  });
});

describe('changes while playing', () => {
  it('are heard, can be kept, undone or dropped', async () => {
    const { stage, piano, library, presets, connect, play } = await start(['A', { ...TONE, brilliance: 0 }], ['B', TONE]);
    await connect();
    await play(0);
    stage.tweak({ values: { brilliance: 1 } });
    await tick(700);
    expect([piano.get('brilliance'), stage.tweaked, stage.soundStatus().kind]).toEqual([1, true, 'applied']);
    expect(library.find(presets[0].id)!.values.brilliance).toBe(0);
    stage.dropTweaks();
    await tick(700);
    expect([piano.get('brilliance'), stage.tweaked]).toEqual([0, false]);
    stage.tweak({ values: { brilliance: -1 } });
    const undo = stage.keep();
    expect([library.find(presets[0].id)!.values.brilliance, stage.tweaked]).toEqual([-1, false]);
    undo();
    await tick(700);
    expect([library.find(presets[0].id)!.values.brilliance, piano.get('brilliance')]).toEqual([0, 0]);
    stage.tweak({ values: { brilliance: 1 } });
    await play(1);
    await play(0);
    expect([piano.get('brilliance'), stage.tweaked]).toEqual([0, false]);
  });

  it('can turn a normal preset into hidden sounds and back', async () => {
    const { stage, piano, connect, play } = await start(['A', TONE]);
    await connect();
    await play(0);
    stage.tweak({ expanded: createOrgan('o') });
    await tick(900);
    expect([piano.localControl, piano.gsEffect, stage.soundStatus().kind]).toEqual([false, '0122', 'applied']);
    stage.dropTweaks();
    await tick(900);
    expect([piano.localControl, piano.gsEffect, stage.soundStatus().kind]).toEqual([true, '0000', 'applied']);
    expect(piano.violations).toEqual([]);
  });
});

describe('the tone buttons go dark while hidden sounds play', () => {
  const DARK = { category: 3, index: 0 };
  const EP = { category: 1, index: 2 };
  const ORGAN = { category: 2, index: 3 };
  /** The player chose E-Piano 3 on the piano before using the app. */
  const ready = async (...songs: Parameters<typeof start>) => {
    const setup = await start(...songs);
    setup.piano.panelSet('tone', EP);
    await setup.connect();
    return setup;
  };

  it('a hidden preset turns the lights off before the app takes the keys', async () => {
    const { piano, play } = await ready(['H', {}, hidden()]);
    await play(0);
    expect([piano.get('tone'), piano.localControl]).toEqual([DARK, false]);
    const dark = piano.received.findIndex((m) => {
      const msg = parseRoland(m);
      return msg?.type === 'dt1' && msg.address === 0x01000207 && msg.data.join() === '3,0,0';
    });
    const keysTaken = piano.received.findIndex((m) => toHex(m) === toHex(Uint8Array.of(0xb0, 122, 0)));
    expect(dark).toBeGreaterThanOrEqual(0);
    expect(dark).toBeLessThan(keysTaken);
  });

  it('a preset that leaves the tone alone brings the player tone back', async () => {
    const { piano, play } = await ready(['H', {}, hidden()], ['Room', { ambience: 1 }]);
    await play(0);
    await play(1);
    expect([piano.get('tone'), piano.localControl]).toEqual([EP, true]);
  });

  it('a preset with its own tone lights that one, also after two hidden presets', async () => {
    const { piano, play } = await ready(['H', {}, hidden()], ['H2', {}, hidden({}, DRUMS)], ['Organ', { tone: ORGAN }]);
    await play(0);
    await play(1);
    expect(piano.get('tone')).toEqual(DARK);
    await play(2);
    expect(piano.get('tone')).toEqual(ORGAN);
  });

  it('panic and leaving the app give the tone back with the keys', async () => {
    const { app, piano, play } = await ready(['H', {}, hidden()]);
    await play(0);
    app.panic();
    await tick(500);
    expect([piano.get('tone'), piano.localControl]).toEqual([EP, true]);
    await play(0);
    expect(piano.get('tone')).toEqual(DARK);
    app.leave();
    await tick(500);
    expect([piano.get('tone'), piano.localControl]).toEqual([EP, true]);
  });

  it('a built-in sound the app transposes keeps its light', async () => {
    const { globals, piano, play } = await ready(['A', TONE]);
    globals.setTranspose(2);
    await tick(800);
    await play(0);
    expect([piano.get('tone'), piano.localControl]).toEqual([TONE.tone, false]);
  });

  it('a dark piano found on connecting gets the first grand back', async () => {
    const { piano, connect } = await start();
    (piano as unknown as { store: (name: string, bytes: number[]) => void }).store('tone', [3, 0, 0]);
    await connect();
    await tick(500);
    expect(piano.get('tone')).toEqual({ category: 0, index: 0 });
  });
});

describe('tone and tuning of hidden sounds', () => {
  const playing = async (setup: ExpandedSetup) => {
    const rig = await start(['H', {}, setup]);
    await rig.connect();
    await rig.play(0);
    expect(rig.piano.violations).toEqual([]);
    return rig;
  };
  const channel = (piano: DemoTransport['piano']) => [...piano.gsSounds.keys()][0];

  it('brightness, attack and release reach the sound, and go back to normal', async () => {
    const { piano, stage } = await playing({ ...hidden({ brightness: 30 }), right: [{ ...createLayer('a', PIANO), release: -10 }] });
    const ch = channel(piano);
    const values = () => [74, 73, 72].map((cc) => piano.gsControls.get(`${ch}:${cc}`));
    expect(values()).toEqual([94, 64, 54]);
    stage.tweak({ expanded: hidden() });
    await tick(100);
    expect(values()).toEqual([64, 64, 64]);
  });

  it('the equalizer takes the free effect place, and leaves with the preset', async () => {
    const { app, piano, stage } = await playing(hidden({ eq: { low: -3, mid: 0, high: 6 } }));
    expect(piano.gsEffect).toBe('0100');
    expect(Object.fromEntries(piano.gsEffectSends)).toMatchObject({ 400304: 12, 400306: 15, 400309: 15, '40030c': 21 });
    stage.tweak({ expanded: hidden({ eq: { low: 5, mid: 0, high: 0 }, effect: { type: 'rotary', speed: 'slow' } }) });
    await tick(500);
    expect(piano.gsEffect).toBe('0122');
    expect(piano.gsEffectSends.get('400310')).toBe(20); // the low gain of the rotary speaker
    app.panic();
    await tick(1000);
    expect([piano.gsEffect, piano.violations]).toEqual(['0000', []]);
  });

  it('a temperament follows the key and the transpose, and the piano is tuned back', async () => {
    const { app, globals, piano } = await playing(hidden({ temperament: { type: 'just', key: 2 } }));
    const ch = channel(piano);
    expect(piano.gsTunings.get(ch)![2]).toBe(0);
    expect(piano.gsTunings.get(ch)![6]).toBe(-14); // the major third of D
    globals.setTranspose(1);
    await tick(200);
    expect(piano.gsTunings.get(ch)![7]).toBe(-14);
    app.panic();
    await tick(1000);
    for (const cents of piano.gsTunings.values()) expect(cents).toEqual(Array(12).fill(0));
  });

  it('tuning tables are usable', () => {
    for (const name of TEMPERAMENT_NAMES) {
      expect(TEMPERAMENTS[name].cents).toHaveLength(12);
      expect(() => scaleTuning([1], centsFor({ type: name, key: 11 }, -6))).not.toThrow();
    }
    expect(toHex(scaleTuning([1, 8, 16], Array(12).fill(0)))).toMatch(/^F0 7E 7F 08 08 02 01 01( 40){12} F7$/);
  });

  it('damaged settings are left out', () => {
    const clean = (extra: object) => sanitizeExpanded({ right: [], ...extra }, () => 'x')!;
    const plain = clean({});
    expect(clean({ brightness: 900, eq: { low: 0, mid: 'x', high: 99 }, temperament: { type: 'toString' }, reverbTime: -4 })).toEqual(plain);
    expect(clean({ temperament: { type: 'meantone', key: 40 }, brightness: -20 })).toMatchObject({ brightness: -20, temperament: { type: 'meantone', key: 0 } });
  });
});
