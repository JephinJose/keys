import { expect, type Page } from '@playwright/test';
import { button, nav, noSidewaysScroll, startDemo, test } from './helpers';

/** One screen: nothing scrolls and nothing spills out of its panel. */
async function fitsOneScreen(page: Page) {
  await noSidewaysScroll(page);
  const spill = await page.evaluate(() => {
    const main = document.querySelector('main')!;
    const out: string[] = main.scrollHeight > main.clientHeight + 1 ? ['main scrolls'] : [];
    for (const panel of document.querySelectorAll('.practice-side, .practice-main, .practice-controls')) {
      const box = panel.getBoundingClientRect();
      for (const el of panel.querySelectorAll('*')) {
        const b = el.getBoundingClientRect();
        if (b.height && !el.closest('.paged') && (b.bottom > box.bottom + 1 || b.right > box.right + 1)) out.push(`${el.tagName}.${el.className}`);
      }
    }
    return out;
  });
  expect(spill).toEqual([]);
}

test('Piano Practice: songs, setup, playing and the report each fit one screen, split left and right', async ({ page }) => {
  await startDemo(page);
  await nav(page, 'Settings');
  await button(page, 'Piano Practice').click();
  await fitsOneScreen(page);
  await expect(page.locator('.practice-side')).toBeInViewport();
  await expect(page.locator('.practice-main')).toBeInViewport();
  // The songs turn in pages: the last one is reached with ›, not by scrolling.
  const next = page.getByRole('button', { name: 'Next page' });
  while (await next.isVisible() && await next.isEnabled()) await next.click();
  await expect(page.locator('.practice-songs li').last()).toBeInViewport();

  await page.locator('.practice-songs li > button:first-child').first().click();
  await fitsOneScreen(page);
  const [learn, free] = [await page.getByRole('tab', { name: 'Learn' }).boundingBox(), await page.getByRole('tab', { name: 'Free play' }).boundingBox()];
  expect(Math.abs(learn!.y - free!.y)).toBeLessThan(2);
  await page.getByRole('button', { name: 'Off' }).first().click(); // loop a section
  await expect(page.getByLabel('From bar')).toBeInViewport();
  await fitsOneScreen(page);
  await expect(button(page, 'Start')).toBeInViewport();

  await button(page, 'Start').click();
  await expect(button(page, 'Play')).toBeInViewport();
  await fitsOneScreen(page);
  const controls = await page.locator('.practice-controls').boundingBox();
  expect(page.viewportSize()!.height - (controls!.y + controls!.height)).toBeLessThan(24);
  expect((await page.locator('.practice-canvas').boundingBox())!.height).toBeGreaterThan(200);

  await button(page, 'Finish').click();
  await expect(button(page, 'Play again')).toBeInViewport();
  await fitsOneScreen(page);
  await button(page, 'Back to songs').click();

  await button(page, 'Free play').click();
  await fitsOneScreen(page);
  await expect(button(page, 'Back to songs')).toBeInViewport();
});

test('Piano Practice never lets the screen go black', async ({ page }) => {
  await page.clock.install();
  await startDemo(page);
  await nav(page, 'Settings');
  await button(page, 'Piano Practice').click();
  await page.clock.fastForward(20_000);
  await page.clock.fastForward(20_000);
  await expect(page.locator('.sleep')).toHaveCount(0);
});
