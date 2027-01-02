/// <reference lib="dom" />
import type { Locator, Page } from '@playwright/test';
import { expect, test } from './auth';
import {
  barCursorBox,
  barNumber,
  beatCursorOnScreen,
  boxOf,
  chooseCountIn,
  expectedLayout,
  nextBarPoint,
  openFixture,
  playButton,
  scoreBox,
  scrollScoreToStart,
  speedSlider,
  status,
  tapAndWaitForBar,
  untilStill,
  viewport,
  visibleBottom,
  windowScrollSettled,
  type Box,
  type Point,
} from './playerPage';

// Unit 06: jam mode. Song page with a following cursor, tap a bar to seek,
// and speed plus BPM at the current bar in the header.

const bpm = (page: Page) => page.getByTestId('jam-bpm');
const speed = (page: Page) => page.getByTestId('jam-speed');
const jamBar = (page: Page) => page.getByTestId('jam-bar');

const contains = (box: Box, { x, y }: Point) =>
  x >= box.x && x <= box.x + box.width && y >= box.y && y <= box.y + box.height;

async function expectBarCursorOver(page: Page, point: Point) {
  await expect.poll(async () => contains(await barCursorBox(page), point)).toBe(true);
}

/**
 * Taps the bar after the cursor's and waits for both the status line and the
 * cursor to move there. The cursor's line is first brought to the middle of
 * the box (and its bar to the left edge in horizontal layout), so the next bar
 * or line is on screen.
 */
async function tapNextBar(page: Page): Promise<number> {
  const from = await barNumber(page);
  await viewport(page).evaluate((box) => {
    box
      .querySelector('.at-cursor-bar')
      ?.scrollIntoView({ block: 'center', inline: 'start', behavior: 'instant' });
  });
  const point = await nextBarPoint(page);
  const landed = await tapAndWaitForBar(page, point, from);
  await expectBarCursorOver(page, point);
  return landed;
}

/**
 * A height on the staves of the line of music at window height `y`. alphaTab
 * draws each line as its own block in `.at-surface`, its staves at the top
 * and a gap under them. A tap in that gap seeks to the line above (the
 * nearest), so the bar cursor, which covers only the staves, isn't over the
 * point tapped: the middle of the score box fell in a gap in about one run in
 * ten, depending on where alphaTab had scrolled the box to on load.
 */
async function staffLineAt(page: Page, y: number): Promise<number> {
  return viewport(page).evaluate((box, at) => {
    const lines = Array.from(box.querySelectorAll('.at-surface > div'))
      .map((line) => line.getBoundingClientRect())
      .filter((rect) => rect.height > 0);
    const line = lines.find((rect) => rect.top <= at && rect.bottom > at);
    if (!line) throw new Error(`No line of music at y = ${at}`);
    return line.top + line.height * 0.3;
  }, y);
}

/** Whether the element is wholly inside the visible window. */
async function onScreen(locator: Locator): Promise<boolean> {
  return locator.evaluate(
    (element, windowBottom) => {
      const rect = element.getBoundingClientRect();
      return rect.height > 0 && rect.top >= 0 && rect.bottom <= windowBottom;
    },
    await visibleBottom(locator.page()),
  );
}

/** Waits until the score box stops scrolling (a swipe's fling has ended). */
const scoreScrollSettled = (page: Page) =>
  untilStill(() => viewport(page).evaluate((box) => `${box.scrollLeft},${box.scrollTop}`));

const scrollWindowToTop = (page: Page) =>
  page.evaluate(() => window.scrollTo({ top: 0, behavior: 'instant' }));

test('the header shows speed and the BPM it gives at the current bar', async ({ user, page }) => {
  await openFixture(page, user, 'groove-120', 'Groove 120');
  await expect(speed(page)).toHaveText('100%');
  await expect(bpm(page)).toHaveText('120');

  await speedSlider(page).fill('75');
  await expect(speed(page)).toHaveText('75%');
  await expect(bpm(page)).toHaveText('90');
});

