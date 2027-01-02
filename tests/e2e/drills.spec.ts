/// <reference lib="dom" />
// Unit 33: drills and rudiments. From Free practice to a drill, played to the
// click and logged as a free session with the drill's key; it comes back at
// the tempo it was left at, and the metronome page is as it was.
import type { Page } from '@playwright/test';
import { expect, signIn, test } from './auth';
import {
  clicksHeard,
  drillBar,
  drillBpm,
  drillReady,
  drillRows,
  DRILLS_PATH,
  drillTitle,
  groupSelect,
  hearClicks,
  hearIt,
  lastTimeLine,
  lately,
  openDrill,
  PARADIDDLE,
  drillTodayLine,
  drillSearch,
} from './drillsPage';
import {
  bpm,
  metronome,
  ONE_WINDOW_SIZES,
  openFreePractice,
  SMALL_WINDOW_SIZES,
} from './freePracticePage';
import {
  boxOf,
  barCursorBox,
  barNumber,
  overlaps,
  playButton,
  recordedStatuses,
  recordStatuses,
  scoreBox,
  status,
  visibleBottom,
} from './playerPage';
import {
  addFreeSession,
  freeSessionCount,
  freeSessionsOf,
  navLink,
  shortSessions,
} from './practicePage';

const daysAgo = (days: number) => new Date(Date.now() - days * 86_400_000);

test('a drill from Free practice: played, logged with its key, back at the tempo it was left at, the metronome’s own not moved', async ({
  page,
  user,
}) => {
  await shortSessions(page, 2);
  await addFreeSession(user, { startedAt: daysAgo(2), seconds: 600, bpm: 104 });
  await openFreePractice(page, user);
  await expect(bpm(page)).toHaveText('104');

  await page.getByRole('main').getByRole('link', { name: 'Drills' }).click();
  await expect(page).toHaveURL(new RegExp(`${DRILLS_PATH}$`));
  // Practised before, but never on a drill: no "Lately".
  await expect(drillRows(page, PARADIDDLE.name)).toHaveCount(1);
  await expect(lately(page)).toHaveCount(0);
  await drillRows(page, PARADIDDLE.name).click();
  await expect(drillTitle(page, PARADIDDLE.name)).toBeVisible();
  await drillReady(page);
  await expect(drillBpm(page)).toHaveText('70');
  await expect(lastTimeLine(page)).toHaveText('No practice logged yet');

  await page.getByRole('button', { name: 'Faster by 5 BPM' }).click();
  await page.getByRole('button', { name: 'Faster by 1 BPM' }).click();
  await expect(drillBpm(page)).toHaveText('76');
  await playButton(page).click();
  await expect(playButton(page)).toHaveText('Pause');
  await page.waitForTimeout(5_000);
  // Live: the written part heard for a moment, with nothing restarted.
  await hearIt(page).click();
  await expect(hearIt(page)).toHaveAttribute('aria-pressed', 'true');
  await expect(playButton(page)).toHaveText('Pause');
  await playButton(page).click();
  await expect(playButton(page)).toHaveText('Play');

  await freeSessionCount(user).toBe(2);
  const [, session] = await freeSessionsOf(user);
  expect(session).toMatchObject({
    drill: PARADIDDLE.key,
    bpm: 76,
    beats_per_bar: 4,
    beat_unit: 4,
  });
  expect(session!.duration_seconds).toBeGreaterThanOrEqual(4);
  expect(session!.duration_seconds).toBeLessThanOrEqual(12);
  await expect(lastTimeLine(page)).toHaveText('Today: <1 min on this drill');

  // Back on the list it is on top; opened again it is where it was left.
  await page.getByRole('link', { name: 'Drills', exact: true }).click();
  await expect(lately(page).getByRole('link')).toHaveCount(1);
  await expect(lately(page).getByRole('link')).toContainText('Last: 76 BPM · Today');
  await lately(page).getByRole('link').click();
  await expect(drillBpm(page)).toHaveText('76');
  await expect(lastTimeLine(page)).toHaveText(/^Last time: 76 BPM · (<1|1) min · Today$/);
  await expect(drillTodayLine(page)).toHaveText(/^Today: (<1|1) min$/);

  // The metronome kept its own tempo, on a fresh read too.
  await page.goto('/practice');
  await expect(bpm(page)).toHaveText('104');
});

