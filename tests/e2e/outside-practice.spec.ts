/// <reference lib="dom" />
import type { Page } from '@playwright/test';
import { createAdminClient } from '../../scripts/supabase-admin.ts';
import { expect, signIn, test, type E2eUser } from './auth';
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
  await expect(page.getByTestId('streak')).toContainText('2');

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
