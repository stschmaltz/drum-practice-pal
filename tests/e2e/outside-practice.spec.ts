/// <reference lib="dom" />
import type { Page } from '@playwright/test';
import { createAdminClient } from '../../scripts/supabase-admin.ts';
import { appUrl, expect, signIn, test, type E2eUser } from './auth';
import { persistedCacheHasQueries, persistedCacheHolds } from './deviceCache';
import { navLink } from './practicePage';

// Unit 22: practice done away from the app, added by hand on the Stats page,
// counts toward the streak and the time, and is put right by deleting it.

const admin = createAdminClient();

async function outsideRowsOf(user: E2eUser) {
  const { data, error } = await admin
    .from('outside_practice')
    .select('id, practised_on, minutes, note')
    .eq('user_id', user.id)
    .order('practised_on');
  if (error) throw error;
  return data;
}

/** A local day as Postgres writes a date, `daysBack` before this machine's today (the browser's). */
function localDay(daysBack: number): string {
  const now = new Date();
  const day = new Date(now.getFullYear(), now.getMonth(), now.getDate() - daysBack);
  const pad = (value: number) => String(value).padStart(2, '0');
  return `${day.getFullYear()}-${pad(day.getMonth() + 1)}-${pad(day.getDate())}`;
}

const addPracticeButton = (page: Page) => page.getByRole('button', { name: 'Add practice' });
const form = (page: Page) => page.getByRole('form', { name: 'Add practice' });

/** Chooses or types a time in the open form and saves it. */
async function addPractice(
  page: Page,
  { day, time, note }: { day?: 'Yesterday'; time: string; note?: string },
) {
  await addPracticeButton(page).click();
  await expect(form(page)).toBeFocused();
  // Radios are visually hidden inside their labels: the label is what takes the tap.
  if (day) await form(page).locator('label', { hasText: day }).click();
  if (/^\d+ min$/.test(time)) await form(page).locator('label', { hasText: time }).click();
  else await form(page).getByRole('textbox', { name: 'Or type a time' }).fill(time);
  if (note) await form(page).getByRole('textbox', { name: 'What (optional)' }).fill(note);
  await form(page).getByRole('button', { name: 'Save' }).click();
  await expect(form(page)).toHaveCount(0);
}

test('a new user starts a streak from Stats, adds an earlier day and deletes a mistake', async ({
  page,
  user,
}) => {
  await signIn(page, user, '/stats');
  // No songs, no sessions: the empty state offers it.
  await expect(page.getByText(/No practice yet/)).toBeVisible();
  await addPractice(page, { time: '30 min', note: 'Drumeo: paradiddles' });

  await expect(page.getByTestId('total-time')).toHaveText('30 min');
  await expect(page.getByTestId('streak-line')).toHaveText('On a 1-day streak. Your longest yet.');
  await expect(addPracticeButton(page)).toBeFocused();
  expect(await outsideRowsOf(user)).toEqual([
    expect.objectContaining({
      practised_on: localDay(0),
      minutes: 30,
      note: 'Drumeo: paradiddles',
    }),
  ]);

  // Yesterday, typed, keeps the streak going into today.
  await addPractice(page, { day: 'Yesterday', time: '1h 30' });
  await expect(page.getByTestId('total-time')).toHaveText('2 h');
  await expect(page.getByTestId('streak-line')).toHaveText('On a 2-day streak. Your longest yet.');
  await expect(page.getByTestId('song-time')).toHaveText(['Outside the app2 h']);
  await expect(page.getByTestId('added-entry')).toHaveText([
    'Today · 30 min · Drumeo: paradiddlesDelete',
    'Yesterday · 1 h 30 minDelete',
  ]);

  // The flame on Songs counts it too.
  await navLink(page, 'Songs').click();
  const streak = page.getByTestId('streak');
  await expect(streak.getByText('2 days')).toBeVisible();
  if (test.info().project.use.hasTouch) await streak.tap();
  else await streak.hover();
  const calendar = page.getByTestId('practice-heatmap');
  await expect(calendar).toBeInViewport({ ratio: 1 });
  // From the first day practised, yesterday: in last week when today is a Monday.
  await expect(calendar).toHaveAccessibleName(
    `Practised on 2 days ${new Date().getDay() === 1 ? 'in the last 2 weeks' : 'this week'}.`,
  );
  await expect(calendar.locator('title')).toHaveCount(2);
  if (test.info().project.use.hasTouch) {
    await streak.tap();
  } else {
    await streak.click();
    await page.getByTestId('heatmap-days').click();
    await expect(calendar).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(streak).toBeFocused();
  }
  await expect(calendar).toBeHidden();

  // A typo: yesterday's put right by deleting it.
  await navLink(page, 'Stats').click();
  await page.getByRole('button', { name: /^Delete Yesterday/ }).click();
  const question = page.getByRole('group', { name: /^Delete Yesterday/ });
  await expect(question).toBeFocused();
  await question.getByRole('button', { name: 'Delete' }).click();
  await expect(page.getByTestId('added-entry')).toHaveText([
    'Today · 30 min · Drumeo: paradiddlesDelete',
  ]);
  await expect(page.getByTestId('total-time')).toHaveText('30 min');
  await expect(page.getByTestId('streak-line')).toHaveText('On a 1-day streak. Your longest yet.');
  await expect.poll(async () => (await outsideRowsOf(user)).length).toBe(1);
});

