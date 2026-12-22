import { expect, type Page } from '@playwright/test';
import { button, nav, noSidewaysScroll, startDemo, test, toMain } from './helpers';

const open = async (page: Page) => {
  await nav(page, 'Utilities');
  await button(page, 'Multi-split').click();
  await expect(page.locator('.multisplit')).toBeVisible();
};
const sections = (page: Page) => page.locator('.ms-section');
const mini = (page: Page, name: string) => page.locator('.ms-head').getByRole('group', { name, exact: true });

test('split the keyboard, choose sounds and octaves, and find them again', async ({ page }, info) => {
  await startDemo(page);
  await nav(page, 'Utilities');
  await page.waitForTimeout(300);
  await page.screenshot({ path: info.outputPath('utilities.png') });
  for (const name of ['Songs', 'Settings', 'Multi-split']) await expect(button(page, name)).toBeInViewport({ ratio: 1 });
  await open(page);
  await expect(button(page, 'Stop')).toBeVisible(); // it plays at once
  await expect(sections(page)).toHaveCount(3);
  await page.screenshot({ path: info.outputPath('multisplit.png') });
  await noSidewaysScroll(page);
  // The sounds turn in pages instead of running off the screen.
  await expect(page.getByRole('group', { name: 'Pages' })).toBeInViewport({ ratio: 1 });
  const list = (await page.locator('.multisplit .sound-list').boundingBox())!;
  expect(list.y + list.height).toBeLessThanOrEqual(page.viewportSize()!.height);

  // Drag the first split point to the right, past where the second one stops it.
  const handle = (await page.locator('.ms-handle').first().boundingBox())!;
  const bed = (await page.locator('.ms-bed').boundingBox())!;
  await page.mouse.move(handle.x + handle.width / 2, handle.y + handle.height / 2);
  await page.mouse.down();
  await page.mouse.move(bed.x + bed.width * 0.45, handle.y + handle.height / 2, { steps: 5 });
  await page.screenshot({ path: info.outputPath('drag.png') });
  await page.mouse.up();
  const from = await sections(page).nth(1).getAttribute('aria-label');
  expect(from).not.toContain('C3 to');

  await sections(page).nth(1).click();
  await mini(page, 'From').getByRole('button', { name: 'From up' }).click();
  await expect(sections(page).nth(1)).not.toHaveAttribute('aria-label', from!);
  await mini(page, 'Section octave').getByRole('button', { name: 'Section octave up' }).click();
  await expect(mini(page, 'Section octave').locator('output')).toHaveText('+1');

  await button(page, 'Split here').click();
  await expect(sections(page)).toHaveCount(4);
  await expect(button(page, 'Split here')).toBeDisabled();
  await button(page, 'Add layer').click();
  await expect(page.locator('.layer-strip')).toHaveCount(2);
  await page.locator('.multisplit .sounds button').first().click();
  await button(page, 'Add layer').click();
  await expect(page.locator('.layer-strip')).toHaveCount(3);
  await expect(button(page, 'Add layer')).toBeDisabled(); // six sounds
  await page.waitForTimeout(300);
  await page.screenshot({ path: info.outputPath('layers.png') });
  for (const name of ['Add layer', 'Split here', 'Remove section']) await expect(button(page, name)).toBeInViewport({ ratio: 1 });
  await button(page, 'Settings').last().click();
  await expect(page.locator('.multisplit').getByRole('group', { name: 'Transpose' })).toBeVisible();
  await page.screenshot({ path: info.outputPath('settings.png') });
  await noSidewaysScroll(page);

  const labels = await sections(page).evaluateAll((all) => all.map((el) => el.getAttribute('aria-label')));
  await page.reload();
  await open(page);
  expect(await sections(page).evaluateAll((all) => all.map((el) => el.getAttribute('aria-label')))).toEqual(labels);
});

