import { expect, type Page } from '@playwright/test';
import { pads, button, lit, nav, newSound, noSidewaysScroll, pad, startDemo, test, toMain, editChosen, deletePreset, closeSounds, keep } from './helpers';

const transpose = (page: Page) => page.getByRole('group', { name: 'Transpose' }).locator('output');
const toLab = async (page: Page) => {
  await keep(page);
  await nav(page, 'Settings');
  await button(page, 'Open Lab').click();
};
async function starters(page: Page) {
  await startDemo(page);
  await button(page, 'Add starter sounds').click();
}

test('every sound in one list, and the USB ones are grey without a cable', async ({ page }) => {
  await page.goto('/');
  await nav(page, 'Tone');
  await button(page, 'Organ').click();
  await expect(button(page, 'Jazz Organ 1 Built in')).toBeEnabled();
  await expect(button(page, /^Full Stops/)).toBeDisabled();
  await button(page, 'Jazz Organ 1 Built in').click();
  await expect(button(page, 'Split Dual')).toBeDisabled();
  await startDemo(page);
  await nav(page, 'Tone');
  await button(page, 'Organ').click();
  await expect(button(page, /^Full Stops/)).toBeEnabled();
});

test('the keys that are down light up, in the colour of their side', async ({ page }, info) => {
  await startDemo(page);
  await newSound(page, 'Grand Piano 2');
  await button(page, 'Split').click();
  await toLab(page);
  await button(page, 'Hold a chord').click();
  await toMain(page);
  await lit(page, 'Grand Piano 2');
  await expect(page.locator('.keyboard .right[data-down]')).toHaveCount(3);
  await expect(page.locator('.keyboard .left[data-down]')).toHaveCount(1);
  await page.screenshot({ path: info.outputPath('keys.png') });
});

test('transpose stays when the preset changes, unless a preset has its own', async ({ page }) => {
  await starters(page);
  await pad(page, 'E-Piano 1').click();
  await button(page, 'Transpose up').click();
  await button(page, 'Transpose up').click();
  const shared = '+2';
  await expect(transpose(page)).toHaveText(shared);
  await pad(page, 'Jazz Organ 1').click();
  await lit(page, 'Jazz Organ 1');
  await expect(transpose(page)).toHaveText(shared);
  await pad(page, 'E-Piano 1').click();
  await lit(page, 'E-Piano 1');
  await expect(transpose(page)).toHaveText(shared);
});

test('volume and transpose are on the playing screens', async ({ page }) => {
  await starters(page);
  await pad(page, 'E-Piano 1').click();
  await page.getByLabel('Volume', { exact: true }).fill('35');
  await expect(page.getByLabel('Volume', { exact: true })).toHaveValue('35');
  await button(page, 'Transpose up').click();
  await expect(page.getByText('✓ Playing')).toBeVisible(); // a built-in sound is moved by the app
  await button(page, 'Transpose down').click();
  await expect(page.getByText('✓ On piano')).toBeVisible();
});

test('effects at a tap, then kept or dropped', async ({ page }, info) => {
  await starters(page);
  // The piano's own organ takes no effect: it would have to become another sound.
  await pad(page, 'Jazz Organ 1').click();
  await expect(page.getByRole('group', { name: 'Effects' })).toBeHidden();
  await newSound(page, 'Full Stops', true);
  await toMain(page);
  await pad(page, 'Full Stops').click();
  await lit(page, 'Full Stops');
  const effects = page.getByRole('group', { name: 'Effects' });
  // A hidden organ starts with the rotary speaker: its speed is a tap away.
  await expect(effects.getByRole('button', { name: 'Rotary', exact: true })).toHaveAttribute('aria-pressed', 'true');
  await button(page, 'Rotary: slow').click();
  await expect(button(page, 'Rotary: fast')).toBeVisible();
  await effects.getByRole('button', { name: 'Tremolo', exact: true }).click();
  await expect(page.getByText('✓ Playing')).toBeVisible();
  await page.screenshot({ path: info.outputPath('effects.png') });
  await noSidewaysScroll(page);
  await page.locator('.display').getByRole('button', { name: 'Undo', exact: true }).click();
  await expect(page.getByText('✓ Playing')).toBeVisible();
  await effects.getByRole('button', { name: 'Phaser', exact: true }).click();
  await page.locator('.display').getByRole('button', { name: 'Save', exact: true }).click();
  await page.locator('.pad.fixed').click(); // another sound, then back
  await expect(page.locator('.pad.fixed')).toHaveAttribute('aria-pressed', 'true');
  await pad(page, 'Full Stops').click();
  await expect(effects.getByRole('button', { name: 'Phaser', exact: true })).toHaveAttribute('aria-pressed', 'true');
  await effects.getByRole('button', { name: 'No effect', exact: true }).click();
  await expect(page.getByText('✓ Playing')).toBeVisible();
});

