import { expect, type Page } from '@playwright/test';
import { button, lit, nav, newSound, noSidewaysScroll, pad, startDemo, test, toMain, allSounds, editChosen, setName, keep } from './helpers';

const picker = (page: Page) => page.getByRole('dialog', { name: 'Choose a sound' });

async function newHidden(page: Page, name: string) {
  await newSound(page, 'Wurly 200', true);
  await setName(page, name);
}
async function choose(page: Page, _search: string, sound: string) {
  await allSounds(page);
  await picker(page).getByRole('button', { name: new RegExp(`^${sound}`) }).first().click();
}

test('build a split with layers, hear it, and find it again after a reload', async ({ page }, info) => {
  await startDemo(page);
  await newHidden(page, 'Wurly and strings');
  await expect(page.getByText('✓ Playing')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Back to piano' })).toBeVisible();

  await button(page, 'Split Dual').click();
  await page.locator('.layer-strip').nth(2).locator('.layer-name').click(); // the second sound on the right
  await expect(picker(page)).toBeVisible();
  await page.screenshot({ path: info.outputPath('picker.png') });
  await noSidewaysScroll(page);
  await choose(page, 'slow strings', 'Slow Strings');
  await page.getByRole('group', { name: 'Show' }).getByRole('button', { name: 'Settings', exact: true }).click();
  await expect(page.locator('.playing')).toHaveText(/^Wurly 200\+ Slow Strings\+ Ac\.Bass wRel$/);
  await page.locator('.layer-strip').nth(2).getByRole('button', { name: 'Volume down' }).click();
  await expect(page.locator('.layer-strip').nth(2).getByRole('group', { name: 'Volume' })).toContainText('92');
  await expect(page.getByText('✓ Playing')).toBeVisible();
  await page.screenshot({ path: info.outputPath('editor.png'), fullPage: true });
  await noSidewaysScroll(page);

  await keep(page);
  await button(page, 'Back to piano').click();
  await expect(page.getByRole('button', { name: 'Back to piano' })).toBeHidden();
  await expect(page.getByText("Piano's own sound")).toBeVisible();

  await page.reload();
  await toMain(page);
  await expect(pad(page, 'Wurly and strings')).toContainText('Split: Ac.Bass wRel | Wurly 200 + Slow Strings');
  await pad(page, 'Wurly and strings').click();
  await editChosen(page);
  await expect(page.locator('.layer-strip').nth(2).getByRole('group', { name: 'Volume' })).toContainText('92');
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
  await expect(page.getByText("Piano's own sound")).toBeVisible();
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
