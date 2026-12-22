import { readFile } from 'node:fs/promises';
import { expect } from '@playwright/test';
import { button, nav, noSidewaysScroll, startDemo, test } from './helpers';

test('songs on the stick: give titles, find the place, and tap to play', async ({ page }, info) => {
  await startDemo(page);
  await nav(page, 'Songs');
  await expect(page.getByText('R068_001.wav')).toBeVisible();
  for (const [i, title] of ['Autumn Leaves', 'Blue Bossa', 'Misty', 'Wave'].entries()) {
    await button(page, 'Add a song').click();
    // On a phone the new row may be on the next page, which must turn by itself.
    await expect(page.getByLabel(`Title of song ${i + 1}`)).toBeInViewport();
    await page.getByLabel(`Title of song ${i + 1}`).pressSequentially(title);
    await page.getByLabel(`Title of song ${i + 1}`).press('Enter');
  }
  await expect(button(page, 'Add a song')).toBeInViewport({ ratio: 1 });
  await noSidewaysScroll(page);
  await page.screenshot({ path: info.outputPath('songs-edit.png') });
  await button(page, 'Done').click();

  // Keys cannot know which song the piano is on, so it asks first.
  await expect(page.getByRole('heading', { name: 'Tap the song you hear' })).toBeVisible();
  await expect(button(page, 'I hear nothing')).toBeEnabled();
  await expect(button(page, 'Play')).toBeHidden(); // it would play the recording in the piano
  await page.waitForTimeout(300); // colours fade in
  await page.screenshot({ path: info.outputPath('songs-find.png') });
  await button(page, 'I hear Autumn Leaves').click();

  await button(page, 'Play Misty').click();
  await expect(page.locator('.deck-state')).toHaveText('Playing');
  await expect(page.locator('.deck-title')).toHaveText('Misty');
  await expect(page.getByLabel('Time played')).not.toHaveText('0:00');
  for (const name of ['Stop', 'Previous', 'Next', 'Wrong song?', 'Play Wave']) await expect(button(page, name)).toBeInViewport({ ratio: 1 });
  await noSidewaysScroll(page);
  await page.screenshot({ path: info.outputPath('songs.png') });

  await button(page, 'Next').click();
  await expect(button(page, 'Stop Wave')).toBeVisible();
  await expect(button(page, 'Next')).toBeDisabled(); // the last one: the silent files come after it
  await nav(page, 'Home');
  await nav(page, 'Songs');
  await expect(button(page, 'Stop Wave')).toBeVisible();
  await button(page, 'Stop').click();
  await expect(page.locator('.deck-state')).toHaveText('Stopped');

  await button(page, 'Wrong song?').click();
  await button(page, 'I hear Blue Bossa').click();
  await expect(page.locator('.deck-title')).toHaveText('Blue Bossa');
});

test('after a reload Keys asks before it plays, and one tap says the piano stayed on', async ({ page }, info) => {
  await page.addInitScript(() => localStorage.setItem('keys.songs', JSON.stringify({ titles: ['Misty', 'Wave'], at: 1 })));
  await startDemo(page);
  await nav(page, 'Songs');
  await expect(page.getByRole('heading', { name: 'Tap the song you hear' })).toBeVisible();
  await expect(button(page, 'Still on Wave')).toBeInViewport({ ratio: 1 });
  await noSidewaysScroll(page);
  await page.waitForTimeout(300);
  await page.screenshot({ path: info.outputPath('songs-back.png') });
  await button(page, 'Still on Wave').click();
  await button(page, 'Play Wave').click();
  await expect(page.locator('.deck-state')).toHaveText('Playing');
});

test('titles are kept, and without a piano nothing can be played', async ({ page }) => {
  await page.addInitScript(() => {
    localStorage.setItem('keys.songs', JSON.stringify({ titles: ['Misty', ''], at: 0 }));
    localStorage.setItem('keys.settings', JSON.stringify({ introSeen: true }));
  });
  await page.goto('/');
  await nav(page, 'Songs');
  await expect(page.locator('.deck-state')).toHaveText('Not connected');
  await expect(button(page, 'Play Misty')).toBeDisabled();
  await expect(button(page, 'Play Song 2')).toBeDisabled();
});