test('past the end of brilliance come brighter pianos', async ({ page }, info) => {
  await starters(page);
  await pad(page, 'Grand Piano 2').click();
  await lit(page, 'Grand Piano 2');
  await button(page, 'Brilliance up').click();
  const ideas = page.getByRole('dialog', { name: 'A brighter piano' });
  await expect(ideas).toBeVisible();
  await page.screenshot({ path: info.outputPath('brighter.png') });
  await ideas.getByRole('button', { name: 'Rock Piano' }).click();
  await expect(ideas).toBeHidden();
  await expect(page.getByText('✓ Playing')).toBeVisible();
  await expect(page.locator('.hand.right')).toHaveText('Rock Piano');
});

test('two sounds on the right with another on the left', async ({ page }, info) => {
  await starters(page);
  await pad(page, 'E-Piano 1').click();
  await editChosen(page);
  await button(page, 'Split Dual').click();
  await expect(page.getByText('✓ Playing')).toBeVisible();
  await expect(page.locator('.layer-strip')).toHaveCount(3);
  await closeSounds(page);
  for (let i = 0; i < 4; i++) await button(page, 'Low up').click();
  await page.screenshot({ path: info.outputPath('editor.png'), fullPage: true });
  await noSidewaysScroll(page);
  await keep(page);
  await page.reload();
  await toMain(page);
  await page.locator('.pad').nth(2).click(); // renamed after its new sound
  await editChosen(page);
  await closeSounds(page);
  await expect(page.getByRole('group', { name: 'Low' })).toContainText('+4');
});

test('lying down, every control fits without scrolling', async ({ page }, info) => {
  test.skip(info.project.name === 'iphone-portrait');
  // The notch and the home bar of an iPhone take their share.
  const cdp = await page.context().newCDPSession(page);
  if (info.project.name === 'iphone-landscape') {
    await cdp.send('Emulation.setSafeAreaInsetsOverride', { insets: { left: 59, right: 59, bottom: 21 } });
  }
  await startDemo(page);
  await newSound(page, 'Full Stops', true);
  await toMain(page);
  await expect(button(page, 'Rotary: slow')).toBeVisible();
  const area = (await page.locator('.controls').boundingBox())!;
  for (const b of await page.locator('.controls button, .controls .volume').all()) {
    const box = (await b.boundingBox())!;
    expect(box.y + box.height, await b.innerText()).toBeLessThanOrEqual(area.y + area.height + 0.5);
  }
  const keys = (await page.locator('.home .keyboard').boundingBox())!;
  expect(keys.y).toBeGreaterThanOrEqual(area.y + area.height);
  expect(keys.y + keys.height).toBeLessThanOrEqual(page.viewportSize()!.height);
});

test('Home is on every screen, also while choosing a sound', async ({ page }) => {
  await starters(page);
  const home = page.locator('.home');
  for (const place of ['Tone', 'Presets', 'Record', 'Utilities', 'Songs', 'Settings'] as const) {
    await nav(page, place);
    await nav(page, 'Home');
    await expect(home).toBeVisible();
  }
  await pad(page, 'E-Piano 1').click();
  await editChosen(page);
  await page.locator('.layer-name').first().click();
  await nav(page, 'Home');
  await expect(home).toBeVisible();

  await nav(page, 'Home');
  await expect(home).toBeVisible();
});

test('the Presets page: play, favourite, edit and come back', async ({ page }, info) => {
  await starters(page);
  await nav(page, 'Presets');
  await pad(page, 'Jazz Organ 1').click();
  await lit(page, 'Jazz Organ 1');
  await page.screenshot({ path: info.outputPath('presets.png') });
  await noSidewaysScroll(page);
  await button(page, 'Edit Jazz Organ 1').click();
  await deletePreset(page);
  await expect(pad(page, 'Jazz Organ 1')).toBeHidden();
  await button(page, 'Undo').click();
  await expect(pad(page, 'Jazz Organ 1')).toBeVisible();
  await button(page, 'Edit Grand Piano 2').click();
  await nav(page, 'Presets');
  await expect(page.locator('.presets')).toBeVisible();
});

