/// <reference lib="dom" />
import { createAdminClient } from '../../scripts/supabase-admin.ts';
import { expect, signIn, test } from './auth';
import { bpm, meterGroup } from './freePracticePage';
import { playButton } from './playerPage';
import { addFreeSession, freeSessionCount } from './practicePage';

test('review opens the chosen meter of an earlier named practice without starting a session @one-size', async ({
  page,
  user,
}) => {
  const admin = createAdminClient();
  const name = 'Left hand doubles';
  const practice = await admin
    .from('free_practices')
    .insert({ user_id: user.id, name })
    .select('id')
    .single();
  if (practice.error) throw practice.error;
  const earlier = {
    user_id: user.id,
    practice_id: practice.data.id,
    started_at: new Date(Date.now() - 3600000).toISOString(),
    duration_seconds: 480,
    bpm: 88,
    beats_per_bar: 3,
    beat_unit: 4,
  };
  const played = await admin.from('free_sessions').insert([
    earlier,
    {
      ...earlier,
      started_at: new Date(Date.now() - 1800000).toISOString(),
      beats_per_bar: 4,
      bpm: 115,
    },
  ]);
  if (played.error) throw played.error;
  await addFreeSession(user, { startedAt: new Date(), seconds: 120 });
  await signIn(page, user, '/stats');
  const period = page.getByRole('radiogroup', { name: 'Period' });
  await period.getByText('All time', { exact: true }).click();
  await page.getByRole('button', { name: 'Review' }).click();
  await expect(page.getByText('Choose Week or Month to review your practice.')).toBeVisible();
  await period.getByText('Month', { exact: true }).click();
  const preview = page.getByLabel('Summary to copy');
  await expect(preview).toHaveValue(/Exercise 1 · Click · 3\/4 · 8 min · 88 BPM/);
  await expect(preview).not.toHaveValue(/Left hand/);
  await expect(page.getByRole('link', { name: 'Choose a routine' })).toHaveAttribute(
    'href',
    '/practice',
  );
  // Capture exactly what would leave the browser without touching the system clipboard.
  await page.evaluate(() => {
    let first = true;
    Object.defineProperty(navigator, 'clipboard', {
      value: {
        writeText: async (text: string) => {
          if (first) {
            first = false;
            await new Promise<void>((resolve) =>
              document.addEventListener('finish-copy', () => resolve(), { once: true }),
            );
          }
          document.documentElement.dataset.copied = text;
        },
      },
      configurable: true,
    });
  });
  const copied = () => page.evaluate(() => document.documentElement.dataset.copied);
  const copy = page.getByRole('button', { name: 'Copy summary' });
  const names = page.getByLabel('Include names and titles');
  await expect(preview).not.toHaveValue(/incomplete/);
  expect(await copied()).toBeUndefined();
  await copy.focus();
  await page.keyboard.press('Enter');
  await expect(copy).toBeDisabled();
  await expect(copy).toBeFocused();
  await page.keyboard.press('Enter');
  expect(await copied()).toBeUndefined();
  await page.evaluate(() => document.dispatchEvent(new Event('finish-copy')));
  await expect(copy).toBeEnabled();
  await expect(copy).toBeFocused();
  expect(await copied()).toBe(await preview.inputValue());
  // A sync status update changes the text but leaves the keyboard target in place.
  await page.context().setOffline(true);
  try {
    await expect(preview).toHaveValue(/Offline/);
    await expect(copy).toBeFocused();
    await expect(page.getByText('Summary copied.')).toHaveCount(0);
    await preview.focus();
  } finally {
    await page.context().setOffline(false);
  }
  await expect(preview).not.toHaveValue(/incomplete/);
  await expect(preview).toBeFocused();
  await names.check();
  await expect(preview).toHaveValue(/Left hand doubles/);
  expect(await copied()).not.toContain(name);
  await copy.click();
  expect(await copied()).toBe(await preview.inputValue());
  await period.getByText('Week', { exact: true }).click();
  await expect(names).not.toBeChecked();
  await expect(preview).not.toHaveValue(/Left hand/);
  await page.getByRole('link', { name: /Left hand doubles.*Exercise 1.*3\/4.*88 BPM/ }).click();
  await expect(page.getByRole('button', { name, exact: true })).toHaveAttribute(
    'aria-pressed',
    'true',
  );
  await expect(bpm(page)).toHaveText('88');
  await expect(meterGroup(page).getByRole('radio', { name: '3/4' })).toBeChecked();
  await expect(playButton(page)).toHaveText('Play');
  // The link is used once. A reload opens on the latest session, which has no name.
  await page.reload();
  await expect(page.getByRole('button', { name: 'Just practising' })).toHaveAttribute(
    'aria-pressed',
    'true',
  );
  await freeSessionCount(user).toBe(3);
});
