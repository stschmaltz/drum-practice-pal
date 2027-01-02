import { expect, signIn, test } from './auth';
import { navLink, sessionsOf } from './practicePage';
import {
  everyKindOfEntry,
  EVERY_KIND_LINES,
  leaveInOutbox,
  outboxRows,
  writesNeverAnswer,
} from './unsentPage';

// Unit 03 acceptance: change a setting on one device, see it on another after refresh.

test('a saved setting shows on a second device after refresh @one-size', async ({
  user,
  browser,
}) => {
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

test('discarding edits restores the saved values @one-size', async ({ user, page }) => {
  await signIn(page, user, '/settings');
  const metronome = page.getByLabel('Metronome on when playback starts');
  await expect(metronome).toBeChecked();
  await metronome.uncheck();
  await page.getByRole('button', { name: 'Discard changes' }).click();
  await expect(metronome).toBeChecked();
  await expect(page.getByRole('button', { name: 'Save settings' })).toBeDisabled();
});

test('saved settings come back after signing out and in again @one-size', async ({
  user,
  page,
}) => {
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
test('with a save that never answers, Sign out anyway asks first, then signs out @one-size', async ({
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

// Unit 20 batch 6 (13.05b), with queued writes of every kind left by an earlier page: the
// list says each in its own words, nothing goes before the confirm, and the confirm takes
// only this device's copy of them.
test('Sign out anyway names every kind of write waiting, deletes nothing until it is confirmed, and is locked offline @one-size', async ({
  user,
  page,
  context,
  viewport,
}) => {
  await signIn(page, user, '/settings');
  await writesNeverAnswer(context);
  const entries = everyKindOfEntry(user.id);
  await leaveInOutbox(page, entries);
  // The next page finds them at its start, as after a closed tab, and can't get them through.
  await page.reload();

  const account = page.getByRole('main');
  const signOut = account.getByRole('button', { name: 'Sign out', exact: true });
  const opener = account.getByRole('button', { name: 'Sign out anyway' });
  await expect(opener).toBeVisible();
  await expect(signOut).toBeDisabled();

  // The sidebar (from 768 px) has no room to ask: it points here.
  const sidebarLink = page.getByRole('link', { name: 'Sign out anyway, in Settings' });
  if ((viewport?.width ?? 0) >= 768) {
    await navLink(page, 'Stats').click();
    await expect(page.getByRole('heading', { name: 'Stats' })).toBeVisible();
    await sidebarLink.click();
    await expect(page.getByRole('heading', { name: 'Settings' })).toBeVisible();
    expect(new URL(page.url()).pathname).toBe('/settings');
    // QA fix round 1 (issue 5): it lands on the button it names, at the foot of the page,
    // focused and all on screen; and again when pressed on Settings itself.
    await expect(opener).toBeFocused();
    await expect(opener).toBeInViewport({ ratio: 1 });
    await page.getByRole('heading', { name: 'Settings' }).scrollIntoViewIfNeeded();
    await sidebarLink.click();
    await expect(opener).toBeFocused();
    await expect(opener).toBeInViewport({ ratio: 1 });
    // Going there asked nothing and signed nobody out.
    await expect(page.getByRole('group', { name: 'Sign out anyway' })).toHaveCount(0);
  } else {
    await expect(sidebarLink).toHaveCount(0);
  }

  await opener.click();
  const question = page.getByRole('group', { name: 'Sign out anyway' });
  await expect(question).toBeFocused();
  await expect(question.getByRole('listitem')).toHaveText(EVERY_KIND_LINES);
  expect(await outboxRows(page)).toHaveLength(entries.length);
  // QA fix round 1 (issue 6): the whole question is on screen as it opens, both buttons
  // included, and on a phone above the tab bar, which lies over the window's foot.
  await expect(async () => {
    const box = (await question.boundingBox())!;
    const tabs = await page.locator('[data-bottom-tabs]').boundingBox();
    const foot = tabs && tabs.height > 0 ? tabs.y : (viewport?.height ?? 0);
    expect(box.y).toBeGreaterThanOrEqual(0);
    expect(box.y + box.height).toBeLessThanOrEqual(foot);
  }).toPass({ timeout: 5_000 });
  // QA issue 7: the warning and the list are what the focused group is described by.
  await expect(question).toHaveAccessibleDescription(/haven't reached the server yet/);
  await expect(question).toHaveAccessibleDescription(new RegExp(EVERY_KIND_LINES[0]!));

  // "Keep waiting" changes nothing and gives focus back.
  await question.getByRole('button', { name: 'Keep waiting' }).click();
  await expect(question).toHaveCount(0);
  await expect(opener).toBeFocused();
  expect(await outboxRows(page)).toHaveLength(entries.length);
  expect(new URL(page.url()).pathname).toBe('/settings');

  // Offline with the question open: the confirm is locked where it stands, and a press does nothing.
  await opener.click();
  const confirm = question.getByRole('button', { name: 'Sign out and lose them' });
  await confirm.focus();
  await context.setOffline(true);
  await expect(confirm).toHaveAttribute('aria-disabled', 'true');
  await expect(confirm).toBeFocused();
  await confirm.click({ force: true });
  await page.waitForTimeout(500);
  expect(new URL(page.url()).pathname).toBe('/settings');
  expect(await outboxRows(page)).toHaveLength(entries.length);
  // And closed again offline, the opener is locked too.
  await question.getByRole('button', { name: 'Keep waiting' }).click();
  await expect(opener).toHaveAttribute('aria-disabled', 'true');
  await opener.click({ force: true });
  await expect(question).toHaveCount(0);
  await context.setOffline(false);
  await expect(opener).not.toHaveAttribute('aria-disabled', 'true');

  // The confirm: signed out, and only then is the device's copy gone. A connection that
  // never answers doesn't answer the server's revoke either (20 batch 6 Review): the device
  // is signed out before that request is sent, and the delete doesn't wait for it.
  await context.route('**/auth/v1/logout*', () => {});
  await opener.click();
  await expect(question.getByRole('listitem')).toHaveText(EVERY_KIND_LINES);
  await confirm.click();
  await expect(page).toHaveURL(/\/login/);
  await expect.poll(async () => (await outboxRows(page)).length).toBe(0);

  // Lost as said: signing in again sends none of it.
  await context.unrouteAll({ behavior: 'ignoreErrors' });
  await signIn(page, user, '/settings');
  await expect(signOut).toBeEnabled();
  await page.waitForTimeout(1_500);
  expect(await sessionsOf(user)).toEqual([]);
  expect(await outboxRows(page)).toEqual([]);
});

// 20 batch 6, QA after fix round 1, new issue 1: with Settings never read on this device the
// link lands on a short page ("Loading settings…"), and the form then appears above the
// focused button. It is brought on screen again as the page grows.
test('"Sign out anyway, in Settings" keeps its button on screen when the settings form arrives after it has landed', async ({
  user,
  page,
  context,
  viewport,
}) => {
  test.skip((viewport?.width ?? 0) < 768, 'the sidebar, and its link, are from 768 px');
  // Stats reads no settings, so nothing of them is cached when the link is pressed.
  await signIn(page, user, '/stats');
  await writesNeverAnswer(context);
  await leaveInOutbox(page, everyKindOfEntry(user.id));
  await page.reload();
  // The settings read answers well after the button has taken focus.
  let settingsRead = false;
  await page.route('**/rest/v1/user_settings*', async (route) => {
    if (route.request().method() !== 'GET') return;
    await new Promise((resolve) => setTimeout(resolve, 1_000));
    settingsRead = true;
    await route.continue();
  });

  await page.getByRole('link', { name: 'Sign out anyway, in Settings' }).click();
  const opener = page.getByRole('main').getByRole('button', { name: 'Sign out anyway' });
  await expect(opener).toBeFocused();
  // The form is in, and it is taller than the window: the button would be below its foot.
  await expect(page.getByRole('button', { name: 'Save settings' })).toBeVisible();
  expect(settingsRead).toBe(true);
  expect(
    await page.evaluate(() => document.documentElement.scrollHeight > window.innerHeight),
  ).toBe(true);
  await expect(opener).toBeFocused();
  await expect(opener).toBeInViewport({ ratio: 1 });
  await context.unrouteAll({ behavior: 'ignoreErrors' });
});

test("Sign out anyway leaves another user's writes on the device where they are @one-size", async ({
  user,
  page,
  context,
}) => {
  await signIn(page, user, '/settings');
  await writesNeverAnswer(context);
  const mine = everyKindOfEntry(user.id);
  // Someone who used this device before: no account of theirs is needed for rows to be here.
  const theirId = crypto.randomUUID();
  const theirs = everyKindOfEntry(theirId).slice(0, 2);
  await leaveInOutbox(page, [...mine, ...theirs]);
  await page.reload();

  const account = page.getByRole('main');
  await account.getByRole('button', { name: 'Sign out anyway' }).click();
  const question = page.getByRole('group', { name: 'Sign out anyway' });
  // Only this user's are counted.
  await expect(question.getByRole('listitem')).toHaveText(EVERY_KIND_LINES);
  await question.getByRole('button', { name: 'Sign out and lose them' }).click();
  await expect(page).toHaveURL(/\/login/);
  await expect
    .poll(async () => (await outboxRows(page)).map((row) => row.userId))
    .toEqual([theirId, theirId]);
  await context.unrouteAll({ behavior: 'ignoreErrors' });
});
