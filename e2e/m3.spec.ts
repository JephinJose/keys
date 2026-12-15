import { expect, type Page } from '@playwright/test';
import { button, nav, newEmpty, noSidewaysScroll, pad, pill, startDemo, test, toMain } from './helpers';

/** Three presets that differ in ambience, with the demo piano connected. */
async function prepare(page: Page) {
  await startDemo(page);
  for (const [name, taps] of [['Opening', 1], ['Autumn Leaves in a very slow version', 2], ['Encore', 3]] as const) {
    await newEmpty(page, name);
    for (let i = 0; i < taps; i++) await button(page, 'Ambience up').click();
  }
}
const title = (page: Page) => page.getByRole('heading', { level: 1 });
async function start(page: Page) {
  await nav(page, 'Home');
  await pad(page, 'Opening').click();
  await nav(page, 'Stage');
  await expect(page.locator('.stage')).toBeVisible();
  await expect(title(page)).toHaveText('Opening');
}
async function hold(page: Page, name: string, ms: number) {
  const box = (await button(page, name).boundingBox())!;
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await page.mouse.down();
  await page.waitForTimeout(ms);
  await page.mouse.up();
}

test('a gig: next, previous, list, favourites', async ({ page }, info) => {
  await prepare(page);
  await start(page);
  await expect(page.getByText('✓ On piano')).toBeVisible();
  await button(page, 'Favourite').click();
  await expect(pill(page)).toContainText('demo');
  await page.screenshot({ path: info.outputPath('stage.png') });
  await button(page, 'Next').click();
  await expect(title(page)).toHaveText('Autumn Leaves in a very slow version');
  await expect(page.getByText('✓ On piano')).toBeVisible();
  await page.screenshot({ path: info.outputPath('stage-long.png') });
  await page.locator('.stage-tabs button').last().click();
  await page.screenshot({ path: info.outputPath('stage-list.png') });
  await pad(page, 'Encore').click();
  await expect(title(page)).toHaveText('Encore');
  await expect(button(page, 'Next')).toBeDisabled();
  await page.getByRole('group', { name: 'Favourites' }).getByRole('button', { name: 'Opening' }).click();
  await expect(title(page)).toHaveText('Opening');
  await expect(page.getByText('✓ On piano')).toBeVisible();
  await page.screenshot({ path: info.outputPath('stage-favourites.png') });
});

test('every stage button is at least 64 px and on screen', async ({ page }) => {
  await prepare(page);
  await start(page);
  const size = page.viewportSize()!;
  for (const b of await page.locator('.stage button:visible, .nav button').all()) {
    await b.scrollIntoViewIfNeeded(); // the effects slide sideways
    const box = (await b.boundingBox())!;
    expect(Math.min(box.width, box.height), await b.innerText()).toBeGreaterThanOrEqual(63.9);
    expect(box.x >= 0 && box.y >= 0 && box.x + box.width <= size.width && box.y + box.height <= size.height).toBe(true);
  }
});

test('pedal keys step, even when a button has focus', async ({ page }) => {
  await prepare(page);
  await start(page);
  await page.locator('.stage-tabs button').last().focus();
  await page.keyboard.press('Space');
  await expect(title(page)).toHaveText(/^Autumn/);
  await page.waitForTimeout(200);
  await page.keyboard.press('PageUp');
  await expect(title(page)).toHaveText('Opening');
});

test('a short tap on Panic does nothing, and Home is one tap away', async ({ page }) => {
  await prepare(page);
  await start(page);
  await hold(page, 'Hold: Panic', 200);
  await expect(page.getByText('All sound stopped')).toBeHidden();
  await hold(page, 'Hold: Panic', 700);
  await expect(page.getByText('All sound stopped')).toBeVisible();
  await nav(page, 'Home');
  // Back on the main screen, with the same sound.
  await expect(pad(page, 'Opening')).toBeVisible();
  await expect(page.getByText('✓ On piano')).toBeVisible();
});

test('a reload in the middle of a gig comes back to the same song', async ({ page }, info) => {
  await prepare(page);
  await start(page);
  await button(page, 'Next').click();
  await page.reload();
  await expect(title(page)).toHaveText(/^Autumn/);
  await expect(button(page, 'Connect piano')).toBeVisible();
  await button(page, 'Next').click();
  await expect(page.getByText('Sends on reconnect')).toBeVisible();
  await page.screenshot({ path: info.outputPath('stage-offline.png') });
  await noSidewaysScroll(page);
});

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

test('a setlist from before comes back as a bank, on the same preset', async ({ page }) => {
  await prepare(page);
  await start(page);
  await page.waitForTimeout(500); // everything is saved
  await page.evaluate(() => new Promise<void>((resolve, reject) => {
    for (const key of Object.keys(localStorage)) {
      const value = localStorage.getItem(key)!;
      if (value.includes('"setlistId"')) localStorage.setItem(key, JSON.stringify({ ...JSON.parse(value), setlistId: 'old', itemId: 'song', index: 0 }));
    }
    const open = indexedDB.open('keys');
    open.onerror = () => reject(open.error);
    open.onsuccess = () => {
      const tx = open.result.transaction('library', 'readwrite');
      const store = tx.objectStore('library');
      const get = store.get('current');
      get.onsuccess = () => {
        const { library } = get.result;
        const encore = library.presets.find((p: { name: string }) => p.name === 'Encore');
        store.put({ ...get.result, library: { ...library, setlists: [{ id: 'old', name: 'Friday', items: [{ id: 'song', presetId: encore.id }] }] } }, 'current');
      };
      tx.oncomplete = () => { open.result.close(); resolve(); };
    };
  }));
  await page.reload();
  await expect(title(page)).toHaveText('Encore');
  await nav(page, 'Home');
  await expect(page.locator('.bank-now')).toHaveText('Friday');
  await expect(pad(page, 'Encore')).toBeVisible();
});

// The bank slots measure nothing, so this way of breaking Stage view no longer breaks it.
test.skip('if Stage view crashes, the basics keep working', async ({ page }) => {
  await prepare(page);
  await start(page);
  // Break something only the full Stage view uses.
  await page.evaluate(() => {
    window.ResizeObserver = class { constructor() { throw new Error('boom'); } } as unknown as typeof ResizeObserver;
  });
  await page.locator('.stage-tabs button').last().click();
  await expect(button(page, 'Show the full Stage view')).toBeVisible();
  await expect(page.getByRole('navigation', { name: 'Main' })).toBeVisible();
  await button(page, 'Next').click();
  await expect(title(page)).toHaveText(/^Autumn/);
  await button(page, 'Show the full Stage view').click();
  await expect(page.getByText('✓ On piano')).toBeVisible();
});
