import { expect, test as base, type Page } from '@playwright/test';

/** Every test also fails on console errors or any request to another site. */
const test = base.extend<{ clean: void }>({
  clean: [async ({ page, baseURL }, use) => {
    const problems: string[] = [];
    page.on('console', (m) => ['error', 'warning'].includes(m.type()) && problems.push(m.text()));
    page.on('pageerror', (e) => problems.push(e.message));
    page.on('request', (r) => /^http/.test(r.url()) && !r.url().startsWith(baseURL!) && problems.push(r.url()));
    await use();
    expect(problems).toEqual([]);
  }, { auto: true }],
});

const button = (page: Page, name: string | RegExp) => page.getByRole('button', { name, exact: typeof name === 'string' });
const pill = (page: Page) => page.getByRole('status');
const noSidewaysScroll = async (page: Page) =>
  expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(0);

async function openDemoLab(page: Page) {
  await button(page, 'Settings').click();
  await button(page, 'Open Lab').click();
  await button(page, 'Use the demo piano').click();
  await expect(pill(page)).toHaveText('Ready (demo)');
}

test('live state follows the panel, and the log shows it', async ({ page }, info) => {
  await page.goto('/');
  await page.screenshot({ path: info.outputPath('home.png'), fullPage: true });
  await noSidewaysScroll(page);
  await openDemoLab(page);
  await page.screenshot({ path: info.outputPath('lab.png'), fullPage: true });
  await button(page, 'Change ambience').click();
  await button(page, 'Live state').click();
  await expect(page.getByTestId('ambience')).toHaveText('3');
  await noSidewaysScroll(page);
  await button(page, 'MIDI log').click();
  await expect(page.getByTestId('midi-log')).toContainText('IN  F0 41 10 00 00 00 28 12 01 00 02 1A 03');
  await noSidewaysScroll(page);
});

test('timing tests', async ({ page }, info) => {
  await page.goto('/');
  await openDemoLab(page);
  await button(page, 'Timing').click();
  await button(page, 'Measure round trip').click();
  await expect(page.getByText('OK for most playing.')).toBeVisible({ timeout: 20_000 });
  await button(page, 'Test send gaps').click();
  await expect(page.getByText('18 of 18')).toHaveCount(4, { timeout: 20_000 });
  await noSidewaysScroll(page);
  await page.screenshot({ path: info.outputPath('timing.png'), fullPage: true });
  await button(page, 'Use 20 ms').click();
  await button(page, 'Overview').click();
  await expect(page.getByText('20 ms', { exact: true })).toBeVisible();
});

test('Local Control test counts down and can be stopped', async ({ page }) => {
  await page.goto('/');
  await openDemoLab(page);
  await button(page, 'Local Control').click();
  await button(page, 'Start the test').click();
  await expect(page.getByText('Keys are playing through the app.')).toBeVisible();
  await expect(page.getByRole('timer')).toHaveText('7');
  await button(page, 'Bring the keys back now').click();
  await expect(page.getByText('Keys are playing through the app.')).toBeHidden();
  await button(page, 'Start the test').click();
  await expect(page.getByRole('timer')).toBeHidden({ timeout: 10_000 });
  await expect(page.getByText('Keys are playing through the app.')).toBeHidden();
});

test('GS sounds play, and leaving gives the keys back', async ({ page }, info) => {
  await page.goto('/');
  await openDemoLab(page);
  await button(page, 'GS sounds').click();
  await page.getByRole('searchbox').fill('wurly 200');
  await button(page, /^Wurly 200/).first().click();
  await expect(page.getByText('Keys are playing through the app.')).toBeVisible();
  await page.screenshot({ path: info.outputPath('sounds.png') });
  await noSidewaysScroll(page);
  await button(page, 'MIDI log').click();
  await expect(page.getByText('Keys are playing through the app.')).toBeHidden();
  await expect(page.getByTestId('midi-log')).toContainText('OUT B0 7A 7F');
});

test('unverified addresses can be written and read back', async ({ page }, info) => {
  await page.goto('/');
  await openDemoLab(page);
  await button(page, 'Addresses').click();
  await page.getByLabel('New value for metronomeVolume').fill('5');
  await page.getByRole('row', { name: /metronomeVolume/ }).last().getByRole('button', { name: 'Write' }).click();
  await expect(page.getByText(/Accepted\. metronomeVolume/)).toBeVisible();
  await expect(page.getByText('01000221').first()).toBeVisible();
  await noSidewaysScroll(page);
  await page.screenshot({ path: info.outputPath('addresses.png'), fullPage: true });
});

test('reconnects after a drop', async ({ page }) => {
  await page.goto('/');
  await openDemoLab(page);
  await button(page, 'Drop the link').click();
  await expect(pill(page)).toHaveText('Reconnecting (demo)');
  await expect(pill(page)).toHaveText('Ready (demo)');
});

test('works offline after the first load', async ({ page, context }) => {
  await page.goto('/');
  await page.evaluate(async () => void (await navigator.serviceWorker.ready));
  await context.setOffline(true);
  await page.reload();
  await openDemoLab(page);
});

test('in MIDIWeb: offers pairing, then connects by itself when the piano appears', async ({ page }, info) => {
  await page.addInitScript(() => {
    const w = window as any;
    const access = { inputs: new Map(), outputs: new Map(), sysexEnabled: true, onstatechange: null as any };
    Object.defineProperty(navigator, 'requestMIDIAccess', { value: async () => access });
    w.midiweb = {
      bluetoothMIDIAvailable: true,
      openBluetoothMIDI: () => {
        access.inputs.set('x', { id: 'x', name: 'FP-30', state: 'connected' });
        access.outputs.set('x', { id: 'x', name: 'FP-30', state: 'connected', send() {} });
        setTimeout(() => access.onstatechange?.(), 50);
        return true;
      },
    };
  });
  await page.goto('/');
  await button(page, 'Connect').click();
  await expect(button(page, 'Connect piano over Bluetooth')).toBeVisible();
  await page.screenshot({ path: info.outputPath('pair.png'), fullPage: true });
  await button(page, 'Connect piano over Bluetooth').click();
  await expect(pill(page)).toHaveText('Looking for the piano');
});

test('in plain Safari on iPhone: explains what to install', async ({ page }) => {
  await page.addInitScript(() => {
    Object.defineProperty(navigator, 'userAgent', { value: 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X)' });
    for (const key of ['requestMIDIAccess', 'bluetooth']) delete (Navigator.prototype as any)[key];
  });
  await page.goto('/');
  await expect(page.getByRole('link', { name: 'Open in MIDIWeb' })).toHaveAttribute('href', /^midiweb:\/\/open-url\?url=http/);
  await expect(button(page, 'Connect')).toBeHidden();
});
