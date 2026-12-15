import { readFileSync } from 'node:fs';
import { expect, type Page } from '@playwright/test';
import { button, lit, nav, newEmpty, newSound, noSidewaysScroll, openDemoLab, pad, pads, pill, test, toMain, closeSounds } from './helpers';

async function capture(page: Page, name: string) {
  await toMain(page);
  await nav(page, 'Presets');
  await button(page, /^Save what's on the piano now/).click();
  await closeSounds(page);
  await page.getByLabel('Name', { exact: true }).fill(name);
  await toMain(page);
  await lit(page, name);
}
async function demoControl(page: Page, name: string) {
  await toMain(page);
  await nav(page, 'Settings');
  await button(page, 'Open Lab').click();
  await button(page, name).click();
}

test('capture, change the piano, recall, and find it after a reload', async ({ page }, info) => {
  await page.goto('/');
  await openDemoLab(page);
  await capture(page, 'Opening song');
  await demoControl(page, 'Change tone');
  await toMain(page);
  await pad(page, 'Opening song').click();
  await lit(page, 'Opening song');
  await page.screenshot({ path: info.outputPath('presets.png'), fullPage: true });

  await demoControl(page, 'Change tone');
  await toMain(page);
  await expect(page.getByText('Changed on the piano: tone')).toBeVisible();

  await page.reload();
  await toMain(page);
  await expect(pads(page)).toHaveCount(1);
  await expect(pad(page, 'Opening song')).toBeVisible();
});

test('a setting the piano refuses is named', async ({ page }, info) => {
  await page.goto('/');
  await openDemoLab(page);
  await capture(page, 'Verse');
  await demoControl(page, 'Change ambience');
  await button(page, 'Refuse ambience').click();
  await toMain(page);
  await pad(page, 'Verse').click();
  await expect(page.getByText('Partly applied. Not changed: ambience')).toBeVisible();
  await page.screenshot({ path: info.outputPath('partial.png'), fullPage: true });
});

test('editor: every change is heard at once, and saved', async ({ page }, info) => {
  await page.goto('/');
  await openDemoLab(page);
  await newEmpty(page, 'Split song');
  await expect(page.getByRole('group', { name: 'Ambience' })).toContainText('As is');
  await button(page, 'Split').click();
  await expect(button(page, /^Second sound/)).toBeHidden();
  await button(page, /^Right hand/).click();
  await expect(page.locator('.layer-strip.right .layer-name')).toHaveAttribute('aria-pressed', 'true');
  await page.getByRole('dialog').getByRole('button', { name: 'Grand Piano 2 Built in' }).click();
  await page.screenshot({ path: info.outputPath('tones.png') });
  await page.getByRole('group', { name: 'Show' }).getByRole('button', { name: 'Settings', exact: true }).click();
  await button(page, 'Split point down').click();
  for (let i = 0; i < 3; i++) await button(page, 'Transpose down').click();
  await page.getByText('More settings').click();
  await page.getByLabel('Volume for this preset').fill('150');
  await expect(page.getByText('Use 0 to 100. Still saved as leave as is.')).toBeVisible();
  await page.getByLabel('Volume for this preset').fill('70');
  await page.getByLabel('Tuning', { exact: true }).fill('441,5');
  await expect(page.getByText('✓ Playing')).toBeVisible();
  await page.getByText('Colour, key and notes').click();
  await button(page, 'blue').click();
  await page.getByLabel('Song key').fill('E♭');
  await noSidewaysScroll(page);
  await page.screenshot({ path: info.outputPath('editor.png'), fullPage: true });
  await page.waitForTimeout(900); // half-typed numbers are sent after a pause
  await expect(page.getByText('✓ Playing')).toBeVisible();

  await toMain(page);
  await nav(page, 'Settings');
  await button(page, 'Open Lab').click();
  await button(page, 'Live state').click();
  await expect(page.getByTestId('masterVolume')).toHaveText('70');
  await expect(page.getByTestId('transpose')).toHaveText('-3');

  await page.reload();
  await toMain(page);
  await expect(pad(page, 'Split song')).toContainText('Split: Acoustic Bass | Grand Piano 2');
  await pad(page, 'Split song').click();
  await button(page, 'Edit').click();
  await expect(page.getByRole('group', { name: 'Split point' })).toContainText('F3');
  await page.getByText('More settings').click();
  await expect(page.getByLabel('Tuning')).toHaveValue('441.5');
});

test('a preset keeps the name of its sound until you name it', async ({ page }) => {
  await page.goto('/');
  await toMain(page);
  await button(page, 'Add piano').click();
  await button(page, 'Grand Piano 1 Built in').click();
  await closeSounds(page);
  const name = page.getByLabel('Name', { exact: true });
  await expect(name).toHaveValue('Grand Piano 1');
  const choose = async (tone: string) => {
    await page.locator('.layer-name').first().click();
    await page.getByLabel('Search sounds').fill(tone);
    await button(page, `${tone} Built in`).click();
    await page.getByRole('group', { name: 'Show' }).getByRole('button', { name: 'Settings', exact: true }).click();
  };
  await choose('E-Piano 2');
  await expect(name).toHaveValue('E-Piano 2');
  await name.fill('My tune');
  await choose('Grand Piano 3');
  await expect(name).toHaveValue('My tune');
});

test('the main screen: piano and organ pads, one tap each', async ({ page }, info) => {
  // Every pad in one bank: this is about the presets, not the paging.
  await page.setViewportSize({ width: 1180, height: 820 });
  await page.goto('/');
  await openDemoLab(page);
  await toMain(page);
  await button(page, 'Add starter sounds').click();
  await expect(page.getByRole('region', { name: 'Piano' }).locator('.pad:not(.add)')).toHaveCount(4);
  await expect(page.getByRole('region', { name: 'Organ' }).locator('.pad:not(.add)')).toHaveCount(4);
  await pad(page, 'Church Organ 1').click();
  await lit(page, 'Church Organ 1');
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Church Organ 1');
  await pad(page, 'E-Piano 1').click();
  await lit(page, 'E-Piano 1');
  await expect(page.locator('.pad[data-light="on"]')).toHaveCount(1);
  await page.keyboard.press('ArrowRight');
  await lit(page, 'E-Piano 2');

  await newSound(page, 'Full Stops', true);
  await toMain(page);
  await lit(page, 'Full Stops');
  await button(page, 'Rotary: slow').click();
  await expect(button(page, 'Rotary: fast')).toBeVisible();
  await page.screenshot({ path: info.outputPath('main.png') });
  await noSidewaysScroll(page);
  const size = page.viewportSize()!;
  for (const b of await page.locator('.nav button').all()) {
    const box = (await b.boundingBox())!;
    expect(box.height).toBeGreaterThanOrEqual(64);
    expect(box.y + box.height).toBeLessThanOrEqual(size.height);
  }
  const area = (await page.locator('.home-pads').boundingBox())!;
  expect(area.height, 'room for pads').toBeGreaterThan(260);

  await nav(page, 'Presets');
  await button(page, 'Change the order').click();
  await button(page, 'Move Church Organ 1 up').click();
  await toMain(page);
  await expect(page.getByRole('region', { name: 'Organ' }).locator('.pad strong')).toHaveText(
    ['Jazz Organ 1', 'Church Organ 1', 'Jazz Organ 2', 'Church Organ 2', 'Full Stops']);
});

test('a change made on the piano can be kept', async ({ page }) => {
  await page.goto('/');
  await openDemoLab(page);
  await capture(page, 'Verse');
  await demoControl(page, 'Change ambience');
  await toMain(page);
  await expect(page.getByText('Changed on the piano: ambience')).toBeVisible();
  await button(page, 'Save the change').click();
  await lit(page, 'Verse');
  await button(page, 'Undo').click();
  await expect(page.getByText('Changed on the piano: ambience')).toBeVisible();
});

test('duplicate, delete, undo and older versions', async ({ page }) => {
  // Every pad in one bank: this is about the presets, not the paging.
  await page.setViewportSize({ width: 1180, height: 820 });
  await page.goto('/');
  await newEmpty(page, 'Keep me');
  await button(page, 'Duplicate').click();
  await expect(pads(page)).toHaveCount(2);
  await pad(page, 'Keep me copy').click();
  await button(page, 'Edit').click();
  await button(page, 'Delete').click();
  await expect(pads(page)).toHaveCount(1);
  await button(page, 'Undo').click();
  await expect(pads(page)).toHaveCount(2);
  await pad(page, 'Keep me copy').click();
  await button(page, 'Edit').click();
  await button(page, 'Delete').click();
  await nav(page, 'Settings');
  await expect(page.getByText(/Before deleting Keep me copy/).first()).toBeVisible();
  await button(page, 'Restore').first().click();
  await toMain(page);
  await expect(pads(page)).toHaveCount(2);
  await noSidewaysScroll(page);
});

test('export a backup and import it on a clean device', async ({ page, browser, baseURL }, info) => {
  await page.goto('/');
  await newEmpty(page, 'Travels well');
  await toMain(page);
  await nav(page, 'Settings');
  const [download] = await Promise.all([page.waitForEvent('download'), button(page, 'Export backup').click()]);
  expect(download.suggestedFilename()).toMatch(/^keys-backup-\d{4}-\d\d-\d\d\.json$/);
  const file = info.outputPath('backup.json');
  await download.saveAs(file);
  expect(JSON.parse(readFileSync(file, 'utf8'))).toMatchObject({ app: 'keys', schema: 4 });

  const other = await (await browser.newContext()).newPage();
  await other.goto(baseURL!);
  await toMain(other);
  await nav(other, 'Settings');
  await other.getByLabel('Import backup').setInputFiles(file);
  await button(other, 'Add to my presets').click();
  await expect(other.getByText('1 preset added, 0 updated, 0 already up to date.')).toBeVisible();
  await toMain(other);
  await expect(pads(other)).toContainText('Travels well');
  await nav(other, 'Settings');
  await other.getByLabel('Import backup').setInputFiles({ name: 'photo.json', mimeType: 'application/json', buffer: Buffer.from('nope') });
  await button(other, 'Add to my presets').click();
  await expect(other.getByText('This file is not a Keys backup.')).toBeVisible();
});

test('presets can be used offline', async ({ page, context }) => {
  await page.goto('/');
  await page.evaluate(async () => void (await navigator.serviceWorker.ready));
  await context.setOffline(true);
  await page.reload();
  await openDemoLab(page);
  await capture(page, 'Basement venue');
  await pad(page, 'Basement venue').click();
  await lit(page, 'Basement venue');
  await expect(pill(page)).toHaveText('Ready (demo)');
});