test('the click on a one-bar drill is even all the way round: no hesitation at the bar line', async ({
  page,
  user,
}, testInfo) => {
  test.skip(testInfo.project.name !== 'desktop', 'nothing in it depends on the size');
  await hearClicks(page);
  await openDrill(page, user);
  await page.getByRole('button', { name: /^Type a tempo/ }).click();
  await page.getByRole('textbox', { name: 'BPM' }).fill('200');
  await page.keyboard.press('Enter');
  await playButton(page).click();
  // Ten rounds of its one bar.
  await expect
    .poll(async () => (await clicksHeard(page)).length, { timeout: 30_000 })
    .toBeGreaterThan(41);
  const heard = await clicksHeard(page);
  const gaps = heard.slice(1).map((at, index) => at - heard[index]!);
  const median = (values: number[]) => values.toSorted((a, b) => a - b)[values.length >> 1]!;
  // Medians, so one buffer the machine dropped can't fail it: with alphaTab's own loop round the
  // bar, the gap into every beat one was 10 to 20 ms longer than the rest.
  for (const beat of [0, 1, 2, 3]) {
    const into = median(gaps.filter((_, index) => index % 4 === beat));
    expect(Math.abs(into - 300), `the gap after beat ${beat + 1}: ${into} ms`).toBeLessThan(4);
  }
});

test('the account’s count-in comes at a start only, and the next drill has a player of its own @one-size', async ({
  page,
  user,
}) => {
  await shortSessions(page, 2);
  await signIn(page, user, '/settings');
  await page.getByRole('radio', { name: '1 bar' }).check();
  await page.getByRole('radio', { name: 'Before every loop repeat' }).check();
  await page.getByRole('button', { name: /^Save/ }).click();
  await expect(page.getByRole('status').filter({ hasText: /saved/i })).toBeVisible();

  // By the app's own links: a page load now could open on the settings as they were cached.
  await navLink(page, 'Free practice').click();
  await page.getByRole('main').getByRole('link', { name: 'Drills' }).click();
  await drillRows(page, PARADIDDLE.name).click();
  await drillReady(page);
  await page.getByRole('button', { name: /^Type a tempo/ }).click();
  await page.getByRole('textbox', { name: 'BPM' }).fill('200');
  await page.keyboard.press('Enter');
  await recordStatuses(page);
  await playButton(page).click();
  await expect(page.getByTestId('count-in')).toBeVisible();
  await expect.poll(() => recordedStatuses(page)).toContain('playing');
  // Several rounds of its one bar (1.2 s each), with no count before any of them.
  await page.waitForTimeout(4_000);
  expect((await recordedStatuses(page)).filter((name) => name === 'countingIn')).toHaveLength(1);

  // On to the next while it plays: this drill's time is logged, the next is silent and its own.
  await page.getByRole('link', { name: /^Next drill/ }).click();
  await expect(drillTitle(page, 'Double paradiddle')).toBeVisible();
  await drillReady(page);
  await expect(playButton(page)).toHaveText('Play');
  await expect(drillBpm(page)).toHaveText('50');
  await freeSessionCount(user).toBe(1);
  expect((await freeSessionsOf(user))[0]).toMatchObject({ drill: PARADIDDLE.key, bpm: 200 });
  // Replaced, so Back is the list, not the drill before.
  await page.goBack();
  await expect(page).toHaveURL(new RegExp(`${DRILLS_PATH}$`));
});

