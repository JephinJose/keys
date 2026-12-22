import { readFile } from 'node:fs/promises';
import { expect, type Page } from '@playwright/test';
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
  for (const name of ['Pause', 'Stop', 'Previous', 'Rewind', 'Forward', 'Next', 'Wrong song?', 'Play Wave']) await expect(button(page, name)).toBeInViewport({ ratio: 1 });
  const volume = page.getByRole('slider', { name: 'Volume' });
  await expect(volume).toBeInViewport({ ratio: 1 });
  await volume.fill('30');
  await expect(page.locator('.volume output')).toHaveText('30');
  await noSidewaysScroll(page);
  await page.screenshot({ path: info.outputPath('songs.png') });

  const forward = (await button(page, 'Forward').boundingBox())!;
  await page.mouse.move(forward.x + 10, forward.y + 10);
  await page.mouse.down();
  await expect(page.locator('.deck-state')).toHaveText('Forward');
  await page.waitForTimeout(400);
  await page.screenshot({ path: info.outputPath('songs-forward.png') });
  await page.mouse.up();
  await expect(page.locator('.deck-state')).toHaveText('Playing');
  await expect(page.getByLabel('Time played')).toHaveText('-:--'); // the piano does not say where it went

  await button(page, 'Next').click();
  await expect(button(page, 'Pause Wave')).toBeVisible();
  await expect(button(page, 'Next')).toBeDisabled(); // the last one: the silent files come after it
  await nav(page, 'Home');
  await nav(page, 'Songs');
  await expect(button(page, 'Pause Wave')).toBeVisible();
  await expect(page.getByLabel('Time played')).not.toHaveText('0:00');
  await button(page, 'Pause').click();
  await expect(page.locator('.deck-state')).toHaveText('Paused');
  await expect(page.getByLabel('Time played')).not.toHaveText('0:00');
  await button(page, 'Stop').click();
  await expect(page.getByLabel('Time played')).toHaveText('0:00');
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
  await page.getByLabel('File for song 1', { exact: true }).setInputFiles({ name: 'Autumn Leaves.wav', mimeType: 'audio/wav', buffer: studioWav() });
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

  await page.getByLabel('File for song 2', { exact: true }).setInputFiles({ name: 'notes.mp3', mimeType: 'audio/mpeg', buffer: Buffer.from('not a song') });
  await expect(page.getByRole('alert')).toContainText('cannot read this file');
});

test('several songs chosen at once become rows of their own', async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem('keys.settings', JSON.stringify({ introSeen: true })));
  await page.goto('/');
  await nav(page, 'Songs');
  await button(page, 'Add a song').click();
  await page.getByLabel('File for song 1', { exact: true }).setInputFiles(['Misty', 'Wave', 'Blue Bossa'].map((name) => ({ name: `${name}.wav`, mimeType: 'audio/wav', buffer: studioWav() })));
  for (const [i, name] of ['Misty', 'Wave', 'Blue Bossa'].entries()) await expect(page.getByLabel(`Title of song ${i + 1}`)).toHaveValue(name);
  await expect(button(page, 'Save R068_003.wav')).toBeInViewport();
});

test('a song that Keys made has a playhead, until a jump leaves the place unknown', async ({ page }, info) => {
  await page.addInitScript(() => localStorage.setItem('keys.songs', JSON.stringify({ titles: ['Misty', 'Wave'], lengths: [8000, null], at: 0 })));
  await startDemo(page);
  await nav(page, 'Songs');
  await button(page, 'Still on Misty').click();
  const head = page.getByRole('slider', { name: 'Playhead' });
  await expect(head).toHaveAttribute('aria-valuetext', '0:00 of 0:08');
  await button(page, 'Play Misty').click();
  await expect(head).toHaveAttribute('aria-valuetext', '0:03 of 0:08');
  for (const name of ['Pause', 'Forward', 'Wrong song?']) await expect(button(page, name)).toBeInViewport({ ratio: 1 });
  await noSidewaysScroll(page);
  await page.screenshot({ path: info.outputPath('songs-playhead.png') });
  await button(page, 'Forward').click();
  await expect(head).toHaveAttribute('aria-valuetext', 'Not known after a jump');
  await button(page, 'Stop').click();
  await expect(head).toHaveAttribute('aria-valuetext', '0:00 of 0:08');
  await button(page, 'Next').click();
  await expect(head).toHaveCount(0); // Keys never had this one's file

  await button(page, 'Edit list').click();
  await page.getByLabel('File for song 2', { exact: true }).setInputFiles({ name: 'Wave.wav', mimeType: 'audio/wav', buffer: studioWav() });
  await expect(button(page, 'Save R068_002.wav')).toBeVisible();
  await button(page, 'Done').click();
  await expect(head).toHaveCount(1);
});

