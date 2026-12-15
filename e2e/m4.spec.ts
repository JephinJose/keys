import { expect, type Page } from '@playwright/test';
import { button, lit, nav, newSound, noSidewaysScroll, pad, startDemo, test, toMain } from './helpers';

const picker = (page: Page) => page.getByRole('dialog', { name: 'Choose a sound' });

async function newHidden(page: Page, name: string) {
  await newSound(page, 'Wurly 200', true);
  await page.getByLabel('Name', { exact: true }).fill(name);
}
async function choose(page: Page, search: string, sound: string) {
  await page.getByLabel('Search sounds').fill(search);
  await picker(page).getByRole('button', { name: new RegExp(`^${sound}`) }).first().click();
}

test('build a split with layers, hear it, and find it again after a reload', async ({ page }, info) => {
  await startDemo(page);
  await newHidden(page, 'Wurly and strings');
  await expect(page.getByText('✓ Playing')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Back to piano' })).toBeVisible();

  await button(page, 'Split').click();
  await page.getByLabel('Right side starts at').selectOption('60');
  await page.getByRole('region', { name: 'Right side' }).getByRole('button', { name: 'Add a layer' }).click();
  await expect(picker(page)).toBeVisible();
  await page.getByLabel('Search sounds').fill('Wurly 200');
  await button(page, 'Favourite Wurly 200').click();
  await page.screenshot({ path: info.outputPath('picker.png') });
  await noSidewaysScroll(page);
  await choose(page, 'slow strings', 'Slow Strings');
  await page.getByRole('group', { name: 'Show' }).getByRole('button', { name: 'Settings', exact: true }).click();
  await expect(page.getByText(/^Split: Ac\.Bass wRel \| Wurly 200 \+ Slow Strings/)).toHaveCount(1); // a phone has no room to show it
  await page.locator('#right-1-volume').fill('64');
  await page.locator('.layer').nth(2).getByText('More', { exact: true }).click();
  await expect(page.locator('.layer').nth(2).locator('output').first()).toHaveText('64');
  await expect(page.getByText('✓ Playing')).toBeVisible();
  await page.screenshot({ path: info.outputPath('editor.png'), fullPage: true });
  await noSidewaysScroll(page);

  await button(page, 'Back to piano').click();
  await expect(page.getByRole('button', { name: 'Back to piano' })).toBeHidden();
  await expect(page.getByText('Hidden sound is off. The piano plays its own sound.')).toBeVisible();

  await page.reload();
  await toMain(page);
  await expect(pad(page, 'Wurly and strings')).toContainText('Split: Ac.Bass wRel | Wurly 200 + Slow Strings');
  await pad(page, 'Wurly and strings').click();
  await button(page, 'Edit').click();
  await expect(page.locator('#right-1-volume')).toHaveValue('64');
  await button(page, /^Change sound.*Wurly 200/).first().click();
  await button(page, 'Favourite sounds').click();
  await expect(picker(page).locator('li')).toHaveCount(1);
});

test('a preset without sounds cannot silence the piano', async ({ page }) => {
  await startDemo(page);
  await newHidden(page, 'Empty');
  await expect(page.getByRole('button', { name: 'Back to piano' })).toBeVisible();
  await button(page, 'Remove Wurly 200').click();
  await expect(page.getByRole('button', { name: 'Back to piano' })).toBeHidden();
  await expect(button(page, 'Hear it')).toBeDisabled();
  await expect(page.getByText('No sound here yet, so these keys are silent.')).toBeVisible();
});

test('on stage: switching apps gives the keys back, returning resumes', async ({ page }, info) => {
  await startDemo(page);
  await newHidden(page, 'Pad song');
  await toMain(page);
  await nav(page, 'Stage');
  await expect(page.getByText('✓ Playing')).toBeVisible();
  await expect(page.getByText('Keys are playing through the app.')).toBeVisible();
  await page.screenshot({ path: info.outputPath('stage-hidden.png') });

  const visibility = (state: string) => page.evaluate((s) => {
    Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => s });
    document.dispatchEvent(new Event('visibilitychange'));
  }, state);
  await visibility('hidden');
  await expect(page.getByText('Hidden sound is off. The piano plays its own sound.')).toBeVisible();
  await expect(page.getByText('Keys are playing through the app.')).toBeHidden();
  await visibility('visible');
  await expect(page.getByText('✓ Playing')).toBeVisible();
  await expect(page.getByText('Keys are playing through the app.')).toBeVisible();
});

test('leaving the playing screens gives the keys back, returning brings the sound back', async ({ page }) => {
  await startDemo(page);
  await newSound(page, 'Full Stops', true);
  await toMain(page);
  await lit(page, 'Full Stops');
  await nav(page, 'Settings');
  await expect(page.getByRole('button', { name: 'Back to piano' })).toBeHidden();
  await toMain(page);
  await lit(page, 'Full Stops');
});
