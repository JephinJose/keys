import { expect } from '@playwright/test';
import { button, noSidewaysScroll, openDemoLab, pill, test } from './helpers';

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
  await expect(page.getByRole('button', { name: 'Back to piano' })).toBeVisible();
  await expect(page.getByRole('timer')).toHaveText('7');
  await button(page, 'Bring the keys back now').click();
  await expect(page.getByRole('button', { name: 'Back to piano' })).toBeHidden();
  await button(page, 'Start the test').click();
  await expect(page.getByRole('timer')).toBeHidden({ timeout: 10_000 });
  await expect(page.getByRole('button', { name: 'Back to piano' })).toBeHidden();
});

test('GS sounds play, and leaving gives the keys back', async ({ page }, info) => {
  await page.goto('/');
  await openDemoLab(page);
  await button(page, 'GS sounds').click();
  await page.getByRole('searchbox').fill('wurly 200');
  await button(page, /^Wurly 200/).first().click();
  await expect(page.getByRole('button', { name: 'Back to piano' })).toBeVisible();
  await page.screenshot({ path: info.outputPath('sounds.png') });
  await noSidewaysScroll(page);
  await button(page, 'MIDI log').click();
  await expect(page.getByRole('button', { name: 'Back to piano' })).toBeHidden();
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

test('the WAV test asks which song plays after each command, times the start, and logs it all', async ({ page }, info) => {
  await page.goto('/');
  await openDemoLab(page);
  await button(page, 'Play or stop a song').click();
  await button(page, 'Addresses').click();
  await button(page, 'Start the WAV test').click();
  await page.waitForTimeout(400);
  await expect(button(page, 'Song 2 plays')).toBeInViewport();
  await button(page, 'Song 2 plays').click();
  const test = page.getByRole('group', { name: 'WAV test' });
  const log = page.getByRole('list', { name: 'WAV test log' });
  await expect(test).toContainText('Did the song stop?', { timeout: 10_000 });
  await button(page, 'Yes').click();
  await expect(test).toContainText('Which song plays now?', { timeout: 10_000 });
  await button(page, 'Song 2').click();
  for (let i = 1; i <= 3; i++) {
    await expect(test).toContainText(`Try ${i} of 3`);
    await button(page, 'Start the song').click();
    await button(page, 'I hear it').click();
  }
  await expect(log).toContainText('Start delay:');
  await expect(test).toContainText('Which song plays now?', { timeout: 10_000 });
  // The question and every answer are on one page, or each command would need a page turn.
  await expect(test.getByText('Which song plays now?')).toBeInViewport();
  for (const name of ['Song 1', 'Something else', 'Stop the test']) await expect(button(page, name)).toBeInViewport();
  await noSidewaysScroll(page);
  await page.screenshot({ path: info.outputPath('wav-test.png') });
  await button(page, 'Song 3').click();
  await expect(log).toContainText('Next on a playing song. Song 2 before, Song 3 after.');
  await expect(test).toContainText('Which song plays now?', { timeout: 10_000 });
  await button(page, 'Stop the test').click();
  await expect(button(page, 'Start the WAV test')).toBeInViewport();
  await expect(log.getByRole('listitem').last()).toHaveText('Stopped.');
});

test('a WAV test step that fails can be tried again', async ({ page }) => {
  await page.goto('/');
  await openDemoLab(page);
  await button(page, 'Addresses').click();
  await button(page, 'Start the WAV test').click();
  await button(page, 'Song 2 plays').click(); // but the demo piano plays nothing
  await expect(page.getByRole('alert')).toContainText('No song plays');
  await expect(button(page, 'Try this step again')).toBeInViewport();
  await button(page, 'Stop the test').click();
  await expect(button(page, 'Start the WAV test')).toBeInViewport();
});

test('reconnects after a drop', async ({ page }) => {
  await page.goto('/');
  await openDemoLab(page);
  await button(page, 'Drop the link').click();
  await expect(pill(page)).toHaveText('Reconnecting');
  await expect(pill(page)).toHaveText('demo');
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
  await button(page, 'Skip').click();
  await button(page, 'Connect').click();
  await expect(button(page, 'Connect piano over Bluetooth')).toBeVisible();
  await page.screenshot({ path: info.outputPath('pair.png'), fullPage: true });
  await button(page, 'Connect piano over Bluetooth').click();
  await expect(pill(page)).toHaveText('Finding piano');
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

test('the rewind test presses each button, and logs where the song went', async ({ page }, info) => {
  await page.goto('/');
  await openDemoLab(page);
  await button(page, 'Play or stop a song').click();
  await button(page, 'Addresses').click();
  await button(page, 'Start the rewind test').click();
  const test = page.getByRole('group', { name: 'Rewind test' });
  const log = page.getByRole('list', { name: 'Rewind test log' });
  await expect(test).toContainText('1 of 8: Forward once, while playing');
  await page.getByLabel('The last time it spoke').fill('40');
  await button(page, 'Press it now').click();
  await page.getByLabel('The next time it speaks').fill('50');
  // The question and every answer are on one page.
  for (const name of ['Went on as before', 'Another song', 'Stop the rewind test']) await expect(button(page, name)).toBeInViewport();
  await noSidewaysScroll(page);
  await page.screenshot({ path: info.outputPath('rewind-test.png') });
  await button(page, 'Jumped ahead').click();
  await expect(log).toContainText('Forward once, while playing: jumped ahead, from 40 to 50.');
  await expect(test).toContainText('2 of 8');
  await button(page, 'Stop the rewind test').click();
  await expect(button(page, 'Start the rewind test')).toBeInViewport();
  await expect(log.getByRole('listitem').last()).toHaveText('Stopped.');
});
