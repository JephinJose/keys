import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { KeysApp } from '../src/app';
import { GS_SOUNDS } from '../src/data/sounds';
import { createLayer, createOrgan, layerNote, sanitizeExpanded, searchSounds, shapeVelocity, soundKey, type ExpandedSetup } from '../src/presets/expanded';
import { fromHex, toHex } from '../src/protocol/bytes';
import { emptyLibrary, parseLibrary } from '../src/store/library';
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
const WURLY = '5/25/64';
const [PAD, ORGAN] = ['Pad', 'Organ'].map((q) => soundKey(searchSounds(q)[0]));
const layer = (sound: string, patch = {}) => ({ ...createLayer(sound + JSON.stringify(patch), sound), ...patch });
const setup = (patch: Partial<ExpandedSetup> = {}): ExpandedSetup =>
  ({ split: null, left: [], right: [layer(WURLY)], reverbType: null, chorusType: null, effect: null, ...patch });

/** Songs: 0 panel, 1 Wurly, 2 split organ | Wurly + pad, 3 panel. */
const gig = async () => {
  const library = new LibraryStore({ load: async () => ({ current: null, versions: [] }), save: async () => {} }, memory());
  await library.load();
  const set = library.addSetlist('Gig');
  const songs = [
    library.add('Panel', { ambience: 1 }),
    library.add('Wurly', {}, setup()),
    library.add('Split', {}, setup({ split: 60, left: [layer(ORGAN)], right: [layer(WURLY), layer(PAD, { octave: 1 })] })),
    library.add('Panel 2', { ambience: 4 }),
  ];
  songs.forEach((p) => library.addToSetlist(set.id, p.id));
  const app = new KeysApp('demo', memory(), library);
  const link = app.rig.transport as DemoTransport;
  void app.connect('demo');
  await tick(1500);
  const { piano } = link;
  /** Sounding notes as "sound:note", whatever the channel. */
  const sounding = () => [...piano.gsNotes].map((k) => {
    const [channel, note] = k.split(':').map(Number);
    return `${piano.gsSounds.get(channel)}:${note}`;
  }).sort();
  const go = async (i: number) => { app.stage.open(set.id, i); await tick(700); };
  const down = async (...notes: number[]) => { notes.forEach((n) => piano.keyDown(n)); await tick(10); };
  const up = async (...notes: number[]) => { notes.forEach((n) => piano.keyUp(n)); await tick(10); };
  const pedal = async (on: boolean) => { piano.pedal(on); await tick(10); };
  return { app, stage: app.stage, link, piano, library, songs, set, sounding, go, down, up, pedal, recaller: app.rig.recaller };
};

describe('layer maths', () => {
  it('shifts notes and drops the ones off the keyboard', () => {
    expect(layerNote(layer(WURLY, { octave: 1, transpose: -2 }), 60)).toBe(70);
    expect(layerNote(layer(WURLY, { octave: 3 }), 100)).toBeNull();
    expect(layerNote(layer(WURLY, { octave: -3 }), 21)).toBeNull();
  });
  it('touch curves stay playable: never silent, never backwards', () => {
    for (const curve of ['linear', 'soft', 'hard'] as const) {
      const all = Array.from({ length: 127 }, (_, i) => shapeVelocity(i + 1, curve));
      expect(all).toEqual([...all].sort((a, b) => a - b));
      expect([Math.min(...all) >= 1, all[126]]).toEqual([true, 127]);
    }
    expect([1, 64, 127].map((v) => shapeVelocity(v, 'organ'))).toEqual([100, 100, 100]);
    expect(shapeVelocity(64, 'linear')).toBe(64);
    expect(shapeVelocity(40, 'soft')).toBeGreaterThan(shapeVelocity(40, 'hard'));
  });
  it('search finds sounds by name and category', () => {
    expect(searchSounds('wurly 200').map((s) => s.name)).toContain('Wurly 200');
    expect(searchSounds('')).toHaveLength(GS_SOUNDS.length);
    expect(new Set(GS_SOUNDS.map(soundKey)).size).toBe(GS_SOUNDS.length);
  });
});

