/// <reference lib="dom" />
import type { Page } from '@playwright/test';
import { GROOVES } from '../../src/features/freePractice/grooves/catalogue.ts';
import { createAdminClient } from '../../scripts/supabase-admin.ts';
import { test, expect } from './auth';
import {
  bpm,
  meterGroup,
  openFreePractice,
  startClick,
  stopClick,
  typeBpm,
  uncountedLine,
} from './freePracticePage';
import {
  controls,
  chooseCountIn,
  drumsOnlyButton,
  metronomeButton,
  muteDrumsButton,
  recordStatuses,
  recordedStatuses,
  viewport,
} from './playerPage';
import { freeSessionCount, shortSessions } from './practicePage';

const admin = createAdminClient();
const backing = (page: Page) => page.getByRole('combobox', { name: 'Backing' });

type PracticePlayer = {
  getSnapshot(): {
    countIn: { beatsPerBar: number } | null;
    speedRatio: number;
    barNumber: number;
    range: { startBar: number; endBar: number };
  };
  seekToBar(number: number): boolean;
  on(type: 'position', fn: (event: { seek: boolean; barNumber: number }) => void): () => void;
};

test('every local backing loops from its last bar into its first, including live changes', async ({
  page,
  user,
  context,
}) => {
  test.setTimeout(120_000);
  await openFreePractice(page, user);
  await expect(backing(page)).toBeEnabled();
  await context.setOffline(true);
  try {
    await startClick(page);
    await recordStatuses(page);
    for (const groove of GROOVES) {
      await backing(page).selectOption(groove.key);
      await expect(bpm(page)).toHaveText(String(groove.bpm));
      const selected = meterGroup(page).getByRole('radio', { checked: true });
      await expect(selected).toBeDisabled();
      await expect(selected).toHaveValue(`${groove.meter.beatsPerBar}/${groove.meter.beatUnit}`);
      await expect(muteDrumsButton(page)).toHaveAttribute('aria-pressed', 'true');
      await viewport(page).scrollIntoViewIfNeeded();
      await expect(viewport(page).locator('svg').first()).toBeVisible();
      for (const [entry, expected] of [
        ['1', Math.max(30, Math.ceil(groove.bpm / 4))],
        ['999', Math.min(240, groove.bpm * 2)],
      ] as const) {
        await typeBpm(page, entry);
        await expect(bpm(page)).toHaveText(String(expected));
        const ratio = await page.evaluate(
          () =>
            (window as unknown as { __drumPalPlayer: PracticePlayer }).__drumPalPlayer.getSnapshot()
              .speedRatio,
        );
        expect(ratio).toBeCloseTo(expected / groove.bpm, 5);
      }
      const heard = await page.evaluate(async () => {
        const player = (window as unknown as { __drumPalPlayer: PracticePlayer }).__drumPalPlayer;
        const { startBar, endBar } = player.getSnapshot().range;
        const bars: number[] = [];
        return new Promise<{ bars: number[]; startBar: number; endBar: number }>((resolve) => {
          function finish() {
            clearTimeout(timer);
            off();
            resolve({ bars, startBar, endBar });
          }
          const timer = setTimeout(finish, 12000);
          const off = player.on('position', ({ seek, barNumber }) => {
            if (seek || bars.at(-1) === barNumber) return;
            bars.push(barNumber);
            if (bars.length >= 2) finish();
          });
          if (!player.seekToBar(endBar)) finish();
        });
      });
      expect(heard.endBar - heard.startBar + 1).toBe(groove.bars);
      expect(heard.bars, groove.name).toEqual([heard.endBar, heard.startBar]);
    }
    await backing(page).selectOption('');
    await expect(controls(page)).toHaveCount(0);
    expect(await recordedStatuses(page)).toEqual(['playing']);
    await stopClick(page);
  } finally {
    await context.setOffline(false);
  }
});