/** Half a second of A4, as the 48 kHz, 24-bit WAV the piano refuses to play. */
function studioWav(): Buffer {
  const frames = 24_000;
  const wav = Buffer.alloc(44 + frames * 6);
  wav.write('RIFF', 0); wav.writeUInt32LE(36 + frames * 6, 4); wav.write('WAVEfmt ', 8); wav.writeUInt32LE(16, 16);
  wav.writeUInt16LE(1, 20); wav.writeUInt16LE(2, 22); wav.writeUInt32LE(48_000, 24); wav.writeUInt32LE(288_000, 28);
  wav.writeUInt16LE(6, 32); wav.writeUInt16LE(24, 34); wav.write('data', 36); wav.writeUInt32LE(frames * 6, 40);
  for (let i = 0; i < frames; i++) {
    const v = Math.round(Math.sin((2 * Math.PI * 440 * i) / 48_000) * 4_000_000);
    wav.writeIntLE(v, 44 + i * 6, 3); wav.writeIntLE(v, 47 + i * 6, 3);
  }
  return wav;
}

test('any song on this device becomes a file the piano can play', async ({ page }, info) => {
  // Without the share sheet, saving is a download.
  await page.addInitScript(() => { Object.defineProperty(navigator, 'canShare', { value: undefined }); localStorage.setItem('keys.settings', JSON.stringify({ introSeen: true })); });
  await page.goto('/');
  await nav(page, 'Songs'); // no piano needed: on an iPhone the stick is in its place
  await button(page, 'Add a song').click();
  await page.getByLabel('File for song 1').setInputFiles({ name: 'Autumn Leaves.wav', mimeType: 'audio/wav', buffer: studioWav() });
  await expect(page.getByLabel('Title of song 1')).toHaveValue('Autumn Leaves');
  const saving = page.waitForEvent('download');
  await expect(button(page, 'Save R068_001.wav')).toBeInViewport({ ratio: 1 });
  await button(page, 'Add a song').click();
  await noSidewaysScroll(page);
  await page.screenshot({ path: info.outputPath('songs-file.png') });
  await button(page, 'Save R068_001.wav').click();
  const saved = await saving;
  expect(saved.suggestedFilename()).toBe('R068_001.wav');
  const wav = await readFile(await saved.path());
  expect([wav.readUInt16LE(22), wav.readUInt32LE(24), wav.readUInt16LE(34)]).toEqual([2, 44_100, 16]);
  const frames = wav.readUInt32LE(40) / 4;
  expect(Math.abs(frames - 22_050)).toBeLessThan(50); // as long as before
  let crossings = 0;
  for (let i = 1; i < frames; i++) if (wav.readInt16LE(44 + (i - 1) * 4) < 0 && wav.readInt16LE(44 + i * 4) >= 0) crossings++;
  expect(Math.abs(crossings - 220)).toBeLessThanOrEqual(2); // and as high
  await expect(button(page, 'Save R068_001.wav')).toHaveText('Save again');

  await page.getByLabel('File for song 2').setInputFiles({ name: 'notes.mp3', mimeType: 'audio/mpeg', buffer: Buffer.from('not a song') });
  await expect(page.getByRole('alert')).toContainText('cannot read this file');
});

test('on iPhone a song goes to the share sheet as a WAV with its name', async ({ page }) => {
  await page.addInitScript(() => {
    const w = window as unknown as { shared: string[] };
    w.shared = [];
    Object.defineProperty(navigator, 'canShare', { value: () => true });
    Object.defineProperty(navigator, 'share', { value: async ({ files }: { files: File[] }) => { w.shared.push(`${files[0].name} ${files[0].type}`); if (w.shared.length === 1) throw new DOMException('', 'AbortError'); } });
    localStorage.setItem('keys.settings', JSON.stringify({ introSeen: true }));
  });
  await page.goto('/');
  await nav(page, 'Songs');
  await button(page, 'Add a song').click();
  await page.getByLabel('File for song 1').setInputFiles({ name: 'a.wav', mimeType: 'audio/wav', buffer: studioWav() });
  const save = button(page, 'Save R068_001.wav');
  await save.click();
  await expect(save).toHaveText('Save'); // closed without saving
  await save.click();
  await expect(save).toHaveText('Save again');
  expect(await page.evaluate(() => (window as unknown as { shared: string[] }).shared)).toEqual(['R068_001.wav audio/wav', 'R068_001.wav audio/wav']);
});