describe('playing hidden sounds', () => {
  it('plays the chosen sound from the keys, with the piano itself silent', async () => {
    const { stage, piano, sounding, go, down, up } = await gig();
    piano.panelSet('keyboardMode', 2);
    piano.panelSet('transpose', 3);
    await tick(10);
    await go(1);
    expect(stage.soundStatus()).toEqual({ kind: 'applied' });
    expect([piano.localControl, piano.get('keyboardMode'), piano.get('transpose')]).toEqual([false, 0, 0]);
    await down(60, 64);
    // The piano itself is at 0 now, so the app does the transposing.
    expect(sounding()).toEqual([`${WURLY}:63`, `${WURLY}:67`]);
    await up(60, 64);
    expect([sounding(), [...piano.panelNotes]]).toEqual([[], []]);
    expect(piano.violations).toEqual([]);
  });

  it('splits and layers', async () => {
    const { sounding, go, down, up } = await gig();
    await go(2);
    await down(59);
    expect(sounding()).toEqual([`${ORGAN}:59`]);
    await up(59);
    await down(60);
    expect(sounding()).toEqual([`${WURLY}:60`, `${PAD}:72`].sort());
    await up(60);
    expect(sounding()).toEqual([]);
  });

  it('a layer can ignore the pedal', async () => {
    const { library, songs, piano, go, pedal } = await gig();
    library.update(songs[1].id, { expanded: setup({ right: [layer(WURLY), layer(PAD, { pedal: false })] }) });
    await go(1);
    await pedal(true);
    expect([...piano.gsSustain].map((c) => piano.gsSounds.get(c))).toEqual([WURLY]);
  });

  it('never selects channel 10', async () => {
    const { library, songs, piano, go } = await gig();
    const six = setup({ split: 60, left: [1, 2, 3].map((v) => layer(ORGAN, { volume: v })), right: [1, 2, 3].map((v) => layer(PAD, { volume: v })) });
    for (const i of [1, 2]) library.update(songs[i].id, { expanded: six });
    await go(1);
    await go(2);
    expect([...piano.gsSounds.keys()].sort((a, b) => a - b)).toEqual([1, 2, 3, 4, 5, 6, 11, 12, 13, 14, 15, 16]);
  });
});