/** Presses on the playhead at one share of its length, moves to another, and lets go. */
const dragPlayhead = async (page: Page, from: number, to: number) => {
  const box = (await page.locator('.deck-track').boundingBox())!;
  const y = box.y + box.height / 2;
  await page.mouse.move(box.x + box.width * from, y);
  await page.mouse.down();
  await page.mouse.move(box.x + box.width * to, y, { steps: 4 });
  await page.mouse.up();
};

test('the playhead can be dragged, and the song follows', async ({ page }, info) => {
  await page.addInitScript(() => localStorage.setItem('keys.songs', JSON.stringify({ titles: ['Misty'], lengths: [180_000], at: 0, jump: { on: 3000, back: 3000 } })));
  await startDemo(page);
  await nav(page, 'Songs');
  await button(page, 'Still on Misty').click();
  await button(page, 'Play Misty').click();
  await expect(button(page, 'Pause')).toBeVisible();
  const head = page.getByRole('slider', { name: 'Playhead' });
  await dragPlayhead(page, 0.05, 0.25);
  await expect(head).toHaveAttribute('aria-valuetext', /^0:4\d of 3:00$/);
  await expect(page.getByText('Playing', { exact: true })).toBeVisible();
  await page.screenshot({ path: info.outputPath('songs-dragged.png') });
  await button(page, 'Pause').click();
  await dragPlayhead(page, 0.25, 0.1);
  await expect(page.getByText('Paused', { exact: true })).toBeVisible();
  await expect(head).toHaveAttribute('aria-valuetext', /^0:(1[6-9]|2[01]) of 3:00$/);
  const before = await head.getAttribute('aria-valuetext');
  await head.press('ArrowRight');
  await expect(head).not.toHaveAttribute('aria-valuetext', before!);
  await button(page, 'Forward').click();
  await expect(head).toHaveAttribute('aria-valuetext', /^0:2\d of 3:00$/); // a tap keeps the time too
});

test('before the first drag Keys asks to measure the jumps, and can be stopped', async ({ page }, info) => {
  await page.addInitScript(() => localStorage.setItem('keys.songs', JSON.stringify({ titles: ['Misty'], lengths: [180_000], at: 0 })));
  await startDemo(page);
  await nav(page, 'Songs');
  await button(page, 'Still on Misty').click();
  await dragPlayhead(page, 0, 0.5);
  await expect(button(page, 'Measure')).toBeInViewport({ ratio: 1 });
  await page.screenshot({ path: info.outputPath('songs-measure.png') });
  await button(page, 'Not now').click();
  await expect(button(page, 'Forward')).toBeVisible();
  await dragPlayhead(page, 0, 0.5);
  await button(page, 'Measure').click();
  await expect(page.getByText('Measuring', { exact: true })).toBeVisible();
  await button(page, 'Cancel').click();
  await expect(page.getByText('Stopped', { exact: true })).toBeVisible();
  await expect(page.getByRole('slider', { name: 'Playhead' })).toHaveAttribute('aria-valuetext', '0:00 of 3:00');
});

test('a copied song file can be pasted, into its row or as new songs', async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem('keys.settings', JSON.stringify({ introSeen: true })));
  await page.goto('/');
  await nav(page, 'Songs');
  await button(page, 'Add a song').click();
  const paste = (selector: string, names: string[]) => page.evaluate(({ selector, names, bytes }) => {
    const data = new DataTransfer();
    for (const name of names) data.items.add(new File([new Uint8Array(bytes)], name, { type: 'audio/wav' }));
    document.querySelector(selector)!.dispatchEvent(new ClipboardEvent('paste', { clipboardData: data, bubbles: true, cancelable: true }));
  }, { selector, names, bytes: [...studioWav()] });
  await paste('[data-song="0"] input', ['Misty.wav']);
  await expect(button(page, 'Save R068_001.wav')).toBeVisible();
  await expect(page.getByLabel('Title of song 1')).toHaveValue('Misty');
  await paste('body', ['Wave.wav', 'Blue Bossa.wav']);
  await expect(page.getByLabel('Title of song 2')).toHaveValue('Wave');
  await expect(page.getByLabel('Title of song 3')).toHaveValue('Blue Bossa');
  await expect(button(page, 'Save R068_003.wav')).toBeInViewport();
});

