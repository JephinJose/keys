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
export const pill = (page: Page) => page.getByRole('status');
export const noSidewaysScroll = async (page: Page) =>
  expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(0);

/** From any screen to the presets. */
export async function toMain(page: Page) {
  await expect(page.locator('.home, header .back').first()).toBeVisible();
  await expect(async () => {
    if (await page.locator('.home').isHidden()) await page.locator('header .back').click({ timeout: 500 });
    await expect(page.locator('.home')).toBeVisible({ timeout: 100 });
  }).toPass({ intervals: [0, 50] });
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
  await button(page, '＋ New').click();
  await button(page, /^Empty/).click();
  await page.getByLabel('Name', { exact: true }).fill(name);
}

export async function openDemoLab(page: Page) {
  await toMain(page);
  await button(page, 'Settings').click();
  await button(page, 'Open Lab').click();
  await button(page, 'Use the demo piano').click();
  await expect(pill(page)).toHaveText('Ready (demo)');
}
