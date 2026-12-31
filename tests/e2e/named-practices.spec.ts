import { test, expect } from './auth';
import {
  bpm,
  openFreePractice,
  shownBeat,
  startClick,
  stopClick,
  typeBpm,
} from './freePracticePage';
import { freeSessionCount, freeSessionsOf, navLink, shortSessions } from './practicePage';

test('a named warm-up follows the drummer to another device and keeps its time after deletion', async ({
  page,
  browser,
  user,
}) => {
  await shortSessions(page, 2);
  await openFreePractice(page, user);
  const picker = page.getByRole('group', { name: 'Working on' });
  await picker.getByRole('button', { name: 'New' }).click();
  await picker.getByRole('button', { name: 'Double strokes' }).click();
  const doubles = picker.getByRole('button', { name: 'Double strokes', exact: true });
  await expect(doubles).toHaveAttribute('aria-pressed', 'true');

  // A typed name and a duplicate typed with different casing must leave two choices.
  for (const name of ['My warm-up', 'double STROKES']) {
    await picker.getByRole('button', { name: 'New' }).click();
    await picker.getByLabel('Practice name').fill(name);
    await picker.getByRole('button', { name: 'Save' }).click();
    await expect(picker.getByRole('form')).toHaveCount(0);
  }
  await expect(doubles).toHaveAttribute('aria-pressed', 'true');
  await expect(picker.getByRole('button', { name: /^double strokes$/i })).toHaveCount(1);
  await expect(picker.getByRole('button', { name: 'My warm-up' })).toBeVisible();

  await typeBpm(page, '104');
  await startClick(page);
  await expect.poll(() => shownBeat(page)).not.toBeNull();
  await page.waitForTimeout(3000);
  await stopClick(page);
  await freeSessionCount(user).toBe(1);
  const before = await freeSessionsOf(user);
  expect(before[0]?.bpm).toBe(104);
  await typeBpm(page, '140');

  const second = await browser.newContext();
  try {
    const other = await second.newPage();
    await openFreePractice(other, user);
    await expect(
      other.getByRole('button', { name: 'Double strokes', exact: true }),
    ).toHaveAttribute('aria-pressed', 'true');
    await expect(bpm(other)).toHaveText('104');
    await expect(other.getByText(/Last time: 104 BPM/)).toBeVisible();
    await other.getByRole('button', { name: 'History' }).click();
    await expect(other.getByRole('listitem').filter({ hasText: '104 BPM' })).toBeVisible();

    await navLink(other, 'Stats').click();
    await expect(other.getByTestId('practice-time')).toContainText('Double strokes');
    const tempo = other.getByTestId('practice-tempo');
    await expect(tempo).toContainText('Double strokes');
    await expect(tempo).toContainText('104 BPM');
  } finally {
    await second.close();
  }

  await picker.getByRole('button', { name: /More actions for Double strokes/ }).click();
  await picker.getByRole('menuitem', { name: 'Delete' }).click();
  await picker
    .getByRole('group', { name: 'Delete practice' })
    .getByRole('button', { name: 'Delete' })
    .click();
  await expect(doubles).toHaveCount(0);
  await navLink(page, 'Stats').click();
  await expect(page.getByTestId('free-time')).toContainText('Free practice');
  await expect(page.getByTestId('practice-time')).toHaveCount(0);
  await expect(page.getByTestId('practice-tempo')).toHaveCount(0);
  expect(await freeSessionsOf(user)).toEqual(before);
});