test('a band plays and counts with the click off, stops counting in silence and reopens by name', async ({
  page,
  user,
}) => {
  await shortSessions(page, 2);
  await openFreePractice(page, user);
  const picker = page.getByRole('group', { name: 'Working on' });
  await picker.getByRole('button', { name: 'New' }).click();
  await picker.getByRole('button', { name: 'Grooves', exact: true }).click();
  await expect(picker.getByRole('button', { name: 'Grooves', exact: true })).toHaveAttribute(
    'aria-pressed',
    'true',
  );
  await backing(page).selectOption('swing');
  await typeBpm(page, '240');
  await drumsOnlyButton(page).click();
  await expect(muteDrumsButton(page)).toHaveAttribute('aria-pressed', 'false');
  await muteDrumsButton(page).click();
  await expect(drumsOnlyButton(page)).toHaveAttribute('aria-pressed', 'false');
  await page.keyboard.press('m');
  await expect(metronomeButton(page)).toHaveAttribute('aria-pressed', 'false');
  await chooseCountIn(page, 1);
  await startClick(page);
  await expect(page.getByTestId('count-in')).toBeVisible();
  await expect(page.getByTestId('count-in')).toHaveCount(0);
  await page.waitForTimeout(3500);
  await expect(uncountedLine(page)).toHaveText('');
  const volume = controls(page).getByRole('slider', { name: 'Song volume' });
  await volume.fill('0');
  await expect(uncountedLine(page)).toContainText('All sound is off');
  await page.waitForTimeout(4000);
  await volume.fill('50');
  await expect(uncountedLine(page)).toHaveText('');
  await stopClick(page);
  await freeSessionCount(user).toBe(1);
  const { data, error } = await admin
    .from('free_sessions')
    .select('groove, bpm, duration_seconds, last_click_bpm')
    .eq('user_id', user.id)
    .single();
  if (error) throw error;
  expect(data).toMatchObject({ groove: 'swing', bpm: 240, last_click_bpm: null });
  expect(data.duration_seconds).toBeLessThan(7);
  await page.goto('/');
  await page.getByRole('link', { name: 'Free practice', exact: true }).click();
  await expect(backing(page)).toHaveValue('swing');
  await expect(bpm(page)).toHaveText('240');
  // Let notation and the last session take their space before testing the initial reach to Play.
  await expect(page.getByRole('button', { name: 'History' })).toBeVisible();
  await expect(viewport(page).locator('svg').first()).toBeVisible();
  const play = page.getByRole('button', { name: 'Play', exact: true });
  await expect(play).toBeInViewport({ ratio: 1 });
  await expect
    .poll(() =>
      play.evaluate((button) => {
        const { left, width, bottom } = button.getBoundingClientRect();
        return button.contains(document.elementFromPoint(left + width / 2, bottom - 2));
      }),
    )
    .toBe(true);

  await backing(page).selectOption('');
  await expect(bpm(page)).toHaveText('120');
  await expect(controls(page)).toHaveCount(0);
});

test('changing backing during the count-in replaces its meter and only the final click counts', async ({
  page,
  user,
}) => {
  await shortSessions(page, 2);
  await openFreePractice(page, user);
  await typeBpm(page, '107');
  await backing(page).selectOption('rock');
  await typeBpm(page, '35');
  await chooseCountIn(page, 2);
  await recordStatuses(page);
  await startClick(page);
  const countMeter = () =>
    page.evaluate(
      () =>
        (window as unknown as { __drumPalPlayer: PracticePlayer }).__drumPalPlayer.getSnapshot()
          .countIn?.beatsPerBar,
    );
  await expect.poll(countMeter).toBe(4);
  await backing(page).selectOption('blues');
  await expect.poll(countMeter).toBe(12);
  await page.waitForTimeout(2500);
  expect(await recordedStatuses(page)).not.toContain('playing');
  await backing(page).selectOption('');
  await expect(page.getByTestId('count-in')).toHaveCount(0);
  await expect.poll(() => recordedStatuses(page)).toContain('playing');
  await expect(bpm(page)).toHaveText('107');
  await page.waitForTimeout(3000);
  await stopClick(page);
  await freeSessionCount(user).toBe(1);
  const { data, error } = await admin
    .from('free_sessions')
    .select('groove,bpm,duration_seconds')
    .eq('user_id', user.id)
    .single();
  if (error) throw error;
  expect(data).toMatchObject({ groove: null, bpm: 107 });
  expect(data.duration_seconds).toBeLessThan(5);
});