test('the longest drill keeps the bar being played on show, with Play and the BPM in the window', async ({
  page,
  user,
}) => {
  await openDrill(page, user, 'all-fifteen-diddles');
  await page.getByRole('button', { name: /^Type a tempo/ }).click();
  await page.getByRole('textbox', { name: 'BPM' }).fill('240');
  await page.keyboard.press('Enter');
  await playButton(page).click();
  for (const bar of [8, 16, 29]) {
    await expect.poll(() => barNumber(page), { timeout: 30_000 }).toBeGreaterThanOrEqual(bar);
    await expect(async () => {
      const [cursor, box] = [await barCursorBox(page), await scoreBox(page)];
      const middle = cursor.y + cursor.height / 2;
      expect(middle).toBeGreaterThan(Math.max(box.y, 0));
      expect(middle).toBeLessThan(Math.min(box.y + box.height, await visibleBottom(page)));
    }).toPass({ timeout: 3_000 });
    const play = await boxOf(playButton(page), 'Play');
    expect(play.y).toBeGreaterThanOrEqual(0);
    expect(play.y + play.height).toBeLessThanOrEqual(await visibleBottom(page));
  }
  // And round again to the first bar, by itself.
  await expect.poll(() => barNumber(page), { timeout: 20_000 }).toBeLessThan(5);
  await expect(status(page)).toContainText('of 30');
});

test('a drill’s notation, BPM and Play are in the window with nothing scrolled, and what comes later moves none of it', async ({
  page,
  user,
}, testInfo) => {
  await addFreeSession(user, {
    startedAt: daysAgo(410),
    seconds: 600,
    bpm: 70,
    drill: PARADIDDLE.key,
  });
  await addFreeSession(user, {
    startedAt: daysAgo(400),
    // With the year in its date too, about as long as the line gets.
    seconds: 4320,
    bpm: 92,
    drill: PARADIDDLE.key,
  });
  // The sessions are held back: the page is drawn before it knows of a last time.
  let release = () => {};
  const held = new Promise<void>((resolve) => (release = resolve));
  await page.route('**/rest/v1/free_sessions*', async (route) => {
    if (route.request().method() === 'GET') await held;
    await route.fallback();
  });
  await openDrill(page, user);
  // Fonts differ by device: where they run a little wider, the lines still have to fit.
  await page.addStyleTag({ content: '[data-testid^="drill-"] { letter-spacing: 0.03em }' });
  const parts = async () => ({
    bar: await boxOf(drillBar(page), 'the band'),
    score: await scoreBox(page),
    hearIt: await boxOf(hearIt(page), 'Hear it'),
    play: await boxOf(playButton(page), 'Play'),
  });
  await expect(lastTimeLine(page)).toHaveText('');
  const before = await parts();
  release();
  await expect(lastTimeLine(page)).toHaveText(/^Last time: 92 BPM · 1 h 12 min · \w+ \d+, \d{4}$/);
  await expect(drillTodayLine(page)).toHaveText('Started at 70 BPM');
  await expect(drillBpm(page)).toHaveText('92');
  expect(await parts()).toEqual(before);

  const sizes: [number, number][] =
    testInfo.project.name === 'phone'
      ? [
          [390, 844],
          [390, 664],
          [844, 390],
        ]
      : [[page.viewportSize()!.width, page.viewportSize()!.height]];
  for (const [width, height] of sizes) {
    await page.setViewportSize({ width, height });
    await page.evaluate(() => window.scrollTo(0, 0));
    const bottom = await visibleBottom(page);
    for (const [what, locator] of [
      ['Play', playButton(page)],
      ['the BPM', drillBpm(page)],
      ['the first bar', page.locator('.at-cursor-bar').first()],
    ] as const) {
      await expect(async () => {
        const box = await boxOf(locator, what);
        expect(box.y, `${what} at ${width} x ${height}`).toBeGreaterThanOrEqual(0);
        expect(box.y + box.height, `${what} at ${width} x ${height}`).toBeLessThanOrEqual(bottom);
      }).toPass({ timeout: 5_000 });
    }
  }
});

