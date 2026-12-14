import { expect, type Page } from '@playwright/test';
import { button, noSidewaysScroll, openDemoLab, test } from './helpers';

const BANNER = 'Keys are playing through the app.';
const picker = (page: Page) => page.getByRole('dialog', { name: 'Choose a sound' });

async function newHidden(page: Page, name: string) {
  await button(page, 'Presets').click();
  await button(page, 'New preset with hidden sounds').click();
  await page.getByLabel('Name', { exact: true }).fill(name);
}
async function choose(page: Page, search: string, sound: string) {
  await page.getByLabel('Search sounds').fill(search);
  await picker(page).getByRole('button', { name: new RegExp(`^${sound}`) }).first().click();
}

test('build a split with layers, hear it, and find it again after a reload', async ({ page }, info) => {
  await page.goto('/');
  await openDemoLab(page);
  await newHidden(page, 'Wurly and strings');
  await button(page, 'Try it on the piano').click();
  await expect(page.getByText('✓ Playing through the app')).toBeVisible();
  await expect(page.getByText(BANNER)).toBeVisible();

  await page.getByLabel('Right side starts at').selectOption('60');
  await page.getByRole('region', { name: 'Right side' }).getByRole('button', { name: 'Add a layer' }).click();
  await expect(picker(page)).toContainText('Tap a sound and play the piano.');
  await button(page, 'Favourite Wurly 200').click();
  await page.screenshot({ path: info.outputPath('picker.png') });
  await noSidewaysScroll(page);
  await choose(page, 'slow strings', 'Slow Strings');
  await picker(page).getByRole('button', { name: 'Done' }).click();
  await expect(page.getByText(/^Split: Wurly 200 \| Wurly 200 \+ Slow Strings/)).toBeVisible();
  await page.locator('#right-1-volume').fill('64');
  await page.locator('.layer').nth(2).getByText('More', { exact: true }).click();
  await expect(page.locator('.layer').nth(2).locator('output').first()).toHaveText('64');
  await expect(page.getByText('✓ Playing through the app')).toBeVisible();
  await page.screenshot({ path: info.outputPath('editor.png'), fullPage: true });
  await noSidewaysScroll(page);

  await button(page, 'Back to piano').click();
  await expect(page.getByText(BANNER)).toBeHidden();
  await expect(page.getByText('Stopped')).toBeVisible();

  await page.reload();
  await button(page, 'Presets').click();
  await expect(page.locator('.presets li')).toContainText('Split: Wurly 200 | Wurly 200 + Slow Strings');
  await button(page, 'Edit Wurly and strings').click();
  await expect(page.locator('#right-1-volume')).toHaveValue('64');
  await button(page, /^Wurly 200.*Change sound/).first().click();
  await button(page, 'Favourite sounds').click();
  await expect(picker(page).locator('li')).toHaveCount(1);
});

test('a preset without sounds cannot silence the piano', async ({ page }) => {
  await page.goto('/');
  await openDemoLab(page);
  await newHidden(page, 'Empty');
  await button(page, 'Try it on the piano').click();
  await expect(page.getByText(BANNER)).toBeVisible();
  await button(page, 'Remove Wurly 200').click();
  await expect(page.getByText(BANNER)).toBeHidden();
  await expect(button(page, 'Try it on the piano')).toBeDisabled();
  await expect(page.getByText('No sound here yet, so these keys are silent.')).toBeVisible();
});

test('on stage: switching apps gives the keys back, returning resumes', async ({ page }, info) => {
  await page.goto('/');
  await openDemoLab(page);
  await newHidden(page, 'Pad song');
  await button(page, 'Presets').click();
  await button(page, 'Setlists').click();
  await button(page, 'Play all presets on stage').click();
  await expect(page.getByText('✓ Playing')).toBeVisible();
  await expect(page.getByText(BANNER)).toBeVisible();
  await page.screenshot({ path: info.outputPath('stage-hidden.png') });

  const visibility = (state: string) => page.evaluate((s) => {
    Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => s });
    document.dispatchEvent(new Event('visibilitychange'));
  }, state);
  await visibility('hidden');
  await expect(page.getByText('Hidden sound is off. The piano plays its own sound.')).toBeVisible();
  await expect(page.getByText(BANNER)).toBeHidden();
  await visibility('visible');
  await expect(page.getByText('✓ Playing')).toBeVisible();
  await expect(page.getByText(BANNER)).toBeVisible();
});
