/// <reference lib="dom" />
import type { Page } from '@playwright/test';
import { test, expect } from './auth';
import {
  openFreePractice,
  bpm,
  refuseSessions,
  volumeSlider,
  SMALL_WINDOW_SIZES,
  ONE_WINDOW_SIZES,
} from './freePracticePage';
import {
  chooseCountIn,
  playButton,
  recordStatuses,
  recordedStatuses,
  viewport,
} from './playerPage';
import { freeSessionCount, shortSessions } from './practicePage';

const press = (page: Page, name: string) => page.getByRole('button', { name, exact: true }).click();
const timer = (page: Page) => page.getByRole('timer');

test('move from a timed warm-up to a backing, then return to the actual ending click', async ({
  page,
  user,
}) => {
  await shortSessions(page, 2);
  await openFreePractice(page, user);
  await press(page, 'New');
  await press(page, 'Double strokes');
  await expect(page.getByRole('button', { name: 'Double strokes', exact: true })).toHaveAttribute(
    'aria-pressed',
    'true',
  );
  await press(page, 'Routines');
  await press(page, 'Add current');
  await page.getByText('5 min', { exact: true }).click();
  await page.getByLabel('Instruction (optional)').fill('Keep both strokes even');
  await press(page, 'Close');
  await page.getByRole('combobox', { name: 'Backing' }).selectOption('rock');
  await press(page, 'Routines');
  await press(page, 'Add current');
  await page.getByText('10 min', { exact: true }).last().click();
  await press(page, 'Start');
  await expect(page.getByText('Keep both strokes even')).toBeVisible();
  await expect(timer(page)).toHaveText('5:00');
  await expect(playButton(page)).toHaveText('Play');
  await press(page, 'Faster by 5 BPM');
  await press(page, 'Play');
  await expect(timer(page)).toHaveText(/4:5[56]/, { timeout: 10_000 });
  await press(page, 'Next');
  await expect(playButton(page)).toHaveText('Play');
  await expect(timer(page)).toHaveText('10:00');
  await expect(viewport(page)).toBeVisible();
  await freeSessionCount(user).toBe(1);
  await press(page, 'Previous');
  await expect(bpm(page)).toHaveText('125');
  await expect(page.getByText('Last click', { exact: false })).toBeVisible();
  await press(page, 'End');
  await press(page, 'Routines');
  await expect(page.getByRole('checkbox', { name: 'Suggest 120 BPM if new' })).toBeChecked();
  await page.reload();
  await press(page, 'Routines');
  await expect(page.getByRole('button', { name: 'Start', exact: true })).toBeDisabled();
  await freeSessionCount(user).toBe(1);
});

test('unnamed click offline keeps the cue, Play and clock within reach and allows repeat without switching', async ({
  page,
  user,
  context,
}, info) => {
  await openFreePractice(page, user);
  await context.setOffline(true);
  try {
    await press(page, 'Routines');
    await press(page, 'Add current');
    await page.getByText('5 min', { exact: true }).click();
    await page.getByLabel('Instruction (optional)').fill('Practise a quiet landing.');
    await press(page, 'Duplicate');
    await press(page, 'Start');
    if (info.project.name === 'phone') {
      for (const [width, height] of [...SMALL_WINDOW_SIZES, ...ONE_WINDOW_SIZES]) {
        await page.setViewportSize({ width, height });
        await expect(playButton(page)).toBeInViewport({ ratio: 1 });
        await expect(timer(page)).toBeInViewport({ ratio: 1 });
        await expect(page.getByText('Practise a quiet landing.')).toBeVisible();
        expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(
          true,
        );
      }
    }
    await press(page, 'Play');
    await expect(timer(page)).toHaveText('4:59', { timeout: 10_000 });
    await press(page, 'Repeat');
    await expect(timer(page)).toHaveText('5:00');
    await expect(playButton(page)).toHaveText('Pause');
    await press(page, 'Next');
    await expect(playButton(page)).toHaveText('Play');
    await expect(timer(page)).toHaveText('5:00');
    await press(page, 'End');
    await expect(timer(page)).toHaveCount(0);
    await freeSessionCount(user).toBe(0);
  } finally {
    await context.setOffline(false);
  }
});