describe('changing presets while playing', () => {
  it('hidden to hidden: the held chord keeps its old sound until it is let go', async () => {
    const { sounding, go, down, up } = await gig();
    await go(1);
    await down(62);
    await go(2);
    expect(sounding()).toEqual([`${WURLY}:62`]);
    await down(48);
    expect(sounding()).toEqual([`${ORGAN}:48`, `${WURLY}:62`].sort());
    await up(62, 48);
    expect(sounding()).toEqual([]);
  });

  it('a held pedal keeps the old sound ringing, then lets both go', async () => {
    const { piano, go, down, up, pedal, sounding } = await gig();
    await go(1);
    await down(62);
    await pedal(true);
    await up(62);
    await go(2);
    expect(piano.gsSustain.size).toBe(4); // one old voice, three new ones
    await pedal(false);
    expect([piano.gsSustain.size, sounding()]).toEqual([0, []]);
  });

  it('three quick changes with a chord down leave nothing behind', async () => {
    const { stage, piano, go, down, up, sounding } = await gig();
    await go(1);
    await down(40, 62);
    for (const i of [2, 1, 2, 1, 2]) {
      stage.goTo(i);
      await tick(7);
    }
    await tick(700);
    expect(stage.soundStatus().kind).toBe('applied');
    await up(40, 62);
    expect([sounding(), piano.localControl]).toEqual([[], false]);
    await down(62);
    expect(sounding()).toContain(`${WURLY}:62`);
  });

  it('normal to hidden waits for the hands, so no panel note hangs', async () => {
    const { stage, piano, go, down, up } = await gig();
    await go(0);
    await down(60);
    stage.goTo(1);
    await tick(1000);
    expect([piano.localControl, stage.soundStatus().kind]).toEqual([true, 'sending']);
    await up(60);
    await tick(300);
    expect([piano.localControl, piano.panelNotes.size, stage.soundStatus().kind]).toEqual([false, 0, 'applied']);
  });

  it('also when a key goes down while the sounds are being prepared', async () => {
    const { stage, piano, go, down, up } = await gig();
    await go(0);
    piano.panelSet('keyboardMode', 1); // needs changing first, which takes a moment
    await tick(10);
    stage.goTo(1);
    await tick(1);
    await down(60);
    await tick(500);
    expect(piano.localControl).toBe(true);
    await up(60);
    await tick(300);
    expect([piano.localControl, piano.panelNotes.size]).toEqual([false, 0]);
  });

  it('but never waits longer than about two seconds', async () => {
    const { stage, piano, go, down } = await gig();
    await go(0);
    await down(60);
    stage.goTo(1);
    await tick(2500);
    expect([piano.localControl, stage.soundStatus().kind]).toEqual([false, 'applied']);
  });

  it('a held pedal does not hold up the switch: it is let go on the piano\'s own sound when it comes up', async () => {
    const { stage, piano, go, down, up, pedal } = await gig();
    await go(0);
    await down(60);
    await pedal(true);
    await up(60);
    stage.goTo(1);
    await tick(300);
    expect([piano.localControl, stage.soundStatus().kind, piano.panelPedal]).toEqual([false, 'applied', true]);
    piano.received.length = 0;
    await pedal(false);
    expect(piano.received.map(toHex)).toContain('B0 40 00');
    expect(piano.panelPedal).toBe(false);
  });

  it('a pedal pressed while hidden sounds play is theirs alone', async () => {
    const { stage, piano, go, pedal } = await gig();
    await go(0);
    stage.goTo(2); // a set of channels without channel 1 once the next preset comes
    await tick(700);
    await go(1);
    piano.received.length = 0;
    await pedal(true);
    await pedal(false);
    expect(piano.received.map(toHex).filter((m) => m.startsWith('B0 40'))).toEqual([]);
  });

  it('hidden to normal silences everything and gives the keys back first', async () => {
    const { stage, piano, go, down, pedal, sounding } = await gig();
    await go(2);
    await down(50, 70);
    await pedal(true);
    piano.received.length = 0;
    stage.goTo(3);
    await tick(700);
    expect(toHex(piano.received[0])).toBe('B0 7A 7F');
    expect([sounding(), piano.gsSustain.size, piano.localControl, piano.get('ambience')]).toEqual([[], 0, true, 4]);
  });
});

describe('changing quickly between normal and hidden presets', () => {
  it.each([5, 20, 40, 60, 90, 130])('ends in single mode without transpose, %i ms after a split preset', async (ms) => {
    const { library, songs, stage, piano, go } = await gig();
    library.update(songs[0].id, { values: { transpose: 3, keyboardMode: 1, tone: { category: 0, index: 1 } } });
    await go(3);
    stage.goTo(0);
    await tick(ms);
    stage.goTo(1);
    await tick(1500);
    expect([piano.get('keyboardMode'), piano.get('transpose'), stage.soundStatus().kind]).toEqual([0, 0, 'applied']);
  });
});