test('tapping a bar moves playback and the cursor to that bar', async ({ user, page }) => {
  await openFixture(page, user, 'groove-120', 'Groove 120');
  await expect(status(page)).toHaveText('Bar 1 of 16');

  // The neighbouring bar: lands exactly on the bar under the tap.
  const next = await nextBarPoint(page);
  expect(await tapAndWaitForBar(page, next, 1)).toBe(2);
  await expectBarCursorOver(page, next);

  // A bar further on: scroll the score along (down in page layout, sideways in
  // horizontal) and tap the middle of the box. The cursor goes to the bar tapped.
  await viewport(page).evaluate((box) => {
    box.scrollBy({ left: box.clientWidth * 2, top: box.clientHeight / 2, behavior: 'instant' });
  });
  const frame = await scoreBox(page);
  // Horizontal layout is one line, so stay at the cursor's height there.
  const cursor = await barCursorBox(page);
  const far = {
    x: frame.x + frame.width / 2,
    y:
      expectedLayout(page) === 'page'
        ? await staffLineAt(page, frame.y + frame.height / 2)
        : cursor.y + cursor.height / 2,
  };
  const landed = await tapAndWaitForBar(page, far, 2);
  expect(landed).toBeGreaterThan(2);
  await expectBarCursorOver(page, far);

  // Playback starts from the tapped bar, not from bar 1.
  const tappedBar = await barNumber(page);
  await playButton(page).click();
  await expect(playButton(page)).toHaveText('Pause');
  await page.waitForTimeout(300);
  expect(await barNumber(page)).toBeGreaterThanOrEqual(tappedBar);
});

test('tapping a bar while playing seeks there and keeps playing', async ({ user, page }) => {
  await openFixture(page, user, 'groove-120', 'Groove 120');
  await speedSlider(page).fill('50');
  await playButton(page).click();
  await expect(playButton(page)).toHaveText('Pause');
  // Play may smooth-scroll the window to the score; measure the bar after it ends, or the tap misses.
  await windowScrollSettled(page);

  const point = await nextBarPoint(page);
  // At 50% a bar lasts 4 s, so the cursor is still on bar 1 here.
  const landed = await tapAndWaitForBar(page, point, 1);
  expect(landed).toBe(2);
  await expect(playButton(page)).toHaveText('Pause');
  await expect.poll(() => barNumber(page), { timeout: 10_000 }).toBe(3);
});

test('the cursor stays on screen through a tempo change, and BPM follows it', async ({
  user,
  page,
}) => {
  test.setTimeout(90_000);
  await openFixture(page, user, 'tempo-change', 'Tempo Change');
  await speedSlider(page).fill('200');
  await expect(bpm(page)).toHaveText('240');
  await playButton(page).click();
  await expect(playButton(page)).toHaveText('Pause');

  // Sample until the song ends. alphaTab scrolls smoothly, so allow the cursor
  // to be off screen briefly while a scroll runs, but never for a full second.
  const bpmsSeen = new Set<string>();
  let lastBar = 1;
  let offScreenSince: number | null = null;
  let longestOffScreen = 0;
  const started = Date.now();
  while ((await playButton(page).textContent()) === 'Pause' && Date.now() - started < 40_000) {
    bpmsSeen.add((await bpm(page).textContent()) ?? '');
    lastBar = Math.max(lastBar, await barNumber(page));
    const now = Date.now();
    if (await beatCursorOnScreen(page)) {
      offScreenSince = null;
    } else {
      offScreenSince ??= now;
      longestOffScreen = Math.max(longestOffScreen, now - offScreenSince);
    }
    await page.waitForTimeout(150);
  }

  // The end of the song rewinds to bar 1, so check how far it got while playing.
  expect(lastBar).toBeGreaterThanOrEqual(15);
  expect([...bpmsSeen]).toEqual(expect.arrayContaining(['240', '180']));
  expect(longestOffScreen).toBeLessThan(1000);
});

test('every song opens at 100% @one-size', async ({ user, page }) => {
  await openFixture(page, user, 'groove-120', 'Groove 120');
  await speedSlider(page).fill('150');
  await expect(speed(page)).toHaveText('150%');

  await page.reload();
  await expect(playButton(page)).toBeEnabled({ timeout: 20_000 });
  await expect(speed(page)).toHaveText('100%');
  await expect(speedSlider(page)).toHaveValue('100');
});

test('each tap lands on the bar tapped, through the tempo change, and BPM follows', async ({
  user,
  page,
}) => {
  await openFixture(page, user, 'tempo-change', 'Tempo Change');
  await expect(bpm(page)).toHaveText('120');

  // Bar by bar from 1 to 10, across line ends in page layout: never skips or misses.
  for (let expected = 2; expected <= 10; expected++) {
    expect(await tapNextBar(page)).toBe(expected);
    await expect(bpm(page)).toHaveText(expected < 9 ? '120' : '90');
  }
  await expect(status(page)).toHaveText('Bar 10 of 16');
  // Still paused: a tap moves playback, it doesn't start it.
  await expect(playButton(page)).toHaveText('Play');

  await speedSlider(page).fill('50');
  await expect(bpm(page)).toHaveText('45');

  // Playback starts from the tapped bar at the tapped bar's tempo.
  await playButton(page).click();
  await expect(playButton(page)).toHaveText('Pause');
  await page.waitForTimeout(500);
  expect(await barNumber(page)).toBe(10);
  await expect(bpm(page)).toHaveText('45');
});

