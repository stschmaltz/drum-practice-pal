/// <reference lib="dom" />
import { test, expect } from './auth';
import {
  bpm,
  FREE_CONTROLS,
  only,
  openFreePractice,
  placedParts,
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
  const form = picker.getByRole('form', { name: 'New practice' });
  const fine = await page.evaluate(() => window.matchMedia('(pointer: fine)').matches);
  await expect(fine ? form.getByLabel('Practice name') : form).toBeFocused();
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

test('similar names can be inspected and the chosen name read in full offline', async ({
  page,
  context,
  user,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await openFreePractice(page, user);
  const picker = page.getByRole('group', { name: 'Working on' });
  const names = [
    'Double strokes across snare and rack tom with accents on 1',
    'Double strokes across snare and rack tom with accents on 2',
  ];
  for (const name of names) {
    await picker.getByRole('button', { name: 'New' }).click();
    await picker.getByLabel('Practice name').fill(name);
    await picker.getByRole('button', { name: 'Save' }).click();
    await expect(picker.getByRole('form')).toHaveCount(0);
  }
  await context.setOffline(true);
  try {
    const add = picker.getByRole('button', { name: 'New' });
    await expect(add).toBeDisabled();
    await add.focus();
    await expect(add).toBeFocused();
    await add.press('Enter');
    await expect(picker.getByRole('form')).toHaveCount(0);
    const all = picker.getByRole('button', { name: 'All', exact: true });
    await expect(all).toBeVisible();
    await all.click();
    // An accessible name or a title can still be clipped on the touch screen.
    const fullyDrawn = (name: string) =>
      picker
        .getByText(name, { exact: true })
        .evaluateAll((elements) =>
          elements.some(
            (el) =>
              el.clientHeight > 0 &&
              el.scrollHeight <= el.clientHeight &&
              el.scrollWidth <= el.clientWidth,
          ),
        );
    for (const name of names) await expect.poll(() => fullyDrawn(name)).toBe(true);
    const first = picker.getByRole('button', { name: names[0]!, exact: true });
    await first.click();
    await expect(first).toHaveAttribute('aria-pressed', 'true');
    await expect(all).toHaveAttribute('aria-expanded', 'false');
    await expect.poll(() => fullyDrawn(names[0]!)).toBe(true);
    await expect(page.getByRole('button', { name: 'Play', exact: true })).toBeInViewport({
      ratio: 1,
    });
  } finally {
    await context.setOffline(false);
  }
});

test('the first Pause of a new name moves no control, and a name that fits on two lines is said once', async ({
  page,
  user,
}) => {
  await shortSessions(page, 1);
  await page.setViewportSize({ width: 390, height: 844 });
  await openFreePractice(page, user);
  const picker = page.getByRole('group', { name: 'Working on' });
  // The third name leaves each a third of the row, where this one takes two lines, all drawn.
  for (const name of ['Doubles', 'Flams', 'Three on one pedal']) {
    await picker.getByRole('button', { name: 'New' }).click();
    await picker.getByLabel('Practice name').fill(name);
    await picker.getByRole('button', { name: 'Save' }).click();
    await expect(picker.getByRole('form')).toHaveCount(0);
  }
  const label = picker.getByText('Three on one pedal', { exact: true });
  await expect.poll(() => label.first().evaluate((el) => el.clientHeight)).toBeGreaterThan(30);
  await expect(label).toHaveCount(1);

  const before = await placedParts(page);
  await startClick(page);
  await expect.poll(() => shownBeat(page)).not.toBeNull();
  await page.waitForTimeout(2000);
  await stopClick(page);
  await expect(page.getByText(/^Last time:/)).toBeVisible();
  expect(only(await placedParts(page), FREE_CONTROLS)).toEqual(only(before, FREE_CONTROLS));
});