test('refuses a time that isn’t one, and adds nothing', async ({ page, user }) => {
  await signIn(page, user, '/stats');
  await addPracticeButton(page).click();
  await form(page).getByRole('textbox', { name: 'Or type a time' }).fill('a while');
  await form(page).getByRole('button', { name: 'Save' }).click();
  await expect(form(page).getByText('Type a time like 90, 1h 30 or 1:30.')).toBeVisible();
  await form(page).getByRole('textbox', { name: 'Or type a time' }).fill('25h');
  await form(page).getByRole('button', { name: 'Save' }).click();
  await expect(form(page).getByText('Add a day or less (24 h at most).')).toBeVisible();
  expect(await outsideRowsOf(user)).toEqual([]);
});

test('offline, "Add practice" is off and says why', async ({ page, user, context }) => {
  await signIn(page, user, '/stats');
  await expect(addPracticeButton(page)).toBeEnabled();
  await context.setOffline(true);
  try {
    await expect(addPracticeButton(page)).toBeDisabled();
    await expect(page.getByText('Adding practice needs a connection.')).toBeVisible();
  } finally {
    await context.setOffline(false);
  }
  await expect(addPracticeButton(page)).toBeEnabled();
});

// Unit 22 acceptance (Test stage): an entry stays on its day after the device's zone changes,
// from a fresh read and from the cache restored with every read refused. Fixed offsets, far
// apart (POSIX signs: Etc/GMT-14 is UTC+14, Etc/GMT+12 is UTC-12), so the two devices' days
// differ at any hour; nothing here depends on the window's size.
test('an entry stays on its day in another time zone, read fresh and from the cache', async ({
  browser,
  user,
}, testInfo) => {
  test.skip(testInfo.project.name !== 'desktop', 'nothing here depends on the size');
  // Four days before UTC's today: in the past in both zones, and shown as a date in both.
  const now = new Date();
  const day = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() - 4));
  const practisedOn = day.toISOString().slice(0, 10);
  const { error } = await admin.from('outside_practice').insert({
    user_id: user.id,
    practised_on: practisedOn,
    minutes: 17,
    note: 'Pad in another zone',
  });
  if (error) throw error;

  /** The day the entry is listed on, and the daily bars' minutes on that day. */
  async function whereItIs(page: Page) {
    await expect(page.getByTestId('added-entry')).toHaveCount(1);
    // The two devices can already be in different years on New Year's Eve.
    const year = await page.evaluate(() => new Date().getFullYear());
    const label = day.toLocaleDateString('en-US', {
      month: 'short',
      year: day.getUTCFullYear() === year ? undefined : 'numeric',
      day: 'numeric',
      timeZone: 'UTC',
    });

    const entry = await page.getByTestId('added-entry').textContent();
    const minutesThatDay = await page
      .getByRole('table', { name: 'Minutes practised per day' })
      .evaluate(
        (table, wanted) =>
          Array.from(table.querySelectorAll('tr'))
            .map((row) =>
              Array.from(row.querySelectorAll('th, td')).map((cell) => cell.textContent),
            )
            .find((cells) => cells[0] === wanted)?.[1] ?? null,
        label,
      );
    return { entry, minutesThatDay, label };
  }
  async function expectOnItsDay(page: Page) {
    const { label, ...actual } = await whereItIs(page);
    expect(actual).toEqual({
      entry: `${label} · 17 min · Pad in another zoneDelete`,
      minutesThatDay: '17 min',
    });
  }

  const east = await browser.newContext({ timezoneId: 'Etc/GMT-14' });
  const west = await browser.newContext({ timezoneId: 'Etc/GMT+12' });
  let restored: Awaited<ReturnType<typeof browser.newContext>> | null = null;
  try {
    const eastPage = await east.newPage();
    await signIn(eastPage, user, '/stats');
    expect(await eastPage.evaluate(() => Intl.DateTimeFormat().resolvedOptions().timeZone)).toBe(
      'Etc/GMT-14',
    );
    await expectOnItsDay(eastPage);

    // Another device, fourteen hours behind UTC, reads it fresh.
    const westPage = await west.newPage();
    await signIn(westPage, user, '/stats');
    expect(await westPage.evaluate(() => Intl.DateTimeFormat().resolvedOptions().timeZone)).toBe(
      'Etc/GMT+12',
    );
    await expectOnItsDay(westPage);

    // The east device's own cache, carried to the west zone, with no read answered.
    await persistedCacheHolds(eastPage, 'Pad in another zone');
    // Both lists Stats reads, every session and every loop (`sessionKeys.every`,
    // `loopKeys.practice`): with only the first kept, the restored page asks for
    // the loops, is refused, and says it couldn't load (22 QA issue 1).
    await persistedCacheHasQueries(eastPage, [
      ['practice-sessions', user.id, 'every'],
      ['loops', user.id, 'practice'],
    ]);
    restored = await browser.newContext({
      timezoneId: 'Etc/GMT+12',
      storageState: await east.storageState({ indexedDB: true }),
    });
    let refused = 0;
    await restored.route('**/rest/v1/**', (route) => {
      refused += 1;
      return route.abort('connectionfailed');
    });
    const restoredPage = await restored.newPage();
    await restoredPage.goto(appUrl('/stats'));
    await expectOnItsDay(restoredPage);
    // What is drawn is the cache: the page did ask, and every read was refused.
    expect(refused).toBeGreaterThan(0);
  } finally {
    await restored?.close();
    await east.close();
    await west.close();
  }
});
