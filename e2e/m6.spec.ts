import { expect, type Page } from '@playwright/test';
import { button, lit, nav, newSound, noSidewaysScroll, pad, startDemo, test, toMain } from './helpers';

const transpose = (page: Page) => page.getByRole('group', { name: 'Transpose' }).locator('output');
const toLab = async (page: Page) => {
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
  await expect(button(page, /^Split, two on the right/)).toBeDisabled();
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
  await nav(page, 'Stage');
  await expect(page.locator('.stage .keyboard [data-down]')).toHaveCount(4);
  await page.screenshot({ path: info.outputPath('stage-keys.png') });
});

test('transpose stays when the preset changes, unless a preset has its own', async ({ page }) => {
  await starters(page);
  await pad(page, 'Grand Piano 1').click();
  await button(page, 'Transpose up').click();
  await button(page, 'Transpose up').click();
  const shared = '+2';
  await expect(transpose(page)).toHaveText(shared);
  await pad(page, 'Jazz Organ 1').click();
  await lit(page, 'Jazz Organ 1');
  await expect(transpose(page)).toHaveText(shared);
  await button(page, 'Edit').click();
  await page.getByLabel('Only for this preset').check();
  await button(page, 'Transpose down').click();
  await toMain(page);
  await expect(transpose(page)).not.toHaveText(shared);
  await expect(page.getByRole('group', { name: 'Transpose' })).toContainText('this preset');
  await pad(page, 'Grand Piano 1').click();
  await lit(page, 'Grand Piano 1');
  await expect(transpose(page)).toHaveText(shared);
});

test('volume and transpose are on the playing screens', async ({ page }) => {
  await starters(page);
  await pad(page, 'Grand Piano 1').click();
  await page.getByLabel('Volume', { exact: true }).fill('35');
  await nav(page, 'Stage');
  await expect(page.getByLabel('Volume', { exact: true })).toHaveValue('35');
  await button(page, 'Transpose up').click();
  await expect(page.getByText('✓ Playing')).toBeVisible(); // a built-in sound is moved by the app
  await button(page, 'Transpose down').click();
  await expect(page.getByText('✓ On the piano')).toBeVisible();
});