describe('the keys always come back', () => {
  it('when the page is hidden, and hidden sounds resume when it returns', async () => {
    const { app, stage, piano, go, down, sounding } = await gig();
    await go(1);
    await down(60);
    app.leave();
    await tick(20);
    expect([piano.localControl, sounding()]).toEqual([true, []]);
    expect(stage.soundStatus()).toEqual({ kind: 'released' });
    await tick(5000);
    expect(piano.localControl).toBe(true);
    piano.keyUp(60);
    await tick(10);
    app.returned();
    await tick(500);
    expect([piano.localControl, stage.soundStatus().kind]).toEqual([false, 'applied']);
  });

  it.each([1, 5, 20, 60, 100])('when the page is hidden %i ms into the switch', async (ms) => {
    const { app, stage, piano, go } = await gig();
    await go(0);
    stage.goTo(1);
    await tick(ms);
    app.leave();
    await tick(3000);
    expect(piano.localControl).toBe(true);
    app.returned();
    await tick(500);
    expect(stage.soundStatus().kind).toBe('applied');
  });

  it('after panic, and they stay with the piano until asked again', async () => {
    const { app, stage, piano, link, go } = await gig();
    await go(1);
    app.panic();
    await tick(200);
    expect([piano.localControl, stage.soundStatus().kind]).toEqual([true, 'released']);
    link.drop();
    await tick(6000);
    app.leave();
    app.returned();
    await tick(500);
    expect(piano.localControl).toBe(true);
    stage.apply();
    await tick(500);
    expect(piano.localControl).toBe(false);
  });

  it('when leaving the screens where presets are played', async () => {
    const { stage, piano, go } = await gig();
    await go(1);
    stage.setPlayable(true);
    stage.unlock();
    await tick(50);
    expect(piano.localControl).toBe(false); // the main screen plays presets too
    stage.setPlayable(false);
    await tick(50);
    expect(piano.localControl).toBe(true);
    stage.setPlayable(true);
    await tick(500);
    expect([piano.localControl, stage.soundStatus().kind]).toEqual([false, 'applied']);
  });

  it('after a lost link the sound comes back by itself, with nothing left hanging', async () => {
    const { stage, piano, link, go, down, sounding } = await gig();
    await go(1);
    await down(60);
    piano.received.length = 0;
    link.drop();
    await tick(6000);
    expect(toHex(piano.received[0])).toBe('B0 7A 7F'); // first thing after reconnecting
    expect([piano.localControl, stage.soundStatus().kind, sounding()]).toEqual([false, 'applied', []]);
  });

  it('when the piano refuses the settings it needs', async () => {
    const { stage, piano, go } = await gig();
    piano.panelSet('keyboardMode', 1);
    piano.stuck.add('keyboardMode');
    await tick(10);
    await go(1);
    await tick(3000);
    expect([piano.localControl, stage.soundStatus().kind]).toEqual([true, 'failed']);
  });

  it('when the last sound is removed while playing', async () => {
    const { library, songs, recaller, piano, go } = await gig();
    await go(1);
    library.update(songs[1].id, { expanded: setup({ right: [] }) });
    recaller.refresh(library.find(songs[1].id)!);
    await tick(500);
    expect(piano.localControl).toBe(true);
  });
});

describe('editing while playing', () => {
  it('small edits are heard at once, without a restart', async () => {
    const { library, songs, recaller, piano, go } = await gig();
    await go(1);
    piano.received.length = 0;
    library.update(songs[1].id, { expanded: setup({ right: [layer(WURLY, { volume: 70 })], reverbType: 3 }) });
    for (let i = 0; i < 3; i++) recaller.refresh(library.find(songs[1].id)!);
    await tick(100);
    expect(piano.received.map(toHex)).toEqual(['B0 07 46', 'F0 41 10 42 12 40 01 30 03 0C F7']);
  });

  it('a new sound takes over under the fingers, even when choosing quickly', async () => {
    const { library, songs, recaller, piano, go, down, sounding } = await gig();
    await go(1);
    for (const sound of [PAD, WURLY, ORGAN, PAD]) {
      library.update(songs[1].id, { expanded: setup({ right: [layer(sound)] }) });
      recaller.refresh(library.find(songs[1].id)!);
      await tick(3);
    }
    await tick(500);
    await down(60);
    expect([sounding(), piano.localControl]).toEqual([[`${PAD}:60`], false]);
  });
});

