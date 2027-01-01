import { createAdminClient } from '../../scripts/supabase-admin.ts';
import { expect, signIn, test } from './auth';
import { addFreeSession, freeSessionCount } from './practicePage';

test('review opens an earlier named practice without starting a session', async ({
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
  const played = await admin.from('free_sessions').insert({
    user_id: user.id,
    practice_id: practice.data.id,
    started_at: new Date(Date.now() - 3600000).toISOString(),
    duration_seconds: 480,
    bpm: 88,
    beats_per_bar: 4,
    beat_unit: 4,
  });
  if (played.error) throw played.error;
  await addFreeSession(user, { startedAt: new Date(), seconds: 120 });
  await signIn(page, user, '/stats');
  const period = page.getByRole('radiogroup', { name: 'Period' });
  await period.getByText('All time', { exact: true }).click();
  await page.getByRole('button', { name: 'Review' }).click();
  await expect(page.getByText('Choose Week or Month to review your practice.')).toBeVisible();
  await period.getByText('Month', { exact: true }).click();
  const preview = page.getByLabel('Summary to copy');
  await expect(preview).toHaveValue(/Exercise 1 · Click · 4\/4 · 8 min · 88 BPM/);
  await expect(preview).not.toHaveValue(/Left hand/);
  await page.getByLabel('Include names and titles').check();
  await expect(preview).toHaveValue(/Left hand doubles/);
  await page.getByRole('link', { name }).click();
  await expect(page.getByRole('button', { name, exact: true })).toHaveAttribute(
    'aria-pressed',
    'true',
  );
  await freeSessionCount(user).toBe(2);
});
