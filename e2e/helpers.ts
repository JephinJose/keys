import { expect, test as base, type Page } from '@playwright/test';

/** Blend, the cloud: never reached from a test. It answers here, empty; a test may answer otherwise. */
const CLOUD = /\/api\/keys\//;

/** Every test also fails on console errors or any request to another site. */
export const test = base.extend<{ clean: void }>({
  clean: [async ({ page, baseURL }, use) => {
    await page.route(CLOUD, (route) => route.fulfill({ json: /history/.test(route.request().url()) ? { states: [] }
      : /library/.test(route.request().url()) ? { rev: 0, library: null } : { recordings: [] } }));
    const problems: string[] = [];
    page.on('console', (m) => ['error', 'warning'].includes(m.type()) && problems.push(m.text()));
    page.on('pageerror', (e) => problems.push(e.message));
    page.on('request', (r) => /^http/.test(r.url()) && !r.url().startsWith(baseURL!) && !CLOUD.test(r.url()) && problems.push(r.url()));
    await use();
    expect(problems).toEqual([]);
  }, { auto: true }],
});

export const button = (page: Page, name: string | RegExp) => page.getByRole('button', { name, exact: typeof name === 'string' });
export const pill = (page: Page) => page.locator('.pill[role=status]');
export const noSidewaysScroll = async (page: Page) =>
  expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(0);

/** The bar of places, on every screen. */
export const nav = (page: Page, name: 'Home' | 'Tone' | 'Presets' | 'Record' | 'Utilities' | 'Songs' | 'Settings') => {
  const press = (item: string) => page.getByRole('navigation', { name: 'Main' }).getByRole('button', { name: item, exact: true }).click();
  // Songs and Settings are tiles on Utilities.
  return name === 'Songs' || name === 'Settings' ? press('Utilities').then(() => page.locator('.utilities').getByRole('button', { name, exact: true }).click()) : press(name);
};
/** Every sound in one list: the chip behind ›. */
export async function allSounds(page: Page) {
  await openSounds(page);
  const more = page.getByRole('button', { name: 'More sounds', exact: true });
  if (await more.isVisible()) await more.click();
  await button(page, 'All').click();
}

/** The name: Rename at the end of the settings opens it. */
export async function setName(page: Page, name: string) {
  await page.getByRole('button', { name: 'Rename', exact: true }).click();
  await page.getByRole('dialog', { name: 'Rename' }).getByLabel('Name').fill(name);
  await page.getByRole('dialog', { name: 'Rename' }).getByRole('button', { name: 'Done' }).click();
}

export async function expectName(page: Page, name: string) {
  await page.getByRole('button', { name: 'Rename', exact: true }).click();
  await expect(page.getByRole('dialog', { name: 'Rename' }).getByLabel('Name')).toHaveValue(name);
  await page.getByRole('dialog', { name: 'Rename' }).getByRole('button', { name: 'Done' }).click();
}

/** A new preset, from ＋ in a bank on the Presets page. A bank is made when none has room. */
export async function newPreset(page: Page) {
  await nav(page, 'Presets');
  const slot = button(page, 'Add a preset to this bank').first();
  if (!(await slot.isVisible())) {
    await button(page, 'New bank').click();
    await button(page, 'Done').click();
  }
  await slot.click();
  await page.getByRole('dialog').getByRole('button', { name: 'New preset' }).click();
}

/** Hold the chosen pad: on Home that opens it for editing. */
export async function editChosen(page: Page) {
  const chosen = page.locator('.pad:not(.fixed)[aria-pressed="true"]').first();
  await chosen.waitFor();
  const box = (await chosen.boundingBox())!;
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await page.mouse.down();
  await page.waitForTimeout(800);
  await page.mouse.up();
  await expect(page.locator('.editor')).toBeVisible();
}

/** Delete, and yes in the question that follows. */
export async function deletePreset(page: Page) {
  await button(page, 'Delete').first().click();
  await page.getByRole('alertdialog').getByRole('button', { name: 'Delete', exact: true }).click();
}

/** What the piano has now, as a preset, from ＋ in a bank. */
export async function capturePreset(page: Page) {
  await nav(page, 'Presets');
  const slot = button(page, 'Add a preset to this bank').first();
  if (!(await slot.isVisible())) {
    await button(page, 'New bank').click();
    await button(page, 'Done').click();
  }
  await slot.click();
  await page.getByRole('dialog').getByRole('button', { name: 'Save what the piano has now' }).click();
}

/** A new preset from the list of all sounds. `hidden` takes the one behind the USB sign. */
export async function newSound(page: Page, sound: string, hidden = false) {
  await newPreset(page);
  await allSounds(page);
  await page.locator('.sounds li').filter({ has: page.locator('span', { hasText: new RegExp(`^${sound}$`) }) })
    .filter(hidden ? { has: page.locator('.usb') } : { hasText: 'Built in' }).first().getByRole('button').first().click();
  await expect(page.locator('.editor')).toBeVisible();
  await closeSounds(page);
}

/** A new preset opens with its sounds beside the layouts; Settings shows the rest. */
export async function closeSounds(page: Page) {
  await page.getByRole('group', { name: 'Show' }).getByRole('button', { name: 'Settings', exact: true }).click();
}

/** Choosing a sound on the left keeps the tab: the list is behind Sounds. */
export async function openSounds(page: Page) {
  const tab = page.getByRole('group', { name: 'Show' }).getByRole('button', { name: 'Sounds', exact: true });
  if (await tab.isVisible()) await tab.click();
}

/** In the editor, changes last only once saved: Save, then the preset itself. */
export async function keep(page: Page) {
  const save = page.locator('.name-row .save');
  if (!(await save.isVisible())) return;
  await save.click();
  const self = page.getByRole('dialog', { name: 'Save' }).locator('.pad[aria-pressed="true"]');
  if (await self.count()) await self.click();
  else await page.getByRole('dialog', { name: 'Save' }).getByRole('button', { name: 'Save as new' }).click();
  await expect(page.getByRole('dialog', { name: 'Save' })).toBeHidden();
}

/** From any screen to the presets. */
export async function toMain(page: Page) {
  await keep(page);
  await nav(page, 'Home');
  await expect(page.locator('.home')).toBeVisible();
}
export const pads = (page: Page) => page.locator('.pad:not(.add):not(.empty):not(.fixed)');
export const pad = (page: Page, name: string) => pads(page).filter({ has: page.locator('strong', { hasText: new RegExp(`^(\\d+\\. )?${name}$`) }) });
export const lit = (page: Page, name: string) => expect(pad(page, name)).toHaveAttribute('data-light', 'on');
export async function startDemo(page: Page) {
  await page.goto('/');
  await openDemoLab(page);
  await toMain(page);
}
/** A preset that changes only what you choose. */
export async function newEmpty(page: Page, name: string) {
  await toMain(page);
  await newPreset(page);
  await closeSounds(page);
  await setName(page, name);
}

export async function openDemoLab(page: Page) {
  await toMain(page);
  await nav(page, 'Settings');
  await button(page, 'Open Lab').click();
  await button(page, 'Use the demo piano').click();
  await expect(pill(page)).toHaveText('demo');
}