describe('the effect', () => {
  const rotary = { type: 'rotary', speed: 'fast' } as const;
  const through = (piano: DemoTransport['piano']) =>
    [...piano.gsSounds].filter(([ch]) => piano.effectOn(ch)).map(([, sound]) => sound).sort();

  it('reaches only the layers that use it', async () => {
    const { library, songs, piano, go } = await gig();
    library.update(songs[1].id, {
      expanded: setup({ effect: rotary, right: [layer(ORGAN, { reverb: 30 }), layer(PAD, { effect: false, reverb: 90 })] }),
    });
    await go(1);
    expect([piano.gsEffect, through(piano)]).toEqual(['0122', [ORGAN]]);
    expect(Object.fromEntries(piano.gsEffectSends)).toEqual({ 400317: 30, 400318: 0, '40031a': 127 });
    expect(piano.violations).toEqual([]);
  });

  it('is gone on the next preset and when the piano has its keys back', async () => {
    const { app, library, songs, piano, go } = await gig();
    library.update(songs[1].id, { expanded: setup({ effect: rotary }) });
    await go(1);
    await go(2);
    expect(through(piano)).toEqual([]);
    await go(1);
    expect(through(piano)).not.toEqual([]);
    app.leave();
    await tick(200);
    expect(piano.gsEffect).toBe('0000');
  });

  it('is sent again after the piano was switched off and on', async () => {
    const { library, songs, piano, link, go } = await gig();
    library.update(songs[1].id, { expanded: setup({ effect: rotary }) });
    await go(1);
    link.drop();
    piano.powerCycle();
    await tick(6000);
    expect(through(piano)).toEqual([WURLY]);
  });

  it('the rotary switch works while playing, and does not change the preset', async () => {
    const { library, songs, piano, go, down, sounding, stage } = await gig();
    library.update(songs[1].id, { expanded: createOrgan('o') });
    await go(1);
    await down(60);
    const speed = () => stage.current!.expanded?.effect?.speed;
    expect(speed()).toBe('slow');
    piano.received.length = 0;
    stage.nextSpeed();
    await tick(100);
    expect(piano.received.map(toHex)).toEqual([expect.stringMatching(/^F0 41 10 42 12 40 4. 23 01 22 00 7F 6E 40/)]);
    expect([speed(), sounding(), stage.soundStatus().kind, stage.tweaked]).toEqual(['fast', ['17/0/69:60'], 'applied', false]);
    expect(library.find(songs[1].id)!.expanded!.effect!.speed).toBe('slow');
    await go(2);
    expect(speed()).toBeUndefined();
  });

  it('a new speed sends one message', async () => {
    const { library, songs, piano, recaller, go } = await gig();
    const one = layer(ORGAN);
    library.update(songs[1].id, { expanded: setup({ effect: rotary, right: [one] }) });
    await go(1);
    piano.received.length = 0;
    library.update(songs[1].id, { expanded: setup({ effect: { type: 'rotary', speed: 'slow' }, right: [one] }) });
    recaller.refresh(library.find(songs[1].id)!);
    await tick(100);
    expect(piano.received.map(toHex)).toEqual([expect.stringMatching(/^F0 41 10 42 12 40 4. 23 01 22 00 7F 14 40/)]);
  });

  it('does not slow down presets without one', async () => {
    const { piano, go } = await gig();
    await go(1);
    piano.received.length = 0;
    await go(2);
    expect(piano.received.filter((m) => m[0] === 0xf0 && m[3] === 0x42)).toEqual([]);
  });

  it('damaged settings fall back', () => {
    const clean = (effect: unknown) => sanitizeExpanded({ right: [], effect }, () => 'x')!.effect;
    expect([clean({ type: 'laser' }), clean('x'), clean({ type: 'rotary', speed: 'medium' })])
      .toEqual([null, null, { type: 'rotary', speed: 'slow' }]);
  });
});

describe('the trigger key', () => {
  it('steps without being heard on hidden sounds', async () => {
    const { app, stage, piano, go, down, up } = await gig();
    app.settings.set({ trigger: { type: 'note', note: 108 } });
    await go(1);
    piano.received.length = 0;
    await down(108);
    await up(108);
    await tick(700);
    expect(stage.index).toBe(2);
    expect(piano.received.filter((m) => (m[0] & 0xf0) === 0x90)).toEqual([]);
  });
  it('the soft pedal too', async () => {
    const { app, stage, piano, go } = await gig();
    app.settings.set({ trigger: { type: 'soft-pedal' } });
    await go(1);
    piano.received.length = 0;
    piano.onSend(fromHex('B0 43 7F'));
    await tick(700);
    expect(stage.index).toBe(2);
    expect(piano.received.filter((m) => (m[0] & 0xf0) === 0xb0 && m[1] === 67 && m[2] > 0)).toEqual([]);
  });
});