test('a bank: name it, fill six slots, take one out, play from it', async ({ page }) => {
  await page.goto('/');
  await toMain(page);
  await button(page, 'Add starter sounds').click();
  await nav(page, 'Presets');
  await button(page, 'New bank').click();
  await page.getByLabel('Bank name').fill('Wedding');
  await button(page, 'Done').click();
  await expect(page.locator('.banknav .bank-name')).toHaveText('Wedding');
  await button(page, 'Add a preset to this bank').first().click();
  // The presets of the other banks, bank by bank.
  await expect(page.getByRole('dialog').getByRole('region', { name: 'Bank 1' })).toBeVisible();
  for (const name of ['Grand Piano 2', 'E-Piano 1', 'E-Piano 2', 'Jazz Organ 1', 'Jazz Organ 2']) {
    await page.getByRole('dialog').getByRole('region', { name: 'Bank 1' }).getByRole('button', { name }).click();
  }
  await expect(page.getByRole('dialog')).toHaveCount(0); // closes once the bank is full
  await expect(pads(page)).toHaveCount(5); // and the Grand Piano, always first
  await pad(page, 'E-Piano 1').click();
  await expect(pad(page, 'E-Piano 1')).toHaveAttribute('aria-pressed', 'true');
  const box = (await pad(page, 'Jazz Organ 2').boundingBox())!;
  await page.mouse.move(box.x + 20, box.y + 20);
  await page.mouse.down();
  await page.waitForTimeout(800);
  await page.mouse.up();
  await expect(pads(page)).toHaveCount(4); // out of this bank; still in Bank 1
});

test('after 30 s without playing the screen goes black, and a touch only wakes it', async ({ page }) => {
  await page.clock.install();
  await page.goto('/');
  await toMain(page);
  await page.clock.fastForward(20_000);
  await expect(page.locator('.sleep')).toHaveCount(0);
  await page.clock.fastForward(12_000);
  await expect(page.locator('.sleep')).toBeVisible();
  await page.mouse.click(400, 200);
  await expect(page.locator('.sleep')).toHaveCount(0);
  await expect(page.locator('.home')).toBeVisible();
});

test('the tap after waking still works, as on iOS where the black screen gets no click', async ({ page }) => {
  await page.clock.install();
  await page.goto('/');
  await toMain(page);
  await page.clock.fastForward(32_000);
  await expect(page.locator('.sleep')).toBeVisible();
  // iOS fires no click for a tap on a plain element: only the pointer events reach the page.
  await page.locator('.sleep').dispatchEvent('pointerdown');
  await expect(page.locator('.sleep')).toHaveCount(0);
  await nav(page, 'Settings');
  await expect(page.locator('main.settings')).toBeVisible();
});

test('coming back with a chosen file wakes the screen', async ({ page }) => {
  await page.clock.install();
  await page.goto('/');
  await toMain(page);
  await nav(page, 'Songs');
  await button(page, 'Add a song').click();
  await page.clock.fastForward(32_000);
  await expect(page.locator('.sleep')).toBeVisible();
  await page.getByLabel('File for song 1', { exact: true }).setInputFiles({ name: 'notes.mp3', mimeType: 'audio/mpeg', buffer: Buffer.from('not a song') });
  await expect(page.locator('.sleep')).toHaveCount(0);
});

test('recording shows in the top bar until stopped', async ({ page }) => {
  await starters(page);
  await nav(page, 'Record');
  await page.locator('.deck-buttons').getByRole('button', { name: 'Record', exact: true }).click();
  await expect(page.getByRole('status', { name: 'Recording' })).toBeVisible();
  await nav(page, 'Home');
  await expect(page.getByRole('status', { name: 'Recording' })).toBeVisible();
  await nav(page, 'Record');
  await button(page, 'Stop recording').click();
  await expect(page.getByRole('status', { name: 'Recording' })).toBeHidden();
});

test('the Record page shows the keys, pedal and chord', async ({ page }) => {
  await starters(page);
  await nav(page, 'Record');
  await expect(page.locator('.record .keyboard')).toBeVisible();
  await expect(page.getByRole('status', { name: 'Chord' })).toBeVisible();
  await expect(page.getByRole('status', { name: /Sustain pedal/ })).toBeVisible();
});

test('a set shows a still icon and gets its own folder', async ({ page }) => {
  await starters(page);
  await nav(page, 'Record');
  await button(page, 'Record set').click();
  await expect(page.getByRole('status', { name: 'Recording a set' })).toBeVisible();
  await expect(page.locator('.record-crumb h2')).toBeVisible(); // the new set opens at once
  await button(page, 'Stop set').click();
  await expect(page.getByRole('status', { name: 'Recording a set' })).toBeHidden();
});