test('leaving gives the keys back, and Stop stays stopped', async ({ page }) => {
  await startDemo(page);
  await open(page);
  const taken = button(page, 'Back to piano');
  await expect(taken).toBeVisible();
  await button(page, 'Stop').click();
  await expect(taken).toBeHidden();
  await button(page, 'Play').click();
  await expect(taken).toBeVisible();
  await button(page, 'Back').click();
  await expect(page.locator('.utilities')).toBeVisible();
  await expect(taken).toBeHidden();
  await toMain(page);
  await expect(page.locator('.home')).toBeVisible();
});

test('several setups: new, rename and delete', async ({ page }) => {
  await startDemo(page);
  await open(page);
  await button(page, 'New').click();
  const setups = page.getByRole('group', { name: 'Setups' });
  await expect(setups.getByRole('button', { name: 'Multi-split 2' })).toHaveAttribute('aria-pressed', 'true');
  await button(page, 'Rename').click();
  await page.getByLabel('Name', { exact: true }).fill('Encore');
  await page.getByRole('dialog', { name: 'Rename' }).getByRole('button', { name: 'Done' }).click();
  await expect(setups.getByRole('button', { name: 'Encore' })).toBeVisible();
  await button(page, 'Delete').click();
  await page.getByRole('alertdialog').getByRole('button', { name: 'Delete' }).click();
  await expect(setups.getByRole('button', { name: 'Encore' })).toBeHidden();
  await expect(setups.getByRole('button', { name: 'Multi-split 1' })).toHaveAttribute('aria-pressed', 'true');
});

test('save it as a preset, play it from Home and change it in Tone', async ({ page }, info) => {
  await startDemo(page);
  await open(page);
  await button(page, 'Save as preset').click();
  const sheet = page.getByRole('dialog', { name: 'Save' });
  await sheet.getByLabel('Name').fill('Three hands');
  await page.waitForTimeout(300);
  await page.screenshot({ path: info.outputPath('sheet.png') });
  // Nothing of the page shows through it.
  expect(await page.locator('.multisplit .pager').evaluate((el) => {
    const { x, y, width, height } = el.getBoundingClientRect();
    return document.elementFromPoint(x + width / 2, y + height / 2)?.closest('.pager') === null;
  })).toBe(true);
  await sheet.getByRole('button', { name: 'Save as new' }).click();
  await expect(page.getByText('Saved Three hands.')).toBeInViewport({ ratio: 1 });
  await page.screenshot({ path: info.outputPath('saved.png') });
  await noSidewaysScroll(page);

  await toMain(page);
  const pad = page.locator('.home-pads .pad', { hasText: 'Three hands' });
  await pad.click();
  await expect(pad).toHaveAttribute('data-light', 'on');
  await expect(page.locator('.keybed .ms-section')).toHaveCount(3);
  await expect(page.locator('.keybed .ms-handle')).toHaveCount(0);
  await page.waitForTimeout(300);
  await page.screenshot({ path: info.outputPath('home.png') });
  await noSidewaysScroll(page);

  // Tone opens the same editor for it. Only Save changes the preset.
  await nav(page, 'Tone');
  await expect(page.locator('.multisplit')).toBeVisible();
  await button(page, 'Split here').click();
  await expect(sections(page)).toHaveCount(4);
  await page.waitForTimeout(300);
  await page.screenshot({ path: info.outputPath('tone.png') });
  for (const name of ['Save', 'Rename', 'Delete', 'Split here']) await expect(button(page, name)).toBeInViewport({ ratio: 1 });
  await noSidewaysScroll(page);
  await button(page, 'Save').click();
  await sheet.locator('.pad', { hasText: 'Three hands' }).click();
  await expect(sheet).toBeHidden();

  // The page under Utilities keeps its own, and the preset is still there after a reload.
  await open(page);
  await expect(sections(page)).toHaveCount(3);
  await page.waitForTimeout(500);
  await page.reload();
  await page.locator('.home-pads .pad', { hasText: 'Three hands' }).click();
  await expect(page.locator('.keybed .ms-section')).toHaveCount(4);
});