test('Paste is offered only where a browser passes a copied song on', async ({ page, browser }) => {
  await page.goto('/');
  await page.evaluate(() => localStorage.setItem('keys.settings', JSON.stringify({ introSeen: true })));
  await page.reload();
  await nav(page, 'Songs');
  await button(page, 'Add a song').click();
  await expect(button(page, 'Paste file for song 1')).toBeVisible();

  const iphone = await browser.newPage({ userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_7 like Mac OS X) AppleWebKit/605.1.15', viewport: page.viewportSize()! });
  await iphone.addInitScript(() => localStorage.setItem('keys.settings', JSON.stringify({ introSeen: true })));
  await iphone.goto(page.url());
  await nav(iphone, 'Songs');
  await button(iphone, 'Add a song').click();
  await expect(iphone.getByLabel('File for song 1', { exact: true })).toBeAttached();
  await expect(button(iphone, 'Paste file for song 1')).toHaveCount(0);
  await iphone.close();
});

test('the list turns in whole pages, and follows the song', async ({ page }, info) => {
  await page.addInitScript(() => localStorage.setItem('keys.songs', JSON.stringify({ titles: Array.from({ length: 23 }, (_, i) => `Tune ${i + 1}`), at: 0 })));
  await startDemo(page);
  await nav(page, 'Songs');
  await button(page, 'Still on Tune 1').click();
  const rows = page.locator('.rows li:visible');
  const panel = page.locator('.record-files');
  const seen: string[] = [];
  for (;;) {
    const box = (await panel.boundingBox())!;
    for (const row of await rows.all()) {
      const r = (await row.boundingBox())!;
      expect(r.y + r.height).toBeLessThanOrEqual(box.y + box.height); // never half a row
      seen.push((await row.locator('.row-words').innerText()));
    }
    const next = button(page, 'Next page');
    if (await next.isDisabled()) break;
    await next.click();
  }
  expect(seen).toEqual(Array.from({ length: 23 }, (_, i) => `Tune ${i + 1}`));
  await noSidewaysScroll(page);
  await page.screenshot({ path: info.outputPath('songs-pages.png') });
  await button(page, 'Next').click(); // chooses Tune 2: back to its page
  await expect(button(page, 'Play Tune 2')).toBeVisible();
  await button(page, 'Edit list').click();
  await button(page, 'Add a song').click();
  await expect(page.getByLabel('Title of song 24')).toBeInViewport({ ratio: 1 });
  await page.screenshot({ path: info.outputPath('songs-edit-pages.png') });
});

test('Utilities leads to Songs and Settings, and Back returns to it', async ({ page }, info) => {
  await startDemo(page);
  await nav(page, 'Utilities');
  await page.screenshot({ path: info.outputPath('utilities.png') });
  for (const place of ['Songs', 'Settings'] as const) {
    await page.locator('.utilities').getByRole('button', { name: place, exact: true }).click();
    await expect(page.getByRole('heading', { name: place, level: 1 })).toBeAttached();
    await expect(page.getByRole('navigation', { name: 'Main' }).getByRole('button', { name: 'Utilities' })).toHaveAttribute('aria-current', 'page');
    await button(page, 'Back').click();
    await expect(page.locator('.utilities')).toBeVisible();
  }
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
  await page.getByLabel('File for song 1', { exact: true }).setInputFiles({ name: 'a.wav', mimeType: 'audio/wav', buffer: studioWav() });
  const save = button(page, 'Save R068_001.wav');
  await save.click();
  await expect(save).toHaveText('Save'); // closed without saving
  await save.click();
  await expect(save).toHaveText('Save again');
  expect(await page.evaluate(() => (window as unknown as { shared: string[] }).shared)).toEqual(['R068_001.wav audio/wav', 'R068_001.wav audio/wav']);
});