describe('storage', () => {
  it('cleans up damaged setups', () => {
    let n = 0;
    const clean = sanitizeExpanded({
      split: 200, reverbType: 9, chorusType: 2,
      left: 'x', right: [{ sound: 'nope' }, null, { sound: WURLY, volume: 999, octave: 1, curve: 'wild' }],
    }, () => `n${++n}`);
    expect(clean).toEqual({
      split: null, reverbType: null, chorusType: 2, effect: null, left: [],
      right: [{ ...createLayer('n1', WURLY), octave: 1 }],
    });
    expect(sanitizeExpanded(undefined, () => '')).toBeNull();
  });
  it('survives a round trip, and version 2 libraries upgrade', async () => {
    const { library, songs } = await gig();
    library.toggleFavoriteSound(PAD);
    const copy = parseLibrary(JSON.parse(JSON.stringify(library.library)));
    expect(copy.presets.find((p) => p.id === songs[2].id)!.expanded).toEqual(songs[2].expanded);
    expect(copy.favoriteSounds).toEqual([PAD]);
    const { favoriteSounds: _, ...old } = { ...emptyLibrary(), schema: 2, presets: [{ id: 'a', name: 'Old', values: { ambience: 1 } }] };
    expect(parseLibrary(old)).toMatchObject({ schema: 6, favoriteSounds: [], presets: [{ id: 'a', expanded: null }] });
  });
  it('summarises in plain words', async () => {
    const { songs } = await gig();
    expect(summarize(songs[1])).toBe('Wurly 200');
    expect(summarize(songs[2])).toMatch(/^Split: .+ \| Wurly 200 \+ .+/);
  });
});

describe('a very bad gig', () => {
  it.each(Array.from({ length: 40 }, (_, i) => i + 1))('random playing, changes and failures, run %i', async (seed) => {
    const { app, stage, piano, link, set, pedal, sounding, library, songs } = await gig();
    library.update(songs[2].id, { expanded: { ...songs[2].expanded!, effect: { type: 'rotary', speed: 'slow' } } });
    let a = seed * 7919;
    const random = (n: number) => ((a = (Math.imul(a, 1103515245) + 12345) >>> 0) >>> 8) % n;
    piano.options.latencyMs = [1, 1 + random(30)];
    stage.open(set.id, 1);
    const held = new Set<number>();
    let [quiet, heard] = [0, 0];
    for (let i = 0; i < 250; i++) {
      const note = 36 + random(48);
      if (i % 12 === 11 && app.rig.session.snapshot.status === 'ready') {
        // Hands and feet up: whatever happened before, it must be quiet now.
        held.forEach((n) => piano.keyUp(n));
        held.clear();
        await pedal(false);
        await tick(100);
        if (app.rig.session.snapshot.status === 'ready') {
          expect([i, sounding(), [...piano.gsSustain]]).toEqual([i, [], []]);
          quiet++;
        }
      }
      if (piano.gsNotes.size > 0) heard++;
      switch (random(16)) {
        case 0: case 1: stage.goTo(random(4)); break;
        case 2: piano.pedal(random(2) === 0); break;
        case 3: if (random(5) === 0) link.drop(); break;
        case 4: if (random(5) === 0) app.panic(); break;
        case 5: if (random(3) === 0) app.leave(); break;
        case 6: case 7: app.returned(); break;
        default:
          if (held.has(note) || held.size > 5) {
            const n = held.has(note) ? note : [...held][0];
            held.delete(n);
            piano.keyUp(n);
          } else {
            held.add(note);
            piano.keyDown(note);
          }
      }
      await tick(random(120));
      // Local Control is never off while the app believes the piano has its keys.
      if (app.hidden) {
        await tick(60);
        if (app.rig.session.snapshot.status === 'ready') expect(piano.localControl).toBe(true);
      }
    }
    expect(Math.min(quiet, heard)).toBeGreaterThan(2); // the run really tested something
    app.returned();
    await tick(8000);
    held.forEach((n) => piano.keyUp(n));
    await pedal(false);
    await tick(200);
    expect([sounding(), [...piano.gsSustain]]).toEqual([[], []]);
    // Whatever happened, the app and the piano agree on who has the keys.
    expect(piano.localControl).toBe(!app.rig.guard.active);
    stage.goTo(1);
    stage.apply();
    await tick(3000);
    expect(stage.soundStatus().kind).toBe('applied');
    stage.setPlayable(true);
    stage.unlock();
    stage.setPlayable(false);
    await tick(200);
    expect(piano.localControl).toBe(true);
    expect(piano.violations).toEqual([]);
  });
});
