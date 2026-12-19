import { expect } from '@playwright/test';
import { button, nav, noSidewaysScroll, startDemo, test } from './helpers';

test('Piano Practice: every song and Start can be reached, and the keys fill the screen', async ({ page }) => {
  await startDemo(page);
  await nav(page, 'Settings');
  await button(page, 'Piano Practice').click();
  // The list is longer than the screen: it scrolls to the last button.
  const add = page.getByText('Add a MIDI file');
  await add.scrollIntoViewIfNeeded();
  await expect(add).toBeInViewport();
  await page.locator('.practice-songs button').first().click();
  // Learn and Free play sit side by side.
  const [learn, free] = [await page.getByRole('tab', { name: 'Learn' }).boundingBox(), await page.getByRole('tab', { name: 'Free play' }).boundingBox()];
  expect(Math.abs(learn!.y - free!.y)).toBeLessThan(2);
  const start = button(page, 'Start');
  await start.scrollIntoViewIfNeeded();
  await expect(start).toBeInViewport();
  await start.click();
  await expect(button(page, 'Play')).toBeInViewport();
  const canvas = await page.locator('.practice-canvas').boundingBox();
  const controls = await page.locator('.practice-controls').boundingBox();
  const height = page.viewportSize()!.height;
  expect(controls!.y + controls!.height).toBeLessThanOrEqual(height);
  // No empty band under the keys.
  expect(height - (controls!.y + controls!.height)).toBeLessThan(24);
  expect(canvas!.height).toBeGreaterThan(200);
  await noSidewaysScroll(page);
});