test('a playing take has a playhead with times, and can be paused and moved along', async ({ page }) => {
  await page.addInitScript(() => {
    if (localStorage.getItem('keys.recordings')) return;
    const events = Array.from({ length: 40 }, (_, i) => [i * 1500, 0x90, 60 + (i % 12), 70]);
    localStorage.setItem('keys.recordings', JSON.stringify([{ id: 'a', name: 'Evening practice', at: Date.now(), ms: 62_000, events }]));
  });
  await starters(page);
  await nav(page, 'Record');
  await page.getByRole('button', { name: 'Play', exact: true }).click();
  const head = page.getByRole('slider', { name: 'Playhead' });
  await expect(head).toBeVisible();
  await button(page, 'Pause').click();
  await head.focus();
  await head.press('End');
  await expect(page.locator('.scrub-times')).toContainText('1:02');
  await head.press('Home');
  await expect(page.locator('.scrub-times')).toContainText('−1:02');
  await button(page, 'Forward 15 seconds').click();
  await expect(page.locator('.scrub-times')).toContainText('0:15');
  await page.mouse.move(0, 0);
  await page.locator('li.take').screenshot({ path: 'test-results/scrubber.png' });
  await button(page, 'Done').click();
  await expect(head).toBeHidden();
});

test('without a piano, a take plays on this device', async ({ page }) => {
  await page.addInitScript(() => {
    const events = [[0, 0xb0, 64, 127], [0, 0x90, 60, 80], [0, 0x90, 64, 70], [600, 0x80, 60, 0], [800, 0x90, 67, 90], [1200, 0xb0, 64, 0]];
    localStorage.setItem('keys.recordings', JSON.stringify([{ id: 'a', name: 'Sketch', at: Date.now(), ms: 2000, events }]));
    localStorage.setItem('keys.settings', JSON.stringify({ introSeen: true }));
    // Count the notes Web Audio is asked to play: four overtones each.
    (window as unknown as { started: number }).started = 0;
    const create = AudioContext.prototype.createOscillator;
    AudioContext.prototype.createOscillator = function () {
      (window as unknown as { started: number }).started++;
      return create.call(this);
    };
  });
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto('/');
  await nav(page, 'Record');
  await expect(page.locator('.deck-state')).toHaveText('Not connected');
  await page.getByRole('button', { name: 'Play', exact: true }).click();
  await expect(page.locator('li.take')).toContainText('On this device');
  await expect.poll(() => page.evaluate(() => (window as unknown as { started: number }).started)).toBe(12);
  const down = page.locator('.record .keyboard [data-down]');
  await expect(down).toHaveCount(2); // 64 and 67: 60 was let go
  await expect(down).toHaveCount(0); // at the end, everything is let go
  await button(page, 'Done').click();
  await expect(page.locator('li.take')).not.toContainText('On this device');
  expect(errors).toEqual([]);
});

test('presets sync with the cloud, and Settings lists the cloud versions', async ({ page }) => {
  let saved: { baseRev: number; library: { presets: unknown[] } } | null = null;
  await page.route('**/api/keys/library', (route) => route.request().method() === 'PUT'
    ? (saved = route.request().postDataJSON(), route.fulfill({ json: { rev: 1, changed: true, summary: '8 presets added' } }))
    : route.fulfill({ json: { rev: 0, library: null } }));
  await page.route('**/api/keys/library/history', (route) => route.fulfill({ json: { states: [
    { rev: 2, at: Date.now(), summary: '1 preset changed', presets: 8 },
    { rev: 1, at: Date.now() - 86_400_000, summary: '8 presets added', presets: 8 },
  ] } }));
  await starters(page);
  await nav(page, 'Presets');
  await page.getByRole('button', { name: 'Sync presets' }).click();
  await expect(page.getByRole('status').filter({ hasText: 'Synced. 8 presets added' })).toBeVisible();
  expect(saved!.baseRev).toBe(0);
  expect(saved!.library.presets).toHaveLength(7); // the Grand Piano is built in, never stored
  await page.locator('.presets-top').screenshot({ path: 'test-results/presets-sync.png' });
  await nav(page, 'Settings');
  await expect(page.getByRole('heading', { name: 'Cloud versions' })).toBeVisible();
  await expect(page.getByText('1 preset changed · 8 presets')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Restore' })).toHaveCount(1);
  await expect(page.getByRole('button', { name: /backup/i })).toHaveCount(0);
});
