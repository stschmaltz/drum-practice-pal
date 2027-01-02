/// <reference lib="dom" />
import type { Page } from '@playwright/test';
import { CHARACTER_KEYS_STORAGE_KEY } from '../../src/features/shortcuts/characterKeysPreference';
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

test('every local backing loops from its last bar into its first, including live changes @one-size', async ({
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

test('a band plays and counts with the click off, stops counting in silence and reopens by name @one-size', async ({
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

test('changing backing during the count-in replaces its meter and only the final click counts @one-size', async ({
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

test('the paused drum guide is a named tab stop and its arrows scroll without changing tempo', async ({
  page,
  user,
}) => {
  await openFreePractice(page, user);
  await expect(viewport(page)).not.toHaveAttribute('tabindex', '0');
  await backing(page).selectOption('funk');
  const guide = page.getByRole('group', { name: 'Drum guide' });
  await expect(guide).toHaveAttribute('tabindex', '0');
  await expect(guide.locator('svg').first()).toBeVisible();
  const slower = page.getByRole('button', { name: 'Slower by 5 BPM' });
  await slower.press('Shift+Tab');
  await expect(guide).toBeFocused();
  await expect(guide).toHaveCSS('outline-width', '2px');
  const vertical = await guide.evaluate((el) => el.scrollHeight > el.clientHeight);
  const offset = () =>
    guide.evaluate((el, vertical) => (vertical ? el.scrollTop : el.scrollLeft), vertical);
  const start = await offset();
  await page.keyboard.press('ArrowDown');
  if (!vertical) await page.keyboard.press('ArrowRight');
  await expect.poll(offset).toBeGreaterThan(start);
  await expect(bpm(page)).toHaveText('96');
  await page.keyboard.press('Tab');
  await expect(slower).toBeFocused();
  await page.keyboard.press('ArrowDown');
  await expect(bpm(page)).toHaveText('91');
  await backing(page).selectOption('');
  await expect(guide).toHaveCount(0);
  await expect(viewport(page)).not.toHaveAttribute('tabindex', '0');
});

test('shortcut help stays reachable without character keys on a click and a backing @one-size', async ({
  page,
  user,
}) => {
  await page.addInitScript((key) => localStorage.setItem(key, 'off'), CHARACTER_KEYS_STORAGE_KEY);
  await openFreePractice(page, user);
  const help = page.getByRole('button', { name: 'Shortcuts', exact: true });
  const dialog = page.getByRole('dialog', { name: 'Keyboard shortcuts' });
  const sizes = [page.viewportSize()!];
  if (sizes[0]!.width === 390) sizes.push({ width: 320, height: 568 }, { width: 844, height: 390 });
  for (const size of sizes) {
    await page.setViewportSize(size);
    for (const key of ['', 'funk']) {
      await backing(page).selectOption(key);
      await expect(help).toBeVisible();
      await backing(page).press('Tab');
      await expect(help).toBeFocused();
      const box = await help.boundingBox();
      expect(box!.width).toBeGreaterThanOrEqual(44);
      expect(box!.height).toBeGreaterThanOrEqual(44);
      await page.keyboard.press('?');
      await expect(dialog).toHaveCount(0);
      await page.keyboard.press('Enter');
      await expect(dialog).toContainText('Play or pause');
      await expect(dialog).toContainText('Tempo up or down');
      await expect(dialog).toContainText('are off on this device');
      await expect(dialog.getByRole('button', { name: 'Close' })).toBeFocused();
      await page.keyboard.press('Escape');
      await expect(help).toBeFocused();
      expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(
        size.width,
      );
    }
  }
});
