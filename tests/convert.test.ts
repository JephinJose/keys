import { describe, expect, it } from 'vitest';
import { brighten, pianoIdeas, toHidden, twinOf, withPiano } from '../src/presets/convert';
import { createLayer, createSetup, findSound } from '../src/presets/expanded';
import { MODE, createPreset } from '../src/presets/preset';
import { ALL_TONES, toneName } from '../src/protocol/tones';

const GP = (index: number) => ({ category: 0, index });

describe('from built-in to hidden sounds', () => {
  it('every built-in sound has a hidden one to stand in for it', () => {
    for (const tone of ALL_TONES) expect(findSound(twinOf(tone)), toneName(tone)).toBeDefined();
  });
  it('keeps split, dual, octaves, ambience and brilliance', () => {
    const split = toHidden({ keyboardMode: MODE.split, tone: GP(1), splitLeftTone: { category: 2, index: 18 }, splitPoint: 60, splitLeftShift: 1, ambience: 4, brilliance: -1 });
    expect(split).toMatchObject({ split: 60, brightness: -20, left: [{ sound: '33/0/67', octave: 1, reverb: 80 }], right: [{ sound: '1/16/67', octave: 0 }] });
    const dual = toHidden({ keyboardMode: MODE.dual, tone: GP(0), dualTone2: { category: 2, index: 3 }, dualTone2Shift: -1 });
    expect(dual).toMatchObject({ split: null, right: [{ sound: '1/0/68' }, { octave: -1, curve: 'organ' }] });
    expect(dual).not.toHaveProperty('brightness');
  });
});

describe('a brighter or mellower piano', () => {
  const own = createPreset('p', { tone: GP(0), brilliance: 1 });
  it('offers the next ones in that direction', () => {
    expect(pianoIdeas(own, 'brighter').map((i) => i.name)).toEqual(['Bright Upright', 'Bright Piano', 'Rock Piano', 'Bright Forte']);
    expect(pianoIdeas(own, 'brighter').map((i) => i.tone)).toEqual([null, GP(2), null, null]);
    expect(pianoIdeas(own, 'mellower').map((i) => i.name)).toEqual(['Ballad Piano', 'Mellow Piano', 'Mellow Upright']);
    expect(pianoIdeas(createPreset('o', { tone: { category: 2, index: 3 } }), 'brighter')).toEqual([]);
    expect(pianoIdeas(createPreset('e', {}), 'brighter')).toEqual([]);
  });
  it('moves there at its natural brightness', () => {
    const [upright, bright] = pianoIdeas(own, 'brighter');
    expect(withPiano(own, bright)).toMatchObject({ values: { tone: GP(2), brilliance: 0 }, expanded: null });
    const hidden = withPiano(own, upright).expanded!;
    expect(hidden).toMatchObject({ right: [{ sound: '1/1/66' }] });
    expect(hidden.brightness).toBeUndefined();
    const layered = createPreset('l', {}, 0, { ...createSetup([createLayer('a', '1/0/68'), createLayer('b', '50/0/71')]), brightness: 50 });
    const ideas = pianoIdeas(layered, 'brighter');
    expect(ideas.every((i) => i.tone === null)).toBe(true);
    expect(withPiano(layered, ideas[0]).expanded!.right.map((l) => l.sound)).toEqual(['1/1/66', '50/0/71']);
  });
  it('brightness stops at its ends and disappears at 0', () => {
    const setup = createSetup([]);
    expect(brighten(setup, 80).brightness).toBe(50);
    expect(brighten({ ...setup, brightness: 10 }, -10)).toEqual(setup);
  });
});
