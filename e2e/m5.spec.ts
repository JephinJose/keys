import { expect } from '@playwright/test';
import { button, nav, newSound, noSidewaysScroll, pad, startDemo, test, toMain, editChosen, closeSounds } from './helpers';

test('the intro shows once', async ({ page }, info) => {
  await page.goto('/');
  await expect(page.getByRole('heading', { name: 'Get the piano ready' })).toBeVisible();
  await page.screenshot({ path: info.outputPath('intro1.png') });
  await noSidewaysScroll(page);
  await button(page, 'Next').click();
  await expect(page.getByRole('heading', { name: "Close Roland's app" })).toBeVisible();
  await page.screenshot({ path: info.outputPath('intro2.png') });
  await button(page, 'Back').click();
  await button(page, 'Next').click();
  await button(page, 'Next').click();
  await expect(page.getByRole('heading', { name: 'Connect your FP-30' })).toBeVisible();
  // From now on the app opens with the presets.
  await page.reload();
  await expect(button(page, 'Add starter sounds')).toBeVisible();
  await button(page, 'Piano connection').click();
  await expect(page.getByRole('heading', { name: 'Connect your FP-30' })).toBeVisible();
});

test('help opens from the connect screen and from Settings', async ({ page }, info) => {
  await page.goto('/');
  await button(page, 'Skip').click();
  await button(page, 'More help').click();
  await page.getByText('The piano makes no sound').click();
  await expect(page.getByText('hold FUNCTION and press the lowest F.')).toBeVisible();
  await expect(page.getByText('It does that after 30 minutes without playing.')).toBeVisible();
  await page.screenshot({ path: info.outputPath('help.png'), fullPage: true });
  await noSidewaysScroll(page);
  await toMain(page);
  await nav(page, 'Settings');
  await button(page, 'Help').click();
  await expect(page.getByRole('heading', { name: 'Help', exact: true })).toBeVisible();
});

test('an effect with a speed, left out of one layer', async ({ page }, info) => {
  await startDemo(page);
  await newSound(page, 'Wurly 200', true);
  await page.getByRole('group', { name: 'Effect', exact: true }).getByRole('button', { name: 'Rotary speaker' }).click();
  await expect(page.getByRole('group', { name: 'Speed' }).getByRole('button')).toHaveText(['Slow', 'Fast']);
  await page.getByRole('group', { name: 'Speed' }).getByRole('button', { name: 'Fast' }).click();
  await page.locator('.layer').getByRole('button', { name: 'Rotary speaker' }).click();
  await expect(page.locator('.layer').getByRole('button', { name: 'Rotary speaker' })).toHaveAttribute('aria-pressed', 'false');
  await expect(page.getByText('✓ Playing')).toBeVisible();
  await page.screenshot({ path: info.outputPath('effect.png'), fullPage: true });
  await noSidewaysScroll(page);
  await page.reload();
  await toMain(page);
  await pad(page, 'Wurly 200').click();
  await editChosen(page);
  await closeSounds(page);
  await expect(page.getByRole('group', { name: 'Speed' }).getByRole('button', { name: 'Fast' })).toHaveAttribute('aria-pressed', 'true');
});
