import { expect } from '@playwright/test';
import { button, noSidewaysScroll, openDemoLab, test } from './helpers';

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
  await page.reload();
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
  await button(page, 'Settings').click();
  await button(page, 'Help').click();
  await expect(page.getByRole('heading', { name: 'Help', exact: true })).toBeVisible();
});

test('an effect with a speed, left out of one layer', async ({ page }, info) => {
  await page.goto('/');
  await openDemoLab(page);
  await button(page, 'Presets').click();
  await button(page, 'New preset with hidden sounds').click();
  await button(page, 'Try it on the piano').click();
  await page.getByLabel('Effect', { exact: true }).selectOption('Rotary speaker');
  await expect(page.getByLabel('Effect speed').locator('option')).toHaveText(['Slow', 'Fast']);
  await page.getByLabel('Effect speed').selectOption('Fast');
  await page.locator('.layer').getByText('More', { exact: true }).click();
  await page.getByLabel('Uses the rotary speaker').uncheck();
  await expect(page.getByText('✓ Playing through the app')).toBeVisible();
  await page.screenshot({ path: info.outputPath('effect.png'), fullPage: true });
  await noSidewaysScroll(page);
  await page.reload();
  await button(page, 'Presets').click();
  await button(page, 'Edit New hidden sound').click();
  await expect(page.getByLabel('Effect speed')).toHaveValue('fast');
});
