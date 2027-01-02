/// <reference lib="dom" />
import type { Page } from '@playwright/test';
import { expect, signIn, test } from './auth';
import { textSpillingOutOf } from './designPage';
import { loopPanel, saveNewLoop } from './loopsPage';
import {
  barNumber,
  controls,
  openSongOverview,
  playButton,
  uploadFixture,
  viewport,
} from './playerPage';
import {
  playFor,
  sessionsOf,
  shortSessions,
  songSessionCount,
  songSessionsOf,
} from './practicePage';

const listen = (page: Page) => page.getByRole('link', { name: 'First listen' });
const reveal = (page: Page) => page.getByRole('button', { name: 'Reveal', exact: true });
const replay = (page: Page) => page.getByRole('button', { name: 'Replay with drums' });

interface ListenProbe {
  starts: boolean[];
  exposed: boolean;
  watching: boolean;
}
type ProbedWindow = Window & { __listenProbe: ListenProbe };

/** Check every painted frame and the actual synth mute at each start, including a late score load. */
async function watchListen(page: Page) {
  await page.evaluate(() => {
    const probe: ListenProbe = { starts: [], exposed: false, watching: true };
    (window as unknown as ProbedWindow).__listenProbe = probe;
    function frame() {
      if (!probe.watching) return;
      const box = document.querySelector('[data-testid="score-viewport"]');
      if (box?.checkVisibility({ visibilityProperty: true, opacityProperty: true }))
        probe.exposed = true;
      requestAnimationFrame(frame);
    }
    requestAnimationFrame(frame);

    // alphaTab 1.9 posts synth commands per worker. Channel 9 is this fixture's kit.
    const muted = new WeakSet<Worker>();
    const post = Worker.prototype.postMessage;
    Worker.prototype.postMessage = function (this: Worker, ...args: unknown[]) {
      const msg = args[0] as { cmd?: string; channel?: number; mute?: boolean } | null;
      if (msg?.cmd === 'alphaSynth.resetChannelStates') muted.delete(this);
      if (msg?.cmd === 'alphaSynth.setChannelMute' && msg.channel === 9) {
        if (msg.mute) muted.add(this);
        else muted.delete(this);
      }
      if (msg?.cmd === 'alphaSynth.play') probe.starts.push(muted.has(this));
      return (post as (...params: unknown[]) => void).apply(this, args);
    } as typeof Worker.prototype.postMessage;
  });
}

const starts = (page: Page) =>
  page.evaluate(() => (window as unknown as ProbedWindow).__listenProbe.starts);

test('First listen conceals the chart, reveals the playing bar and counts only the two plays', async ({
  page,
  user,
}) => {
  test.setTimeout(75_000);
  // The multitrack fixture lasts 19 seconds. Lower only the session threshold.
  await shortSessions(page, 2);
  await signIn(page, user);
  await uploadFixture(page, 'multi-track', 'Multi Track');
  await openSongOverview(page, 'Multi Track');
  await watchListen(page);
  await listen(page).click();
  await expect(page).toHaveURL(/\/play\?listen=1$/);
  await expect(playButton(page)).toBeEnabled({ timeout: 20_000 });
  await expect(reveal(page)).toBeVisible();
  await expect(page.getByTestId('jam-bpm')).toHaveText('100');
  await expect(page.getByRole('main')).toContainText(/count-in/i);
  await expect(viewport(page)).toBeHidden();
  await expect(controls(page)).toBeHidden();
  await expect(loopPanel(page)).toBeHidden();
  expect(await starts(page)).toEqual([]);
  await page.evaluate(() => {
    if (document.activeElement instanceof HTMLElement) document.activeElement.blur();
  });
  for (const key of ['d', 's', 'ArrowRight', 'PageDown', '?']) await page.keyboard.press(key);
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await playButton(page).click();
  await expect(playButton(page)).toHaveText('Pause');
  const firstStart = Date.now();
  await expect.poll(() => starts(page)).toEqual([true]);
  await page.waitForTimeout(4_000);
  expect(await page.getByRole('main').ariaSnapshot()).not.toMatch(
    /Bar \d+ of|Mixer|New loop|Mute drums/i,
  );
  const exposed = await page.evaluate(() => {
    const probe = (window as unknown as ProbedWindow).__listenProbe;
    probe.watching = false;
    return probe.exposed;
  });
  expect(exposed).toBe(false);
  await reveal(page).click();
  const firstMs = Date.now() - firstStart;
  await expect(playButton(page)).toHaveText('Play');
  await expect(replay(page)).toBeEnabled();
  // The sticky bar mounts only at Reveal. Folded controls must clear it on replay.
  await expect
    .poll(() =>
      page
        .getByTestId('song-player')
        .evaluate((el) => parseInt(getComputedStyle(el).getPropertyValue('--jam-bar-height'), 10)),
    )
    .toBeGreaterThan(0);
  await expect(viewport(page)).toBeInViewport();
  await viewport(page).scrollIntoViewIfNeeded();
  await expect(viewport(page).locator('svg').first()).toBeVisible();
  expect(await barNumber(page)).toBeGreaterThan(1);
  await songSessionCount(user).toBe(1);
  await page.waitForTimeout(3_000);
  await replay(page).click();
  await expect.poll(() => starts(page)).toEqual([true, false]);
  const replayMs = await playFor(page, 4_000);
  await songSessionCount(user).toBe(2);
  await saveNewLoop(page, { name: 'First change', firstBar: 2, lastBar: 3 });
  const rows = await songSessionsOf(user);
  expect(rows).toHaveLength(2);
  for (const [i, row] of rows.entries()) {
    expect(row).toMatchObject({ source: 'tab', speed_ratio: 1 });
    expect(
      Math.abs(row.duration_seconds - (i === 0 ? firstMs : replayMs) / 1000),
    ).toBeLessThanOrEqual(1.5);
  }
  expect(await sessionsOf(user)).toEqual([]);
});

