import { readFileSync } from 'node:fs';
import { expect, type Page } from '@playwright/test';
import { button, noSidewaysScroll, openDemoLab, pill, test } from './helpers';

const presets = (page: Page) => page.locator('.presets li');

async function capture(page: Page, name: string) {
  await button(page, 'Presets').click();
  await button(page, 'Capture from piano').click();
  await page.getByLabel('Name', { exact: true }).fill(name);
  await button(page, 'Done').click();
}
async function demoControl(page: Page, name: string) {
  await button(page, 'Settings').click();
  await button(page, 'Open Lab').click();
  await button(page, name).click();
}

test('capture, change the piano, recall, and find it after a reload', async ({ page }, info) => {
  await page.goto('/');
  await openDemoLab(page);
  await capture(page, 'Opening song');
  await demoControl(page, 'Change tone');
  await button(page, 'Presets').click();
  await presets(page).getByRole('button', { name: /^Opening song/ }).click();
  await expect(page.getByText(/✓ Applied in 0\.\d s/)).toBeVisible();
  await page.screenshot({ path: info.outputPath('presets.png'), fullPage: true });

  await demoControl(page, 'Change tone');
  await button(page, 'Presets').click();
  await expect(page.getByText('Changed on the piano: tone')).toBeVisible();

  await page.reload();
  await button(page, 'Presets').click();
  await expect(presets(page)).toHaveCount(1);
  await expect(presets(page)).toContainText('Opening song');
});

test('a setting the piano refuses is named', async ({ page }, info) => {
  await page.goto('/');
  await openDemoLab(page);
  await capture(page, 'Verse');
  await demoControl(page, 'Change ambience');
  await button(page, 'Refuse ambience').click();
  await button(page, 'Presets').click();
  await presets(page).getByRole('button', { name: /^Verse/ }).click();
  await expect(page.getByText('Partly applied. Not changed: ambience')).toBeVisible();
  await page.screenshot({ path: info.outputPath('partial.png'), fullPage: true });
});

test('editor: modes, leave as is, typed values', async ({ page }, info) => {
  await page.goto('/');
  await button(page, 'Presets').click();
  await button(page, 'New empty preset').click();
  await page.getByLabel('Name', { exact: true }).fill('Split song');
  await expect(page.getByLabel('Ambience')).toHaveValue('');
  await page.getByLabel('Keyboard mode').selectOption('Split');
  await expect(page.getByLabel('Second tone', { exact: true })).toBeHidden();
  await page.getByLabel('Tone', { exact: true }).selectOption('Strings 1');
  await page.getByLabel('Left tone').selectOption('Acoustic Bass');
  await page.getByLabel('Split point').selectOption('F3');
  await page.getByLabel('Volume').fill('150');
  await expect(page.getByText('Use 0 to 100. Still saved as leave as is.')).toBeVisible();
  await page.getByLabel('Volume').fill('70');
  await page.getByLabel('Tuning').fill('441,5');
  await page.getByLabel('Transpose').selectOption('-2');
  await page.getByRole('button', { name: 'blue' }).click();
  await page.getByLabel('Song key').fill('E♭');
  await noSidewaysScroll(page);
  await page.screenshot({ path: info.outputPath('editor.png'), fullPage: true });
  await page.reload();
  await button(page, 'Presets').click();
  await expect(presets(page)).toContainText('Split: Acoustic Bass | Strings 1, transpose -2, volume 70');
  await button(page, 'Edit Split song').click();
  await expect(page.getByLabel('Tuning')).toHaveValue('441.5');
  await expect(page.getByLabel('Split point')).toHaveValue('53');
});

test('duplicate, delete, undo and older versions', async ({ page }) => {
  await page.goto('/');
  await button(page, 'Presets').click();
  await button(page, 'New empty preset').click();
  await page.getByLabel('Name', { exact: true }).fill('Keep me');
  await button(page, 'Duplicate').click();
  await expect(presets(page)).toHaveCount(2);
  await button(page, 'Edit Keep me copy').click();
  await button(page, 'Delete').click();
  await expect(presets(page)).toHaveCount(1);
  await button(page, 'Undo').click();
  await expect(presets(page)).toHaveCount(2);
  await button(page, 'Edit Keep me copy').click();
  await button(page, 'Delete').click();
  await button(page, 'Settings').click();
  await expect(page.getByText(/Before deleting Keep me copy/).first()).toBeVisible();
  await button(page, 'Restore').first().click();
  await button(page, 'Presets').click();
  await expect(presets(page)).toHaveCount(2);
  await noSidewaysScroll(page);
});

test('export a backup and import it on a clean device', async ({ page, browser, baseURL }, info) => {
  await page.goto('/');
  await button(page, 'Presets').click();
  await button(page, 'New empty preset').click();
  await page.getByLabel('Name', { exact: true }).fill('Travels well');
  await button(page, 'Settings').click();
  const [download] = await Promise.all([page.waitForEvent('download'), button(page, 'Export backup').click()]);
  expect(download.suggestedFilename()).toMatch(/^keys-backup-\d{4}-\d\d-\d\d\.json$/);
  const file = info.outputPath('backup.json');
  await download.saveAs(file);
  expect(JSON.parse(readFileSync(file, 'utf8'))).toMatchObject({ app: 'keys', schema: 1 });

  const other = await (await browser.newContext()).newPage();
  await other.goto(baseURL!);
  await button(other, 'Settings').click();
  await other.getByLabel('Import backup').setInputFiles(file);
  await button(other, 'Add to my presets').click();
  await expect(other.getByText('1 preset added, 0 updated, 0 already up to date.')).toBeVisible();
  await button(other, 'Presets').click();
  await expect(presets(other)).toContainText('Travels well');
  await button(other, 'Settings').click();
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
  await presets(page).getByRole('button', { name: /^Basement venue/ }).click();
  await expect(page.getByText(/✓ Applied/)).toBeVisible();
  await expect(pill(page)).toHaveText('Ready (demo)');
});
