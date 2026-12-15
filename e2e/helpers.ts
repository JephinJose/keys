import { expect, test as base, type Page } from '@playwright/test';

/** Every test also fails on console errors or any request to another site. */
export const test = base.extend<{ clean: void }>({
  clean: [async ({ page, baseURL }, use) => {
    const problems: string[] = [];
    page.on('console', (m) => ['error', 'warning'].includes(m.type()) && problems.push(m.text()));
    page.on('pageerror', (e) => problems.push(e.message));
    page.on('request', (r) => /^http/.test(r.url()) && !r.url().startsWith(baseURL!) && problems.push(r.url()));
    await use();
    expect(problems).toEqual([]);
  }, { auto: true }],
});

export const button = (page: Page, name: string | RegExp) => page.getByRole('button', { name, exact: typeof name === 'string' });
export const pill = (page: Page) => page.locator('.pill[role=status]');
export const noSidewaysScroll = async (page: Page) =>
  expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(0);

/** The bar of places, on every screen. */
export const nav = (page: Page, name: 'Home' | 'Tone' | 'Presets' | 'Stage' | 'Settings') =>
  page.getByRole('navigation', { name: 'Main' }).getByRole('button', { name, exact: true }).click();
/** A new preset from the list of all sounds. `hidden` takes the one behind the USB sign. */
export async function newSound(page: Page, sound: string, hidden = false) {
  await nav(page, 'Tone');
  await page.getByLabel('Search sounds').fill(sound);
  await page.locator('.sounds li').filter({ has: page.locator('span', { hasText: new RegExp(`^${sound}$`) }) })
    .filter(hidden ? { has: page.locator('.usb') } : { hasText: 'Built in' }).first().getByRole('button').first().click();
  await expect(page.locator('.editor')).toBeVisible();
  await closeSounds(page);
}

/** A new preset opens with its sounds beside the layouts; Settings shows the rest. */
export async function closeSounds(page: Page) {
  const done = page.getByRole('dialog', { name: 'Choose a sound' }).getByRole('button', { name: 'Settings', exact: true });
  await expect(done).toBeVisible();
  await done.click();
}

/** From any screen to the presets. */
export async function toMain(page: Page) {
  await nav(page, 'Home');
  await expect(page.locator('.home')).toBeVisible();
}
export const pads = (page: Page) => page.locator('.pad:not(.add)');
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
  await nav(page, 'Tone');
  await button(page, /^Empty/).click();
  await closeSounds(page);
  await page.getByLabel('Name', { exact: true }).fill(name);
}

export async function openDemoLab(page: Page) {
  await toMain(page);
  await nav(page, 'Settings');
  await button(page, 'Open Lab').click();
  await button(page, 'Use the demo piano').click();
  await expect(pill(page)).toHaveText('Ready (demo)');
}