test('a drum-only tab needs an explicit move to normal playback @one-size', async ({
  page,
  user,
}) => {
  test.setTimeout(45_000);
  await signIn(page, user);
  await uploadFixture(page, 'groove-120', 'Groove 120');
  await openSongOverview(page, 'Groove 120');
  await listen(page).click();
  await expect(page.getByText(/needs a drum part and an audible backing track/i)).toBeVisible({
    timeout: 20_000,
  });
  await expect(viewport(page)).toBeHidden();
  await expect(
    page.getByRole('button', { name: 'Play', exact: true }).and(page.locator(':enabled')),
  ).toHaveCount(0);
  await page.getByRole('link', { name: 'Open normal tab' }).click();
  await expect(playButton(page)).toBeEnabled({ timeout: 20_000 });
  await viewport(page).scrollIntoViewIfNeeded();
  await expect(viewport(page).locator('svg').first()).toBeVisible();
  expect(await barNumber(page)).toBe(1);
  expect(await songSessionsOf(user)).toEqual([]);
});

test('leaving while the sounds load cannot start playback or reveal the score @one-size', async ({
  page,
  user,
}) => {
  test.setTimeout(45_000);
  await signIn(page, user);
  await uploadFixture(page, 'multi-track', 'Multi Track');
  await openSongOverview(page, 'Multi Track');
  await watchListen(page);
  let release = () => {};
  const held = new Promise<void>((resolve) => {
    release = resolve;
  });
  await page.route('**/soundfont/**', async (route) => {
    await held;
    await route.continue();
  });
  try {
    const request = page.waitForRequest('**/soundfont/**');
    await listen(page).click();
    await request;
    await expect(playButton(page)).toBeDisabled();
    await expect(reveal(page)).toBeDisabled();
    await page.keyboard.press('Space');
    await page.getByRole('link', { name: 'Cancel', exact: true }).click();
    await expect(listen(page)).toBeVisible();
  } finally {
    release();
  }
  await page.unrouteAll({ behavior: 'wait' });
  // A fresh visit must not receive any queued gesture from the cancelled load.
  await listen(page).click();
  await expect(playButton(page)).toBeEnabled({ timeout: 20_000 });
  await expect(playButton(page)).toHaveText('Play');
  await expect(viewport(page)).toBeHidden();
  expect(await starts(page)).toEqual([]);
  expect(await songSessionsOf(user)).toEqual([]);
});

