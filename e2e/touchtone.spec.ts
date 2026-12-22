import { expect, type Page } from '@playwright/test';
import { button, nav, noSidewaysScroll, startDemo, test, toMain } from './helpers';

const open = async (page: Page) => {
  await nav(page, 'Utilities');
  await button(page, 'Touch tone').click();
  await expect(page.locator('.multisplit')).toBeVisible();
};
const strips = (page: Page) => page.locator('.layer-strip');
const mini = (page: Page, name: string) => page.locator('.tt').getByRole('group', { name, exact: true });
const inside = async (page: Page, selector: string) => {
  const box = (await page.locator(selector).boundingBox())!;
  expect(box.y + box.height).toBeLessThanOrEqual(page.viewportSize()!.height);
};

test('shape the sound by touch, with levels, points and split sections', async ({ page }, info) => {
  await startDemo(page);
  await nav(page, 'Utilities');
  for (const name of ['Songs', 'Settings', 'Multi-split', 'Touch tone']) await expect(button(page, name)).toBeInViewport({ ratio: 1 });
  await page.waitForTimeout(300);
  await page.screenshot({ path: info.outputPath('utilities.png') });
  await open(page);
  await expect(button(page, 'Stop')).toBeVisible();
  await expect(strips(page)).toHaveCount(3);
  await page.waitForTimeout(300);
  await page.screenshot({ path: info.outputPath('touch.png') });
  await noSidewaysScroll(page);
  await inside(page, '.tt');
  for (const name of ['Medium from', 'Hard from', 'Blend', 'Harder play']) await expect(mini(page, name)).toBeInViewport({ ratio: 1 });
  expect((await page.locator('.tt-box').boundingBox())!.height).toBeGreaterThan(50);

  // Drag the first point up against the second one.
  const before = Number(await mini(page, 'Medium from').locator('output').textContent());
  const handle = (await page.locator('.tt .ms-handle').first().boundingBox())!;
  await page.mouse.move(handle.x + handle.width / 2, handle.y + handle.height / 2);
  await page.mouse.down();
  await page.mouse.move(handle.x + 400, handle.y + handle.height / 2, { steps: 5 });
  await page.screenshot({ path: info.outputPath('drag.png') });
  await page.mouse.up();
  await expect(mini(page, 'Medium from').locator('output')).toHaveText('80');
  expect(before).toBeLessThan(80);

  // Fewer levels, then more, then a second section with its own.
  await page.getByRole('button', { name: 'Remove Concert Piano(GP1)' }).last().click();
  await expect(strips(page)).toHaveCount(2);
  await button(page, 'Add level').click();
  await expect(strips(page)).toHaveCount(3);
  await button(page, 'Split here').click();
  await expect(page.locator('.ms-section')).toHaveCount(2);
  await page.locator('.multisplit').getByRole('button', { name: 'Touch', exact: true }).click();
  await expect(page.locator('.tt')).toContainText('Add a level');
  await button(page, 'Add level').click();
  await mini(page, 'Harder play').getByRole('button', { name: 'Harder play up' }).click();
  await expect(strips(page).nth(1)).toContainText('+ Harder');
  await page.waitForTimeout(300);
  await page.screenshot({ path: info.outputPath('split.png') });
  await noSidewaysScroll(page);
  await inside(page, '.tt');

  await page.reload();
  await open(page);
  await expect(page.locator('.ms-section')).toHaveCount(2);
});

test('start from an idea, save it as a preset and find it in Tone', async ({ page }, info) => {
  await startDemo(page);
  await open(page);
  await button(page, 'New').click();
  await page.waitForTimeout(300);
  await page.screenshot({ path: info.outputPath('new.png') });
  await page.getByRole('dialog', { name: 'New' }).getByRole('button', { name: /Strings and brass/ }).click();
  await expect(strips(page)).toHaveCount(2);
  await button(page, 'Save as preset').click();
  const sheet = page.getByRole('dialog', { name: 'Save' });
  await sheet.getByRole('button', { name: 'Save as new' }).click();
  await expect(page.getByText('Saved Strings and brass.')).toBeInViewport({ ratio: 1 });

  await toMain(page);
  const pad = page.locator('.home-pads .pad', { hasText: 'Strings and brass' });
  await pad.click();
  await expect(pad).toHaveAttribute('data-light', 'on');
  await page.waitForTimeout(300);
  await page.screenshot({ path: info.outputPath('home.png') });
  await nav(page, 'Tone');
  await expect(page.locator('.tt-graph')).toBeVisible();
  await page.waitForTimeout(300);
  await page.screenshot({ path: info.outputPath('tone.png') });
  await inside(page, '.tt');

  // The Multi-split page keeps to itself.
  await nav(page, 'Utilities');
  await button(page, 'Multi-split').click();
  await expect(page.locator('.ms-section')).toHaveCount(3);
  await expect(page.locator('.multisplit').getByRole('button', { name: 'Touch', exact: true })).toHaveCount(0);
});

/** An iPhone in Safari, with its bars: much less height than the installed app has. */
test('under Safari\'s bars nothing overlaps, in both experiments', async ({ page }, info) => {
  await page.setViewportSize({ width: 852, height: 329 });
  await startDemo(page);
  const check = async (name: string) => {
    await page.waitForTimeout(300);
    await page.screenshot({ path: info.outputPath(`${name}.png`) });
    await noSidewaysScroll(page);
    for (const tile of ['.ms-head', '.strips', '.ms-actions', '.ms-main']) await inside(page, tile);
    const overlaps = await page.locator('.multisplit button:visible').evaluateAll((all) => {
      const boxes = all.map((el) => [el.getAttribute('aria-label') ?? el.textContent, el.getBoundingClientRect()] as const)
        .filter(([label]) => !label!.startsWith('Section ') && !label!.startsWith('Level '));
      return boxes.flatMap(([a, p], i) => boxes.slice(i + 1).filter(([, q]) =>
        Math.min(p.right, q.right) - Math.max(p.left, q.left) > 1 && Math.min(p.bottom, q.bottom) - Math.max(p.top, q.top) > 1).map(([b]) => `${a} / ${b}`));
    });
    expect(overlaps).toEqual([]);
  };
  await nav(page, 'Utilities');
  await page.waitForTimeout(300);
  await page.screenshot({ path: info.outputPath('tiles.png') });
  for (const name of ['Songs', 'Settings', 'Multi-split', 'Touch tone']) await expect(button(page, name)).toBeInViewport({ ratio: 1 });
  await button(page, 'Touch tone').click();
  await check('touch-three');
  await strips(page).nth(1).locator('.layer-name').click();
  await expect(page.locator('.layer-strip .mini:visible')).toHaveCount(2);
  await page.getByRole('button', { name: 'Remove Concert Piano(GP1)' }).click();
  await check('touch-two');
  await button(page, 'Back').click();
  await button(page, 'Multi-split').click();
  await page.locator('.ms-section').nth(1).click();
  await check('split-one');
  await button(page, 'Add layer').click();
  await button(page, 'Add layer').click();
  await check('split-three');
});