/** Where a tap on each letter of the sticking on show lands, and the bar alphaTab has marked. */
async function expectTapsToLand(page: Page, when: string) {
  // In a phone on its side the box starts low in the window: all of it has to be there to tap.
  await page
    .getByTestId('score-viewport')
    .evaluate((box) => box.scrollIntoView({ block: 'end', behavior: 'instant' }));
  await expect(async () => {
    const box = await scoreBox(page);
    const letters = (
      await page
        .getByTestId('score-viewport')
        .locator('svg text')
        .evaluateAll((texts) =>
          texts
            .filter((text) => /^[RL]$/.test(text.textContent?.trim() ?? ''))
            .map((text) => text.getBoundingClientRect())
            .map(({ x, y, width, height }) => ({ x: x + width / 2, y: y + height / 2 })),
        )
    ).filter(({ y }) => y > box.y + 20 && y < box.y + box.height - 10);
    expect(letters.length, when).toBeGreaterThan(8);
    // The last letter on show, the first and one between: two bars at least, on two lines.
    for (const at of [letters.at(-1)!, letters[0]!, letters[Math.floor(letters.length * 0.6)]!]) {
      await page.mouse.click(at.x, at.y);
      await expect(async () => {
        const bar = await barCursorBox(page);
        expect(at.x, when).toBeGreaterThanOrEqual(bar.x - 1);
        expect(at.x, when).toBeLessThanOrEqual(bar.x + bar.width + 1);
        expect(at.y, when).toBeGreaterThanOrEqual(bar.y - 1);
        expect(at.y, when).toBeLessThanOrEqual(bar.y + bar.height + 1);
      }).toPass({ timeout: 1_500 });
    }
  }).toPass({ timeout: 15_000 });
}

test('the notation is as large as the box has room for, and a tap lands on its bar at each size, turned over too', async ({
  page,
  user,
}, testInfo) => {
  await openDrill(page, user, 'four-on-a-hand');
  const letterPx = () =>
    page
      .getByTestId('score-viewport')
      .locator('svg text')
      .filter({ hasText: /^[RL]$/ })
      .first()
      .evaluate((text) => Number.parseFloat(getComputedStyle(text).fontSize));
  const size = { phone: 15, tablet: 22.5, desktop: 30 }[testInfo.project.name]!;
  await expect.poll(letterPx).toBe(size);
  await expectTapsToLand(page, 'as opened');

  const { width, height } = page.viewportSize()!;
  if (testInfo.project.name !== 'desktop') {
    await page.setViewportSize({ width: height, height: width });
    await expect.poll(letterPx).toBe(testInfo.project.name === 'phone' ? 18.75 : 30);
    await expectTapsToLand(page, 'on its side');
    await page.setViewportSize({ width, height });
    await expect.poll(letterPx).toBe(size);
  }
  await playButton(page).click();
  await expect(playButton(page)).toHaveText('Pause');
  await expect(async () => {
    const [cursor, box] = [await barCursorBox(page), await scoreBox(page)];
    expect(cursor.y).toBeGreaterThanOrEqual(box.y + 10);
    expect(cursor.y + cursor.height).toBeLessThanOrEqual(box.y + box.height + 1);
  }).toPass();
});

test('a drill opens with its first line whole, and keeps paper over the line being played', async ({
  page,
  user,
}) => {
  // Of the 22 that opened with their top margin scrolled away on a phone (33 QA issue 3).
  await openDrill(page, user, 'two-accents-moved');
  const inBox = async () => {
    const [cursor, box] = [await barCursorBox(page), await scoreBox(page)];
    return { above: cursor.y - box.y, below: box.y + box.height - (cursor.y + cursor.height) };
  };
  await expect.poll(async () => (await inBox()).above).toBeGreaterThanOrEqual(18);
  expect(await page.getByTestId('score-viewport').evaluate((box) => box.scrollTop)).toBe(0);

  await page.getByRole('button', { name: /^Type a tempo/ }).click();
  await page.getByRole('textbox', { name: 'BPM' }).fill('240');
  await page.keyboard.press('Enter');
  await playButton(page).click();
  // Every line of it, the ones the box had to be scrolled to among them.
  for (const bar of [2, 4, 5]) {
    await expect.poll(() => barNumber(page), { timeout: 20_000 }).toBe(bar);
    await expect
      .poll(async () => {
        const { above, below } = await inBox();
        return Math.min(above - 18, below);
      })
      .toBeGreaterThanOrEqual(0);
  }
});

