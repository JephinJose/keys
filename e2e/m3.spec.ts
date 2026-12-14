import { expect, type Page } from '@playwright/test';
import { button, nav, newEmpty, noSidewaysScroll, pad, pill, startDemo, test, toMain } from './helpers';

async function openSetlists(page: Page) {
  await toMain(page);
  await nav(page, 'Setlists');
}

/** Three presets that differ in ambience, in one setlist, with the demo piano connected. */
async function prepare(page: Page) {
  await startDemo(page);
  for (const [name, taps] of [['Opening', 1], ['Autumn Leaves in a very slow version', 2], ['Encore', 3]] as const) {
    await newEmpty(page, name);
    for (let i = 0; i < taps; i++) await button(page, 'Ambience up').click();
    await page.getByText('Colour, key and notes').click();
    await button(page, '☆ Add to favourites').click();
  }
  await openSetlists(page);
  await button(page, 'New setlist').click();
  await page.getByLabel('Name', { exact: true }).fill('Friday');
  for (const n of ['Opening', 'Autumn Leaves in a very slow version', 'Encore']) await button(page, `Add ${n}`).click();
}
const title = (page: Page) => page.getByRole('heading', { level: 1 });
const place = (page: Page) => page.getByLabel('Position');
async function start(page: Page) {
  await button(page, 'Done').click();
  await button(page, 'Play Friday on stage').click();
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
  await page.screenshot({ path: info.outputPath('setlist.png'), fullPage: true });
  await noSidewaysScroll(page);
  await start(page);
  await expect(page.getByText('✓ On the piano')).toBeVisible();
  await expect(place(page)).toHaveText('1 / 3');
  await expect(pill(page)).toContainText('Ready demo');
  await page.screenshot({ path: info.outputPath('stage.png') });
  await button(page, 'Next').click();
  await expect(title(page)).toHaveText('Autumn Leaves in a very slow version');
  await expect(page.getByText('✓ On the piano')).toBeVisible();
  await page.screenshot({ path: info.outputPath('stage-long.png') });
  await button(page, 'Setlist').click();
  await page.screenshot({ path: info.outputPath('stage-list.png') });
  await pad(page, 'Encore').click();
  await expect(title(page)).toHaveText('Encore');
  await expect(button(page, 'Next')).toBeDisabled();
  await page.getByRole('group', { name: 'Favourites' }).getByRole('button', { name: 'Opening' }).click();
  await expect(title(page)).toHaveText('Opening');
  await expect(place(page)).toHaveText('3 / 3');
  await expect(page.getByText('✓ On the piano')).toBeVisible();
  await page.screenshot({ path: info.outputPath('stage-favourites.png') });
});

test('every stage button is at least 64 px and on screen', async ({ page }) => {
  await prepare(page);
  await start(page);
  await hold(page, 'Hold: Unlock', 1200);
  const size = page.viewportSize()!;
  for (const b of await page.locator('.stage button:visible').all()) {
    await b.scrollIntoViewIfNeeded(); // the effects slide sideways
    const box = (await b.boundingBox())!;
    expect(Math.min(box.width, box.height), await b.innerText()).toBeGreaterThanOrEqual(64);
    expect(box.x >= 0 && box.y >= 0 && box.x + box.width <= size.width && box.y + box.height <= size.height).toBe(true);
  }
});

test('pedal keys step, even when a button has focus', async ({ page }) => {
  await prepare(page);
  await start(page);
  await button(page, 'Setlist').focus();
  await page.keyboard.press('Space');
  await expect(title(page)).toHaveText(/^Autumn/);
  await page.waitForTimeout(200);
  await page.keyboard.press('PageUp');
  await expect(title(page)).toHaveText('Opening');
});

test('locked: short taps on Unlock and Panic do nothing, holding works', async ({ page }) => {
  await prepare(page);
  await start(page);
  await expect(button(page, 'Home')).toBeHidden();
  await hold(page, 'Hold: Unlock', 300);
  await hold(page, 'Hold: Panic', 200);
  await expect(button(page, 'Home')).toBeHidden();
  await expect(page.getByText('All sound stopped')).toBeHidden();
  await hold(page, 'Hold: Panic', 700);
  await expect(page.getByText('All sound stopped')).toBeVisible();
  await hold(page, 'Hold: Unlock', 1200);
  await button(page, 'Home').click();
  // Back on the main screen, with the same list and the same sound.
  await expect(button(page, 'Friday ▾')).toBeVisible();
  await expect(page.getByText('✓ On the piano')).toBeVisible();
});

test('a reload in the middle of a gig comes back to the same song', async ({ page }, info) => {
  await prepare(page);
  await start(page);
  await button(page, 'Next').click();
  await expect(place(page)).toHaveText('2 / 3');
  await page.reload();
  await expect(title(page)).toHaveText(/^Autumn/);
  await expect(place(page)).toHaveText('2 / 3');
  await expect(button(page, 'Connect piano')).toBeVisible();
  await button(page, 'Next').click();
  await expect(page.getByText('Waiting. Goes out when the piano is back.')).toBeVisible();
  await page.screenshot({ path: info.outputPath('stage-offline.png') });
  await noSidewaysScroll(page);
});

test('drag to reorder', async ({ page }) => {
  await prepare(page);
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
  await expect(rows.nth(2)).toContainText('3. Opening');
  await button(page, 'Move Opening up').click();
  await expect(rows.nth(1)).toContainText('2. Opening');
});

test('learning a pedal button', async ({ page }) => {
  await page.goto('/');
  await toMain(page);
  await nav(page, 'Settings');
  await button(page, 'Learn Next').click();
  await page.keyboard.press('F9');
  await expect(page.getByText(/^Next:.*F9/)).toBeVisible();
  await page.reload();
  await toMain(page);
  await nav(page, 'Settings');
  await expect(page.getByText(/^Next:.*F9/)).toBeVisible();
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
  await openSetlists(page);
  await button(page, 'New setlist').click();
  await button(page, 'Add From version 1').click();
  await page.reload();
  await openSetlists(page);
  await expect(page.getByText('1 song')).toBeVisible();
});

test('if Stage view crashes, the basics keep working', async ({ page }) => {
  await prepare(page);
  // Break something only the full Stage view uses.
  await page.evaluate(() => {
    const describe = Object.getOwnPropertyDescriptor(Element.prototype, 'scrollIntoView')!;
    Object.defineProperty(Element.prototype, 'scrollIntoView', { ...describe, value() { throw new Error('boom'); } });
  });
  await start(page);
  await button(page, 'Setlist').click();
  await expect(button(page, 'Show the full Stage view')).toBeVisible();
  await button(page, 'Next').click();
  await expect(title(page)).toHaveText(/^Autumn/);
  await button(page, 'Show the full Stage view').click();
  await expect(page.getByText('✓ On the piano')).toBeVisible();
});
