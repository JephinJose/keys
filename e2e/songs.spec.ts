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