test('the way back from a drill is to the same place in the list, the search kept', async ({
  page,
  user,
}) => {
  await signIn(page, user, DRILLS_PATH);
  const row = drillRows(page, 'Flam tap');
  await row.scrollIntoViewIfNeeded();
  const before = await page.evaluate(() => window.scrollY);
  expect(before).toBeGreaterThan(1_000);
  await row.click();
  await expect(drillTitle(page, 'Flam tap')).toBeVisible();
  await page.getByRole('link', { name: /^Next drill/ }).click();
  await expect(drillTitle(page, 'Flam tap')).toHaveCount(0);
  await page.getByRole('link', { name: 'Drills', exact: true }).click();
  await expect(row).toBeVisible();
  await expect.poll(() => page.evaluate(() => window.scrollY)).toBe(before);

  await drillSearch(page).fill('paradiddle');
  await expect(page.getByRole('main').getByRole('listitem')).toHaveCount(12);
  await expect(page).toHaveURL(/\?q=paradiddle$/);
  await drillRows(page, 'Flam paradiddle').click();
  await expect(drillTitle(page, 'Flam paradiddle')).toBeVisible();
  await page.getByRole('link', { name: 'Drills', exact: true }).click();
  await expect(page).toHaveURL(/\/practice\/drills\?q=paradiddle$/);
  await expect(drillSearch(page)).toHaveValue('paradiddle');
  await drillSearch(page).fill('polka');
  await expect(page.getByText('No drills match your search.')).toBeVisible();
});

test('the list’s filter is in the address and is there again on the way back from a drill @one-size', async ({
  page,
  user,
}) => {
  await signIn(page, user, DRILLS_PATH);
  await groupSelect(page).selectOption({ value: 'flams' });
  await expect(page).toHaveURL(/\?group=flams$/);
  await drillRows(page, 'Flam tap').click();
  await expect(drillTitle(page, 'Flam tap')).toBeVisible();
  await page.getByRole('link', { name: 'Drills', exact: true }).click();
  await expect(page).toHaveURL(/\/practice\/drills\?group=flams$/);
  await expect(groupSelect(page)).toHaveValue('flams');
  // The nav says it is still Free practice.
  await expect(
    page.getByRole('navigation').getByRole('link', { name: 'Free practice' }).first(),
  ).toHaveAttribute('aria-current', 'page');
});

test('the way to the drills is in one row with Routines and New on the Free practice page, in every window', async ({
  page,
  user,
}, testInfo) => {
  test.skip(testInfo.project.name !== 'phone', 'it sets every window itself');
  await openFreePractice(page, user);
  const link = metronome(page).getByRole('link', { name: 'Drills' });
  for (const [width, height] of [
    [390, 844],
    [820, 1180],
    [1440, 900],
    ...ONE_WINDOW_SIZES,
    ...SMALL_WINDOW_SIZES,
  ]) {
    await page.setViewportSize({ width: width!, height: height! });
    const at = `${width} x ${height}`;
    const box = await boxOf(link, 'Drills');
    expect(box.height, at).toBeGreaterThanOrEqual(44);
    for (const name of ['Routines', 'Just practising', 'New']) {
      const other = await boxOf(metronome(page).getByRole('button', { name, exact: true }), name);
      expect(Math.abs(other.y - box.y), `${at}: ${name} on another row`).toBeLessThan(4);
      expect(overlaps(box, other), `${at}: over ${name}`).toBe(false);
    }
  }
});