test('effects at a tap, then kept or dropped', async ({ page }, info) => {
  await starters(page);
  await pad(page, 'Jazz Organ 1').click();
  await lit(page, 'Jazz Organ 1');
  const effects = page.getByRole('group', { name: 'Effects' });
  await effects.getByRole('button', { name: 'Rotary', exact: true }).click();
  await expect(page.getByText('✓ Playing')).toBeVisible();
  await button(page, 'Rotary: slow').click();
  await expect(button(page, 'Rotary: fast')).toBeVisible();
  await page.screenshot({ path: info.outputPath('effects.png') });
  await noSidewaysScroll(page);
  await button(page, 'Undo').click();
  await expect(page.getByText('✓ On the piano')).toBeVisible();
  await effects.getByRole('button', { name: 'Phaser', exact: true }).click();
  await button(page, 'Save').click();
  await pad(page, 'Grand Piano 1').click();
  await lit(page, 'Grand Piano 1');
  await pad(page, 'Jazz Organ 1').click();
  await expect(effects.getByRole('button', { name: 'Phaser', exact: true })).toHaveAttribute('aria-pressed', 'true');
  await nav(page, 'Stage');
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
  await pad(page, 'Grand Piano 1').click();
  await button(page, 'Edit').click();
  await button(page, /^Split, two on the right/).click();
  await expect(page.getByText('✓ Playing')).toBeVisible();
  await expect(page.locator('.layer')).toHaveCount(3);
  await page.getByLabel('Tuning', { exact: true }).selectOption('werckmeister');
  await page.getByLabel('In the key of').selectOption({ label: 'D' });
  await page.getByLabel('Low', { exact: true }).fill('4');
  await page.screenshot({ path: info.outputPath('editor.png'), fullPage: true });
  await noSidewaysScroll(page);
  await page.reload();
  await toMain(page);
  await page.locator('.pad').first().click();
  await button(page, 'Edit').click();
  await expect(page.getByLabel('Tuning', { exact: true })).toHaveValue('werckmeister');
  await expect(page.getByLabel('Low', { exact: true })).toHaveValue('4');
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

test('Home is on every screen, also on stage and while choosing a sound', async ({ page }) => {
  await starters(page);
  const home = page.locator('.home');
  for (const place of ['Tone', 'Presets', 'Settings'] as const) {
    await nav(page, place);
    await nav(page, 'Home');
    await expect(home).toBeVisible();
  }
  await pad(page, 'Grand Piano 1').click();
  await button(page, 'Edit').click();
  await button(page, /^Sound/).click();
  await page.getByRole('dialog').getByRole('button', { name: 'Home', exact: true }).click();
  await expect(home).toBeVisible();

  for (const place of ['Home', 'Tone', 'Presets', 'Settings'] as const) {
    await nav(page, 'Stage');
    await expect(page.locator('.stage')).toBeVisible();
    await nav(page, place);
    await expect(page.locator('.stage')).toBeHidden();
  }
  // A reload on stage comes back to Stage, also with a way out.
  await nav(page, 'Stage');
  await page.reload();
  await expect(page.locator('.stage')).toBeVisible();
  await nav(page, 'Home');
  await expect(home).toBeVisible();
});

test('favourites on the Now page: add, switch and remove at a tap', async ({ page }, info) => {
  await starters(page);
  await pad(page, 'Grand Piano 1').click();
  await nav(page, 'Stage');
  const favorites = page.getByRole('group', { name: 'Favourites' });
  const title = page.getByRole('heading', { level: 1 });
  const star = button(page, 'Favourite');
  await star.click();
  await expect(star).toHaveAttribute('aria-pressed', 'true');
  await button(page, 'Next').click();
  await expect(title).toHaveText('Grand Piano 2');
  await star.click();
  await favorites.getByRole('button', { name: 'Grand Piano 1' }).click();
  await expect(title).toHaveText('Grand Piano 1');
  await expect(page.getByText('✓ On the piano')).toBeVisible();
  await expect(favorites.getByRole('button', { name: 'Grand Piano 1' })).toHaveAttribute('aria-pressed', 'true');
  await page.screenshot({ path: info.outputPath('favourites.png') });

  await star.click();
  await expect(favorites.getByRole('button', { name: 'Grand Piano 1' })).toBeHidden();
  await expect(favorites.getByRole('button', { name: 'Grand Piano 2' })).toBeVisible();
});

test('the Presets page: play, favourite, edit and come back', async ({ page }, info) => {
  await starters(page);
  await nav(page, 'Presets');
  await pad(page, 'Jazz Organ 1').click();
  await lit(page, 'Jazz Organ 1');
  const star = button(page, 'Favourite Jazz Organ 1');
  await star.click();
  await expect(star).toHaveAttribute('aria-pressed', 'true');
  await page.screenshot({ path: info.outputPath('presets.png') });
  await noSidewaysScroll(page);
  await button(page, 'Edit Jazz Organ 1').click();
  await button(page, 'Delete').click();
  await expect(pad(page, 'Jazz Organ 1')).toBeHidden();
  await button(page, 'Undo').click();
  await expect(star).toBeVisible();
  await button(page, 'Edit Grand Piano 1').click();
  await button(page, 'Done').click();
  await expect(page.getByRole('heading', { name: 'Presets', level: 1 })).toBeVisible();
});

test('a bank: name it, fill six slots, take one out, play from it', async ({ page }) => {
  await page.goto('/');
  await toMain(page);
  await button(page, 'Add starter sounds').click();
  await button(page, 'New bank').click();
  await page.getByLabel('Bank name').fill('Wedding');
  await button(page, 'Done').click();
  await expect(button(page, 'Wedding')).toHaveAttribute('aria-pressed', 'true');
  await button(page, 'Add a preset to this bank').first().click();
  for (const name of ['Grand Piano 1', 'Grand Piano 2', 'E-Piano 1', 'E-Piano 2', 'Jazz Organ 1', 'Jazz Organ 2']) {
    await page.getByRole('dialog').getByRole('button', { name }).click();
  }
  await expect(page.getByRole('dialog')).toHaveCount(0); // closes once the bank is full
  await expect(page.locator('.bank-slots .pad:not(.add)')).toHaveCount(6);
  await pad(page, 'E-Piano 1').click();
  await expect(pad(page, 'E-Piano 1')).toHaveAttribute('aria-pressed', 'true');
  const box = (await pad(page, 'Jazz Organ 2').boundingBox())!;
  await page.mouse.move(box.x + 20, box.y + 20);
  await page.mouse.down();
  await page.waitForTimeout(800);
  await page.mouse.up();
  await expect(page.locator('.bank-slots .pad:not(.add)')).toHaveCount(5);
  await button(page, 'All').click();
  await expect(button(page, 'All')).toHaveAttribute('aria-pressed', 'true');
  await expect(page.locator('.bank-slots')).toHaveCount(0);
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