test('a tap outside the bars, on the score margin, does not seek', async ({ user, page }) => {
  await openFixture(page, user, 'groove-120', 'Groove 120');
  expect(await tapNextBar(page)).toBe(2);

  await scrollScoreToStart(page);
  const frame = await scoreBox(page);
  // The top edge of the score is margin above the first line of music.
  await page.mouse.click(frame.x + frame.width / 2, frame.y + 4);
  await page.waitForTimeout(500);
  await expect(status(page)).toHaveText('Bar 2 of 16');
});

test('a touch tap seeks; a touch swipe scrolls the score without seeking', async ({
  user,
  page,
}, testInfo) => {
  test.skip(testInfo.project.name === 'desktop', 'touch devices only');
  await openFixture(page, user, 'groove-120', 'Groove 120');
  const cdp = await page.context().newCDPSession(page);
  const touch = (type: 'touchStart' | 'touchMove' | 'touchEnd', touchPoints: Point[]) =>
    cdp.send('Input.dispatchTouchEvent', { type, touchPoints });

  // A touch tap (no movement) on a bar seeks, the same as a click.
  const next = await nextBarPoint(page);
  await touch('touchStart', [next]);
  await touch('touchEnd', []);
  await expect.poll(() => barNumber(page)).toBe(2);
  await expectBarCursorOver(page, next);

  // Swipe sideways on a phone (one long line), up on a tablet (page layout),
  // starting on a bar. (A tap during the fling that follows only stops it, as
  // on a real phone, so the tap comes first.)
  await scrollScoreToStart(page);
  await scoreScrollSettled(page);
  const frame = await scoreBox(page);
  const cursor = await barCursorBox(page);
  const horizontal = expectedLayout(page) === 'horizontal';
  const start = horizontal
    ? { x: frame.x + frame.width - 30, y: cursor.y + cursor.height / 2 }
    : { x: frame.x + frame.width / 2, y: frame.y + frame.height - 40 };
  const step = horizontal ? { x: -25, y: 0 } : { x: 0, y: -25 };
  await touch('touchStart', [start]);
  for (let i = 1; i <= 10; i++) {
    await touch('touchMove', [{ x: start.x + step.x * i, y: start.y + step.y * i }]);
  }
  await touch('touchEnd', []);

  await expect
    .poll(() => viewport(page).evaluate((box) => box.scrollLeft + box.scrollTop))
    .toBeGreaterThan(50);
  await scoreScrollSettled(page);
  await expect(status(page)).toHaveText('Bar 2 of 16');
});

// QA issue 1: Play used to scroll the readout and Pause off the top of a phone.
for (const size of [
  { name: 'portrait', width: 390, height: 844 },
  { name: 'landscape', width: 844, height: 390 },
]) {
  test(`on a ${size.name} phone, Pause, the readout and the cursor stay on screen while playing`, async ({
    user,
    page,
  }, testInfo) => {
    test.skip(testInfo.project.name !== 'phone', 'phone sizes only');
    await page.setViewportSize({ width: size.width, height: size.height });
    await openFixture(page, user, 'groove-120', 'Groove 120');
    // From the top of the page, as when the song has just opened.
    await scrollWindowToTop(page);

    await playButton(page).click();
    await expect(playButton(page)).toHaveText('Pause');
    // Play folds the controls and scrolls the score box into view (smoothly) if it
    // still isn't all on show; either way, once the window is still, all of it is.
    await windowScrollSettled(page);
    expect(await onScreen(viewport(page))).toBe(true);

    for (let sample = 0; sample < 12; sample++) {
      await page.waitForTimeout(250);
      expect(await onScreen(playButton(page))).toBe(true);
      expect(await onScreen(bpm(page))).toBe(true);
      expect(await onScreen(speed(page))).toBe(true);
      expect(await beatCursorOnScreen(page)).toBe(true);
    }
    await playButton(page).click();
    await expect(playButton(page)).toHaveText('Play');
  });
}

