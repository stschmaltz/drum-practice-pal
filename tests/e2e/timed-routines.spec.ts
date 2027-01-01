/// <reference lib="dom" />
import type { Page } from '@playwright/test';
import { test, expect } from './auth';
import { openFreePractice, bpm, SMALL_WINDOW_SIZES, ONE_WINDOW_SIZES } from './freePracticePage';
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

test('Next and End cancel an in-flight count-in even for two copies of the same backing', async ({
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
