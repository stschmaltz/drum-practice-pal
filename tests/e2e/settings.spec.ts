import { expect, signIn, test } from './auth';

// Unit 03 acceptance: change a setting on one device, see it on another after refresh.

test('a saved setting shows on a second device after refresh', async ({ user, browser }) => {
  // Two contexts have separate storage, so each is its own signed-in device.
  const laptopContext = await browser.newContext();
  const phoneContext = await browser.newContext();
  try {
    const laptop = await laptopContext.newPage();
    const phone = await phoneContext.newPage();
    await signIn(laptop, user, '/settings');
    await signIn(phone, user, '/settings');

    const phoneCountIn = phone.getByRole('radio', { name: '2 bars' });
    await expect(phone.getByRole('radio', { name: 'Off' })).toBeChecked();

    await laptop.getByRole('radio', { name: '2 bars' }).check();
    await laptop.getByRole('radio', { name: 'Before every loop repeat' }).check();
    await laptop.getByLabel('Mute the drum track by default').check();
    await laptop.getByLabel('Metronome volume').fill('35');
    await laptop.getByRole('button', { name: 'Save settings' }).click();
    await expect(laptop.getByRole('status').filter({ hasText: 'Saved' })).toBeVisible();

    await phone.reload();
    await expect(phoneCountIn).toBeChecked();
    await expect(phone.getByRole('radio', { name: 'Before every loop repeat' })).toBeChecked();
    await expect(phone.getByLabel('Mute the drum track by default')).toBeChecked();
    await expect(phone.getByLabel('Metronome volume')).toHaveValue('35');
  } finally {
    await laptopContext.close();
    await phoneContext.close();
  }
});

test('discarding edits restores the saved values', async ({ user, page }) => {
  await signIn(page, user, '/settings');
  const metronome = page.getByLabel('Metronome on when playback starts');
  await expect(metronome).toBeChecked();
  await metronome.uncheck();
  await page.getByRole('button', { name: 'Discard changes' }).click();
  await expect(metronome).toBeChecked();
  await expect(page.getByRole('button', { name: 'Save settings' })).toBeDisabled();
});

test('saved settings come back after signing out and in again', async ({ user, page }) => {
  await signIn(page, user, '/settings');
  await page.getByRole('radio', { name: '1 bar' }).check();
  await page.getByLabel('Metronome on when playback starts').uncheck();
  await page.getByRole('button', { name: 'Save settings' }).click();
  await expect(page.getByRole('status').filter({ hasText: 'Saved' })).toBeVisible();

  await page.getByRole('main').getByRole('button', { name: 'Sign out', exact: true }).click();
  await expect(page).toHaveURL(/\/login/);
  await signIn(page, user, '/settings');
  await expect(page.getByRole('radio', { name: '1 bar' })).toBeChecked();
  await expect(page.getByLabel('Metronome on when playback starts')).not.toBeChecked();
});

// Unit 20 batch 6 (13.05b): behind a connection that reports online and never answers,
// a write never lands and Sign out stays off. "Sign out anyway" says what is lost first.
test('with a save that never answers, Sign out anyway asks first, then signs out', async ({
  user,
  page,
}) => {
  await signIn(page, user, '/settings');
  // The save is carried off and never answered.
  await page.route('**/rest/v1/user_settings*', async (route) => {
    if (route.request().method() === 'GET') await route.continue();
  });
  await page.getByRole('radio', { name: '1 bar' }).check();
  await page.getByRole('button', { name: 'Save settings' }).click();

  const account = page.getByRole('main');
  await expect(account.getByRole('button', { name: 'Sign out', exact: true })).toBeDisabled();
  await expect(account.getByText('still on their way')).toBeVisible();
  await account.getByRole('button', { name: 'Sign out anyway' }).click();

  const question = page.getByRole('group', { name: 'Sign out anyway' });
  await expect(question).toBeFocused();
  await expect(question).toContainText("These haven't reached the server yet.");
  await expect(question.getByRole('listitem')).toHaveText(['A save that is still in progress']);
  // Asking signs nobody out (the magic link leaves a bare "#" on the address).
  expect(new URL(page.url()).pathname).toBe('/settings');

  await question.getByRole('button', { name: 'Keep waiting' }).click();
  await expect(question).toHaveCount(0);
  await expect(account.getByRole('button', { name: 'Sign out anyway' })).toBeFocused();

  await account.getByRole('button', { name: 'Sign out anyway' }).click();
  await question.getByRole('button', { name: 'Sign out and lose them' }).click();
  await expect(page).toHaveURL(/\/login/);
  await page.unrouteAll({ behavior: 'ignoreErrors' });
  await page.reload();
  await expect(page).toHaveURL(/\/login/);
});