// 12 QA after the QA fix round, issue 1: Play at the top of a phone's short page holds the
// fold as room above the score; rotating to landscape kept that room, which put the score box
// and the beat cursor below the 390 px window. Unit 06: the cursor stays in view through a
// rotation, portrait to landscape and back, and nothing is left over at the Pause.
test('rotating a phone while playing keeps the beat cursor on screen, portrait to landscape and back', async ({
  user,
  page,
}, testInfo) => {
  test.skip(testInfo.project.name !== 'phone', 'phone project only');
  const portrait = { width: 390, height: 844 };
  await page.setViewportSize(portrait);
  await openFixture(page, user, 'groove-120', 'Groove 120');
  await scrollWindowToTop(page);
  // At 50% the song lasts 64 s: still playing through both rotations.
  await speedSlider(page).fill('50');

  await playButton(page).click();
  await expect(playButton(page)).toHaveText('Pause');
  await windowScrollSettled(page);
  expect(await beatCursorOnScreen(page)).toBe(true);

  for (const size of [{ width: 844, height: 390 }, portrait]) {
    const at = `${size.width} x ${size.height}`;
    await page.setViewportSize(size);
    await windowScrollSettled(page);
    await expect.poll(() => beatCursorOnScreen(page), { message: at }).toBe(true);
    await expect(playButton(page), at).toHaveText('Pause');
  }

  await playButton(page).click();
  await expect(playButton(page)).toHaveText('Play');
  await expect(page.getByTestId('controls-slot')).toHaveCSS('margin-bottom', '0px');
});

// 12 Test after QA fix round 2: the rotation lands during the count-in, when the controls have
// folded (counting in is running) but nothing plays yet. The room goes at the rotation, the
// count-in carries on into playback with the beat cursor on screen, and the Pause leaves no
// room. Not asserted: the count-in number on screen after the turn, which it isn't (it ends
// below a landscape window: the handoff note's Test (after QA fix round 2), Bugs found 1).
test('rotating a phone during a count-in drops the room and plays on with the beat cursor on screen', async ({
  user,
  page,
}, testInfo) => {
  test.skip(testInfo.project.name !== 'phone', 'phone project only');
  const portrait = { width: 390, height: 844 };
  await page.setViewportSize(portrait);
  await openFixture(page, user, 'groove-120', 'Groove 120');
  await scrollWindowToTop(page);
  // At 50% two bars of count-in last 8 s: long enough to rotate in.
  await speedSlider(page).fill('50');
  await chooseCountIn(page, 2);

  await playButton(page).click();
  await expect(status(page)).toContainText('Counting in');
  const counter = page.getByTestId('count-in');
  await expect(counter).toBeVisible();

  await page.setViewportSize({ width: 844, height: 390 });
  await windowScrollSettled(page);
  await expect(status(page), 'still counting in after the rotation').toContainText('Counting in');
  await expect(counter).toBeVisible();
  await expect(page.getByTestId('controls-slot')).toHaveCSS('margin-bottom', '0px');

  await expect(status(page)).not.toContainText('Counting in', { timeout: 10_000 });
  await windowScrollSettled(page);
  await expect.poll(() => beatCursorOnScreen(page), { message: 'beat cursor' }).toBe(true);

  await page.setViewportSize(portrait);
  await windowScrollSettled(page);
  await expect.poll(() => beatCursorOnScreen(page), { message: 'back in portrait' }).toBe(true);
  await playButton(page).click();
  await expect(playButton(page)).toHaveText('Play');
  await expect(page.getByTestId('controls-slot')).toHaveCSS('margin-bottom', '0px');
});

