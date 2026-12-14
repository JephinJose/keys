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

export async function openDemoLab(page: Page) {
  await button(page, 'Settings').click();
  await button(page, 'Open Lab').click();
  await button(page, 'Use the demo piano').click();
  await expect(pill(page)).toHaveText('Ready (demo)');
}