test('Next and End cancel an in-flight count-in even for two copies of the same backing @one-size', async ({
  page,
  user,
}) => {
  await shortSessions(page, 2);
  await openFreePractice(page, user);
  await page.getByRole('combobox', { name: 'Backing' }).selectOption('rock');
  await chooseCountIn(page, 2);
  await press(page, 'Routines');
  await press(page, 'Add current');
  await page.getByText('5 min', { exact: true }).click();
  await press(page, 'Duplicate');
  await press(page, 'Start');
  await recordStatuses(page);
  await press(page, 'Play');
  await expect(page.getByTestId('count-in')).toBeVisible();
  await press(page, 'Next');
  await expect(page.getByRole('heading', { name: /^2\/2/ })).toBeFocused();
  await expect(playButton(page)).toHaveText('Play');
  await expect(timer(page)).toHaveText('5:00');
  await press(page, 'Play');
  await expect(page.getByTestId('count-in')).toBeVisible();
  await press(page, 'End');
  await expect(page.getByRole('button', { name: 'Routines' })).toBeFocused();
  // Let both original downbeats pass. Neither request should hand off to the synth.
  await page.waitForTimeout(5500);
  expect(await recordedStatuses(page)).toEqual([
    'ready',
    'countingIn',
    'ready',
    'countingIn',
    'ready',
  ]);
  await expect(timer(page)).toHaveCount(0);
  await freeSessionCount(user).toBe(0);
});

test('Play clears the bottom tabs when the offline banner arrives during a long step', async ({
  page,
  user,
  context,
}, info) => {
  await openFreePractice(page, user);
  const name = 'Single strokes over alternating feet with a four bar break';
  await press(page, 'New');
  await page.getByLabel('Practice name').fill(name);
  await press(page, 'Save');
  await expect(page.getByRole('button', { name, exact: true })).toHaveAttribute(
    'aria-pressed',
    'true',
  );
  await press(page, 'Routines');
  await press(page, 'Add current');
  await page.getByText('5 min', { exact: true }).click();
  await page
    .getByLabel('Instruction (optional)')
    .fill(
      'Alternate four quiet and four accented bars without changing pace. Then repeat with a steady left hand, keeping the last two beats soft.',
    );
  await press(page, 'Duplicate');
  // A taller page (other fonts) has room to scroll the step right up to the window's edge.
  await page.addStyleTag({ content: 'main { padding-bottom: 8rem !important; }' });
  await press(page, 'Start');
  await context.setOffline(true);
  try {
    await expect(page.getByTestId('app-banner')).toBeVisible();
    const sizes = info.project.name === 'phone' ? SMALL_WINDOW_SIZES : [];
    for (const size of [null, ...sizes]) {
      if (size) await page.setViewportSize({ width: size[0], height: size[1] });
      // A button behind the tabs is in the viewport. Playwright's click would scroll it clear.
      await expect
        .poll(() =>
          playButton(page).evaluate((button) => {
            const rect = button.getBoundingClientRect();
            const tabs = document.querySelector('[data-bottom-tabs]')?.getBoundingClientRect();
            const bottom = tabs?.height ? tabs.top : innerHeight;
            if (rect.top < 0 || rect.bottom > bottom) return false;
            return [rect.top + 2, rect.y + rect.height / 2, rect.bottom - 2].every((y) =>
              button.contains(document.elementFromPoint(rect.x + rect.width / 2, y)),
            );
          }),
        )
        .toBe(true);
      await expect(timer(page)).toBeInViewport({ ratio: 1 });
    }
    await press(page, 'Play');
    await expect(playButton(page)).toHaveText('Pause');
    await press(page, 'End');
  } finally {
    await context.setOffline(false);
  }
});

test('a refused save during a step grows its row and stays clear of the mixer, in Tab order after Play', async ({
  page,
  user,
}, info) => {
  await shortSessions(page, 2);
  await openFreePractice(page, user);
  await refuseSessions(page);
  await press(page, 'Routines');
  await press(page, 'Add current');
  await press(page, 'Start');
  await press(page, 'Play');
  await page.waitForTimeout(3000);
  await press(page, 'Pause');
  const retry = page.getByRole('button', { name: 'Try again' });
  await expect(retry).toBeVisible();
  const sizes =
    info.project.name === 'phone' ? [...SMALL_WINDOW_SIZES, ...ONE_WINDOW_SIZES] : [null];
  for (const size of sizes) {
    // A phone on its side keeps its grid: the rows are last there, with nothing under them.
    if (size && size[0] > size[1]) continue;
    if (size) await page.setViewportSize({ width: size[0], height: size[1] });
    const alert = await page.getByRole('alert').boundingBox();
    const slider = await volumeSlider(page).boundingBox();
    expect(alert!.y + alert!.height, `at ${size}`).toBeLessThanOrEqual(slider!.y);
  }
  // Play, the shortcuts, then the alert: never up the page and down again.
  await playButton(page).focus();
  const stops: string[] = [];
  for (let i = 0; i < 4 && stops.at(-1) !== 'Try again'; i++) {
    await page.keyboard.press('Tab');
    stops.push(await page.evaluate(() => document.activeElement?.textContent ?? ''));
  }
  expect(stops.at(-1)).toBe('Try again');
});