test.describe('a cached tab', () => {
  test.use({ serviceWorkers: 'allow' });
  test('a fresh offline visit starts paused with the same concealed chart @one-size', async ({
    page,
    user,
    context,
  }) => {
    test.setTimeout(60_000);
    await signIn(page, user);
    await uploadFixture(page, 'multi-track', 'Multi Track');
    await openSongOverview(page, 'Multi Track');
    await listen(page).click();
    await expect(playButton(page)).toBeEnabled({ timeout: 20_000 });
    await page.evaluate(async () => {
      await navigator.serviceWorker.ready;
    });
    await page.getByRole('link', { name: 'Cancel', exact: true }).click();
    await expect(listen(page)).toBeVisible();
    await context.setOffline(true);
    try {
      await page.reload();
      await expect(page.getByTestId('app-banner')).toContainText("You're offline");
      await listen(page).click();
      await expect(playButton(page)).toBeEnabled({ timeout: 20_000 });
      await expect(viewport(page)).toBeHidden();
      await playButton(page).click();
      await expect(playButton(page)).toHaveText('Pause');
      await expect(viewport(page)).toBeHidden();
      await reveal(page).click();
      await expect(playButton(page)).toHaveText('Play');
      await viewport(page).scrollIntoViewIfNeeded();
      await expect(viewport(page).locator('svg').first()).toBeVisible();
    } finally {
      await context.setOffline(false);
    }
  });
});

test('the ending stays concealed until Reveal, then the final bar can be replayed @one-size', async ({
  page,
  user,
}) => {
  test.setTimeout(70_000);
  await signIn(page, user);
  await uploadFixture(page, 'multi-track', 'Multi Track');
  await openSongOverview(page, 'Multi Track');
  await watchListen(page);
  await listen(page).click();
  await expect(playButton(page)).toBeEnabled({ timeout: 20_000 });
  await playButton(page).click();
  await expect(playButton(page)).toHaveText('Pause');
  await expect(playButton(page)).toHaveText('Play', { timeout: 35_000 });
  await expect(viewport(page)).toBeHidden();
  await expect(reveal(page)).toBeEnabled();
  await reveal(page).click();
  await expect.poll(() => barNumber(page)).toBe(8);
  const leadIn = 'Starts at bar 6, two bars before bar 8';
  await expect(replay(page)).toHaveAccessibleDescription(leadIn);
  expect(await textSpillingOutOf(page.locator('#replay-lead-in'))).toEqual([]);
  const scoreTop = () =>
    viewport(page).evaluate((box) => box.getBoundingClientRect().top + scrollY);
  const top = await scoreTop();
  await replay(page).click();
  await expect.poll(() => starts(page)).toEqual([true, false]);
  await expect.poll(() => barNumber(page)).toBe(6);
  await expect.poll(() => barNumber(page)).toBe(7);
  await playButton(page).click();
  await expect(playButton(page)).toHaveText('Play');
  // The same change again, from the same bar and not two more back.
  await expect(replay(page)).toHaveAccessibleDescription(leadIn);
  expect(Math.abs((await scoreTop()) - top)).toBeLessThanOrEqual(1);
  await replay(page).click();
  await expect.poll(() => starts(page)).toEqual([true, false, false]);
  // The bar moves before the sound starts, while the button still says Play.
  await expect(playButton(page)).toHaveText('Pause');
  await expect.poll(() => barNumber(page)).toBe(6);
  await expect(playButton(page)).toHaveText('Play', { timeout: 15_000 });
  await expect(replay(page)).toBeEnabled();
  expect(await songSessionsOf(user)).toEqual([]);
});

test('Reveal during the count-in cancels the start and hands keyboard control back to Jam @one-size', async ({
  page,
  user,
}) => {
  test.setTimeout(45_000);
  await shortSessions(page, 1);
  await signIn(page, user);
  await uploadFixture(page, 'multi-track', 'Multi Track');
  await openSongOverview(page, 'Multi Track');
  await watchListen(page);
  await listen(page).click();
  await expect(playButton(page)).toBeEnabled({ timeout: 20_000 });
  await page.evaluate(() => {
    const player = (
      window as unknown as { __drumPalPlayer: { setCountInBars(bars: number): void } }
    ).__drumPalPlayer;
    player.setCountInBars(1);
  });
  await playButton(page).click();
  await expect(page.getByTestId('count-in')).toBeVisible();
  await expect(viewport(page)).toBeHidden();
  await reveal(page).click();
  await expect(replay(page)).toBeFocused();
  await expect(page.getByTestId('count-in')).toBeHidden();
  // Four beats at 100 BPM plus the count-in's start delay. No late worker start.
  await page.waitForTimeout(3000);
  expect(await starts(page)).toEqual([]);
  expect(await barNumber(page)).toBe(1);
  await page.keyboard.press('Enter');
  await expect(page.getByTestId('count-in')).toBeVisible();
  await expect(playButton(page)).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(playButton(page)).toHaveText('Play');
  await page.waitForTimeout(3000);
  expect(await starts(page)).toEqual([]);
  expect(await songSessionsOf(user)).toEqual([]);
});
