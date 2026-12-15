import { expect, type Page } from '@playwright/test';
import { button, nav, newEmpty, pad, startDemo, test, toMain } from './helpers';

/** Three presets that differ in ambience, with the demo piano connected. */
async function prepare(page: Page) {
  await startDemo(page);
  for (const [name, taps] of [['Opening', 1], ['Autumn Leaves in a very slow version', 2], ['Encore', 3]] as const) {
    await newEmpty(page, name);
    for (let i = 0; i < taps; i++) await button(page, 'Ambience up').click();
  }
}
test('drag to reorder', async ({ page }) => {
  await prepare(page);
  await nav(page, 'Presets');
  await button(page, 'Change the order').click();
  const rows = page.locator('.order li');
  await expect(rows).toHaveCount(3);
  await rows.nth(0).locator('.handle').scrollIntoViewIfNeeded();
  const from = (await rows.nth(0).locator('.handle').boundingBox())!;
  const to = (await rows.nth(2).boundingBox())!;
  await page.mouse.move(from.x + 10, from.y + 20);
  await page.mouse.down();
  await page.mouse.move(from.x + 10, to.y + 10, { steps: 5 });
  await page.mouse.move(from.x + 10, to.y + 40, { steps: 5 });
  await page.mouse.up();
  await expect(rows.nth(2)).toContainText('Opening');
  await button(page, 'Move Opening up').click();
  await expect(rows.nth(1)).toContainText('Opening');
});

// Page-turner settings are not offered for now: docs/page-turner.md.
test.skip('learning a pedal button', async ({ page }) => {
  await page.goto('/');
  await toMain(page);
  await nav(page, 'Settings');
  await button(page, 'Learn Next').click();
  await page.keyboard.press('F9');
  await expect(page.getByText(/^Next .*F9/)).toBeVisible();
  await page.reload();
  await toMain(page);
  await nav(page, 'Settings');
  await expect(page.getByText(/^Next .*F9/)).toBeVisible();
});

test('presets saved by the previous version are still there', async ({ page }) => {
  await page.route('**/favicon.ico', (r) => r.fulfill({ status: 204 }));
  await page.goto('/icon.svg'); // same origin, without starting the app
  await page.evaluate(() => new Promise<void>((resolve, reject) => {
    const open = indexedDB.open('keys', 1);
    open.onupgradeneeded = () => open.result.createObjectStore('library');
    open.onerror = () => reject(open.error);
    open.onsuccess = () => {
      const tx = open.result.transaction('library', 'readwrite');
      const library = { schema: 1, presets: [{ id: 'a', name: 'From version 1', color: 'red', values: { ambience: 3 }, createdAt: 1, updatedAt: 1 }] };
      tx.objectStore('library').put({ library, revision: 7, changedSince: null }, 'current');
      tx.objectStore('library').put([{ savedAt: 1, reason: 'Before editing', library }], 'versions');
      tx.oncomplete = () => { open.result.close(); resolve(); };
    };
  }));
  await page.goto('/');
  await toMain(page);
  await expect(pad(page, 'From version 1')).toBeVisible();
  await nav(page, 'Presets');
  await expect(pad(page, 'From version 1')).toBeVisible();
});

// The bank slots measure nothing, so this way of breaking Stage view no longer breaks it.