// Fix round 1: the sticky bar must never sit over the score, swallow a tap
// meant for a bar, or pass its own taps through to the score.
for (const size of [null, { name: 'landscape phone', width: 844, height: 390 }]) {
  test(`with the page scrolled to the end while playing, a tap on the bar just below the sticky bar seeks${size ? ` (${size.name})` : ''}`, async ({
    user,
    page,
  }, testInfo) => {
    test.skip(size !== null && testInfo.project.name !== 'phone', 'phone project only');
    if (size) await page.setViewportSize({ width: size.width, height: size.height });
    await openFixture(page, user, 'groove-120', 'Groove 120');
    await scrollWindowToTop(page);
    // At 50% a bar lasts 4 s, so the cursor is still on bar 1 for the taps.
    await speedSlider(page).fill('50');
    await playButton(page).click();
    await expect(playButton(page)).toHaveText('Pause');
    await windowScrollSettled(page);
    // As far down as the page goes: the score at its closest to the sticky bar.
    await page.evaluate(() =>
      window.scrollTo({ top: document.documentElement.scrollHeight, behavior: 'instant' }),
    );
    await windowScrollSettled(page);

    const bar = await boxOf(jamBar(page), 'sticky bar');
    const frame = await scoreBox(page);
    const cursor = await barCursorBox(page);
    const barBottom = bar.y + bar.height;
    expect(frame.y).toBeGreaterThanOrEqual(barBottom);
    expect(cursor.y).toBeGreaterThanOrEqual(barBottom);
    expect(await beatCursorOnScreen(page)).toBe(true);

    // A tap on the sticky bar's readout is the bar's: no seek, playback goes on.
    const readout = await boxOf(bpm(page), 'BPM readout');
    await page.mouse.click(readout.x + readout.width / 2, readout.y + readout.height / 2);
    await page.waitForTimeout(500);
    await expect(status(page)).toHaveText('Bar 1 of 16');
    await expect(playButton(page)).toHaveText('Pause');

    // The next bar, on the score's top line, right under the sticky bar.
    const next = await nextBarPoint(page);
    expect(next.y).toBeGreaterThan(barBottom);
    // Exactly the bar tapped. (While playing, alphaTab then scrolls its line into view.)
    expect(await tapAndWaitForBar(page, next, 1)).toBe(2);
    await expect(playButton(page)).toHaveText('Pause');
    expect(await onScreen(playButton(page))).toBe(true);
    expect(await onScreen(bpm(page))).toBe(true);
  });
}

test('Play/Pause in the sticky bar works from the keyboard @one-size', async ({ user, page }) => {
  await openFixture(page, user, 'groove-120', 'Groove 120');
  await playButton(page).focus();
  await page.keyboard.press('Space');
  await expect(playButton(page)).toHaveText('Pause');
  await expect(playButton(page)).toBeFocused();
  await expect.poll(() => barNumber(page), { timeout: 10_000 }).toBeGreaterThan(1);

  await page.keyboard.press('Enter');
  await expect(playButton(page)).toHaveText('Play');
  await expect(playButton(page)).toBeFocused();
  // Paused means paused: the bar stays put.
  const pausedAt = await barNumber(page);
  await page.waitForTimeout(1000);
  expect(await barNumber(page)).toBe(pausedAt);

  // Next in tab order: the rest of the controls.
  await page.keyboard.press('Tab');
  await expect(page.getByRole('button', { name: 'Back to start' })).toBeFocused();
});

// Unit 20 batch 3 (13.26): alphaTab scrolls the box to its cursor at about the moment Play
// is enabled. On a phone that left the one line of music 40 to 47 px along, the track's name
// and the bar number cut off (06 QA). The song opens on bar 1 with nothing scrolled away to
// its left, at every size, and Play from bar 1 leaves it so. (Down a page the first line's
// own top is at the box's top, as before: the title above it gives way to the bars.)
test('the tab opens with nothing scrolled away to the left of bar 1, and Play from bar 1 keeps it so', async ({
  user,
  page,
}) => {
  await openFixture(page, user, 'groove-120', 'Groove 120');
  // `openFixture` has waited for the box to stop moving; a late scroll would still show here.
  await page.waitForTimeout(500);
  const atStart = () =>
    viewport(page).evaluate((element) => {
      const frame = element.getBoundingClientRect();
      const surface = element.querySelector('.at-surface')?.getBoundingClientRect();
      return {
        scrollLeft: element.scrollLeft,
        // The drawn score starts at the box's own left edge, not to the left of it.
        surfaceLeft: surface ? Math.round(surface.left - frame.left - element.clientLeft) : null,
      };
    });
  expect(await atStart()).toEqual({ scrollLeft: 0, surfaceLeft: 0 });
  expect(await barNumber(page)).toBe(1);

  // Slow enough that bar 1 is still playing when it is looked at: two seconds a bar.
  await speedSlider(page).fill('50');
  await chooseCountIn(page, 0);
  await playButton(page).click();
  await expect(playButton(page)).toHaveText('Pause');
  await page.waitForTimeout(600);
  const playing = await atStart();
  expect(await barNumber(page)).toBe(1);
  expect(playing).toEqual({ scrollLeft: 0, surfaceLeft: 0 });
  await playButton(page).click();
  await expect(playButton(page)).toHaveText('Play');
});
