import { expect, test } from '@playwright/test';

test('connects to the demo piano, also offline after the first load', async ({ page, context, baseURL }, info) => {
  const problems: string[] = [];
  const outside: string[] = [];
  page.on('console', (m) => ['error', 'warning'].includes(m.type()) && problems.push(m.text()));
  page.on('pageerror', (e) => problems.push(e.message));
  page.on('request', (r) => !r.url().startsWith(baseURL!) && outside.push(r.url()));

  const connect = async () => {
    await page.getByRole('button', { name: 'Connect demo piano' }).click();
    await expect(page.getByRole('status')).toHaveText('Ready');
    await expect(page.getByText('Grand Piano 1')).toBeVisible();
  };
  await page.goto('/');
  await connect();
  await page.screenshot({ path: info.outputPath('ready.png') });
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth > innerWidth);
  expect(overflow).toBe(false);

  await page.evaluate(async () => void (await navigator.serviceWorker.ready));
  await context.setOffline(true);
  await page.reload();
  await connect();

  expect(problems).toEqual([]);
  expect(outside).toEqual([]);
});
