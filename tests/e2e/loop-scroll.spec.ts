/// <reference lib="dom" />
import type { Page } from '@playwright/test';
import { expect, signIn, test, type E2eUser } from './auth';
import {
  chooseLoopAction,
  closeLoopPanel,
  commit,
  firstBarField,
  highlightBoxes,
  lastBarField,
  playLoopButton,
  loopBpmField,
  loopForm,
  loopPanel,
  loopItem,
  loopPanelToggle,
  loopPercentField,
  loopSpeed,
  newLoopButton,
  openLoopPanel,
  saveLoopButton,
  saveNewLoop,
  exitLoop,
  expectLooping,
  setSpeed,
} from './loopsPage';
import {
  barCursorBox,
  contains,
  chooseCountIn,
  chooseCountInMode,
  expectedLayout,
  openFixture,
  openSongPlayer,
  overlaps,
  playButton,
  recordedStatuses,
  recordStatuses,
  scoreBox,
  settledScoreTop,
  scrollScoreToStart,
  status,
  uploadFixture,
  viewport,
  scoreSettled,
  windowScrollSettled,
  type Box,
  type Point,
} from './playerPage';
import { addLoops, backTo, openPractice, overviewItem } from './practicePage';

// Unit 08, QA fix round 1: on a phone "Play loop" closes the sheet, and the score
// box scrolls to the bar a count-in counts into, or a paused loop starts on.
// Nothing here listens to audio; these check where things are on the page, and when.

/** Measured positions are whole or half pixels; a bar this close to an edge is inside it. */
const EDGE_PX = 2;

/** Whether all of `inner` is inside `outer`. */
const inside = (outer: Box, inner: Box) =>
  inner.x >= outer.x - EDGE_PX &&
  inner.y >= outer.y - EDGE_PX &&
  inner.x + inner.width <= outer.x + outer.width + EDGE_PX &&
  inner.y + inner.height <= outer.y + outer.height + EDGE_PX;

/** Just inside the start of a highlight block: a point on the loop's first bar. */
const startOf = (block: Box): Point => ({ x: block.x + 20, y: block.y + block.height / 2 });

/** Whether the bar the cursor is on, all of it, is inside the score box. */
const cursorBarInScoreBox = async (page: Page) =>
  inside(await scoreBox(page), await barCursorBox(page));

/** Whether the start of the highlighted loop is inside the score box. */
async function loopStartInScoreBox(page: Page): Promise<boolean> {
  const [first] = await highlightBoxes(page);
  return first !== undefined && contains(await scoreBox(page), startOf(first));
}

const scoreScroll = (page: Page) =>
  viewport(page).evaluate((box) => ({ left: box.scrollLeft, top: box.scrollTop }));

/** Scrolls the score box, and only the box, as far from the start of the song as it goes. */
const scrollScoreToEnd = (page: Page) =>
  viewport(page).evaluate((box) =>
    box.scrollTo({ left: box.scrollWidth, top: box.scrollHeight, behavior: 'instant' }),
  );

/** One look at the page, taken in a single frame so its boxes belong to the same moment. */
interface Sample {
  status: string;
  /** The count-in beat on show in the player, as "bar.beat"; null before the first. */
  beat: string | null;
  /** Which count-in this was taken in, counting from 1; 0 outside one. */
  countInNumber: number;
  /** Milliseconds since that count-in began. */
  sinceCountIn: number;
  scoreBox: Box;
  /** The first highlighted block: it starts on the loop's first bar. */
  loopStart: Box | null;
  /** The big count-in number. */
  number: Box | null;
  /** Whether the loop panel or the tab bar is drawn over the middle of the number. */
  numberCovered: boolean;
  /** The same for the start of the loop's first bar. */
  loopStartCovered: boolean;
  panel: Box | null;
  /** The sheet header's `aria-expanded` (below 1024 px). */
  sheetExpanded: string | null;
  /** The window, down to the top of the phone's fixed tab bar. */
  visible: Box;
}

interface RecorderWindow {
  __drumPalPlayer?: {
    getSnapshot(): { status: string; countIn: { bar: number; beat: number } | null };
    subscribe(listener: () => void): void;
  } | null;
  __samples?: Sample[];
}

/**
 * From now on, measures the page each time the player's status or count-in
 * beat changes: once the change has been painted, where the score box, the
 * loop's first bar, the count-in number and the loop panel are. Read by the
 * page itself, so a count-in a second long is measured on every beat.
 */
async function recordGeometry(page: Page): Promise<void> {
  await page.evaluate(() => {
    const debug = window as unknown as RecorderWindow;
    const player = debug.__drumPalPlayer;
    if (!player) throw new Error('No player on window.__drumPalPlayer');
    const samples: Sample[] = [];
    debug.__samples = samples;

    const boxOf = (element: Element | null | undefined): Box | null => {
      if (!element) return null;
      const rect = element.getBoundingClientRect();
      return { x: rect.x, y: rect.y, width: rect.width, height: rect.height };
    };
    const covered = (x: number, y: number) =>
      document
        .elementFromPoint(x, y)
        ?.closest('[data-testid="loop-panel"], nav[aria-label="Main"]') != null;
    const state = () => {
      const { status, countIn } = player.getSnapshot();
      return { status, beat: countIn ? `${countIn.bar}.${countIn.beat}` : null };
    };
    const key = ({ status, beat }: { status: string; beat: string | null }) => `${status} ${beat}`;

    let countInNumber = 0;
    let countInBegan = 0;
    let last = state();

    const measure = (taken: { status: string; beat: string | null }) => {
      // Something else has happened since: this frame no longer shows what was to be measured.
      if (key(state()) !== key(taken)) return;
      const score = boxOf(document.querySelector('[data-testid="score-viewport"]'));
      if (!score) return;
      const panelElement = document.querySelector('[data-testid="loop-panel"]');
      const loopStart = boxOf(document.querySelector('.bar-highlight > div'));
      const number = boxOf(document.querySelector('[data-testid="count-in-beat"]'));
      const tabBar = Array.from(document.querySelectorAll('nav[aria-label="Main"]'))
        .filter((nav) => getComputedStyle(nav).position === 'fixed')
        .map((nav) => nav.getBoundingClientRect())
        .find((rect) => rect.height > 0);
      samples.push({
        ...taken,
        countInNumber: taken.status === 'countingIn' ? countInNumber : 0,
        sinceCountIn: performance.now() - countInBegan,
        scoreBox: score,
        loopStart,
        number,
        numberCovered: number
          ? covered(number.x + number.width / 2, number.y + number.height / 2)
          : false,
        loopStartCovered: loopStart
          ? covered(loopStart.x + 20, loopStart.y + loopStart.height / 2)
          : false,
        panel: boxOf(panelElement),
        sheetExpanded:
          panelElement?.querySelector('button[aria-controls]')?.getAttribute('aria-expanded') ??
          null,
        visible: {
          x: 0,
          y: 0,
          width: window.innerWidth,
          height: tabBar?.top ?? window.innerHeight,
        },
      });
    };

    player.subscribe(() => {
      const now = state();
      if (key(now) === key(last)) return;
      if (now.status === 'countingIn' && last.status !== 'countingIn') {
        countInNumber += 1;
        countInBegan = performance.now();
      }
      last = now;
      // Two frames on: React has rendered the change and the browser has laid it out.
      requestAnimationFrame(() => requestAnimationFrame(() => measure(now)));
    });
  });
}

const samples = (page: Page) =>
  page.evaluate(() => (window as unknown as RecorderWindow).__samples ?? []);

/** The beats a count-in of `bars` bars of 4/4 shows, as the recorder names them. */
const beatsOf = (bars: number) =>
  Array.from({ length: bars * 4 }, (_, index) => `${Math.floor(index / 4) + 1}.${(index % 4) + 1}`);

/** Play's smooth scroll of the window to the score is over by now; boxes are where they stay. */
const WINDOW_SETTLED_MS = 1000;

for (const bars of [1, 2] as const) {
  // 08 QA issue 1, through the whole count-in: every beat, not one moment of it.
  test(`Play loop with a ${bars}-bar count-in: on every beat the number is in the clear and the loop’s first bar is in the score box`, async ({
    user,
    page,
  }, testInfo) => {
    test.setTimeout(60_000);
    await openFixture(page, user, 'groove-120', 'Groove 120');
    test.skip(
      testInfo.project.name === 'desktop',
      'at 1440 px the score has the whole width and this song’s bars are on show: nothing to scroll',
    );
    // Half speed: a beat lasts a second, so each one is on show long enough to measure.
    await setSpeed(page, 50);
    await saveNewLoop(page, { name: 'Late fill', firstBar: 13, lastBar: 14 });
    await chooseCountIn(page, bars);

    // Back to the top of the song, with the score on bar 1.
    await exitLoop(page);
    await page.getByRole('button', { name: 'Back to start' }).click();
    await expect(status(page)).toHaveText('Bar 1 of 16');
    await scrollScoreToStart(page);
    const scrollBefore = await scoreScroll(page);

    await openLoopPanel(page);
    await recordGeometry(page);
    await playLoopButton(page, 'Late fill').click();
    await expect(status(page)).toHaveText('Bar 13 of 16 · Counting in…');

    // All of the loop's first bar is in the score box while it counts, and the box did scroll.
    await expect.poll(() => cursorBarInScoreBox(page)).toBe(true);
    expect(await loopStartInScoreBox(page)).toBe(true);
    expect(await scoreScroll(page)).not.toEqual(scrollBefore);
    await expect(status(page)).toContainText('Counting in');

    // The panel: the sheet closed, with the loop's name on its header.
    await expect(loopPanelToggle(page)).toHaveAttribute('aria-expanded', 'false');
    await expect(loopPanel(page)).toContainText('Loop: Late fill');

    // Let the count-in run out, then read what the page looked like on each beat of it.
    await expect(status(page)).not.toContainText('Counting in', { timeout: 15_000 });
    await expect(playButton(page)).toHaveText('Pause');
    await expect(status(page)).toContainText(/Bar 1[34] of 16/);
    const counted = (await samples(page)).filter((sample) => sample.status === 'countingIn');
    const onBeats = counted.filter((sample) => sample.beat !== null);
    expect(onBeats.map((sample) => sample.beat)).toEqual(beatsOf(bars));

    for (const sample of counted) {
      const at = `count-in beat ${sample.beat ?? '(before the first)'}`;
      // From the first frame of the count-in, not only on the downbeat.
      expect(sample.loopStart, at).not.toBeNull();
      expect(contains(sample.scoreBox, startOf(sample.loopStart!)), at).toBe(true);
      expect(sample.sheetExpanded, at).toBe('false');
    }
    for (const sample of onBeats) {
      const at = `count-in beat ${sample.beat}`;
      expect(sample.number, at).not.toBeNull();
      // The number is over the score, whatever else is going on.
      expect(overlaps(sample.scoreBox, sample.number!), at).toBe(true);
    }
    const settled = onBeats.filter((sample) => sample.sinceCountIn >= WINDOW_SETTLED_MS);
    // Every beat but the first of each count-in comes a second or more after it began.
    expect(settled.length).toBeGreaterThanOrEqual(bars * 4 - 1);
    for (const sample of settled) {
      const at = `count-in beat ${sample.beat}`;
      // All of the number is in the window, above the tab bar, with no panel over it.
      expect(inside(sample.visible, sample.number!), at).toBe(true);
      expect(sample.numberCovered, at).toBe(false);
      expect(sample.panel !== null && overlaps(sample.panel, sample.number!), at).toBe(false);
      // And the loop's first bar can be read: in the window, with nothing over it.
      expect(contains(sample.visible, startOf(sample.loopStart!)), at).toBe(true);
      expect(sample.loopStartCovered, at).toBe(false);
    }

    await playButton(page).click();
    await expect(playButton(page)).toHaveText('Play');
  });
}

test('the panel after Play loop: the sheet closed; reopened it has the playing loop and its speed, and switching or restarting leaves it open', async ({
  user,
  page,
}) => {
  test.setTimeout(60_000);
  await openFixture(page, user, 'groove-120', 'Groove 120');
  await setSpeed(page, 80);
  await saveNewLoop(page, { name: 'First', firstBar: 1, lastBar: 2 });
  // Out of the loop, so 100% is jam speed and not First's (a loop keeps the speed it is played at).
  await exitLoop(page);
  await setSpeed(page, 100);
  await saveNewLoop(page, { name: 'Second', firstBar: 5, lastBar: 6 });
  await openLoopPanel(page);

  // The press that starts playback.
  await playLoopButton(page, 'First').click();
  await expect(playButton(page)).toHaveText('Pause');
  await expect(loopPanelToggle(page)).toHaveAttribute('aria-expanded', 'false');
  // Closed, the sheet is only its header, which names the loop.
  await expect(loopPanel(page)).toContainText('Loop: First');
  await expect(loopSpeed(page)).toBeHidden();
  await expect.poll(async () => (await loopPanel(page).boundingBox())?.height).toBeLessThan(60);
  await expectLooping(page, 'First', 'Bars 1 to 2');

  // Opened again while it plays: the playing loop and its speed control, at its saved speed.
  await recordStatuses(page);
  await openLoopPanel(page);
  await expect(loopPanel(page).getByRole('region', { name: 'Practising First' })).toBeVisible();
  await expect(loopSpeed(page)).toBeVisible();
  await expect(loopPercentField(page)).toHaveValue('80');
  await expect(loopBpmField(page)).toHaveValue('96');
  // The sheet comes back scrolled to the list item that was pressed, with the speed control
  // above it (see "Bugs found" in the handoff note): it is there to scroll to and to use.
  await loopPercentField(page).scrollIntoViewIfNeeded();
  await expect(loopPercentField(page)).toBeInViewport({ ratio: 1 });
  await commit(loopPercentField(page), '90');
  await expect(loopBpmField(page)).toHaveValue('108');

  // Another loop, then a restart, while playing: no count-in follows, so the panel stays.
  await playLoopButton(page, 'Second').click();
  await expectLooping(page, 'Second', 'Bars 5 to 6');
  await expect(loopPanelToggle(page)).toHaveAttribute('aria-expanded', 'true');
  await expect(loopPanel(page).getByRole('region', { name: 'Practising Second' })).toBeVisible();
  await expect(loopPercentField(page)).toHaveValue('100');
  await expect(loopPanel(page).getByRole('button', { name: 'Restart loop Second' })).toBeVisible();
  await playLoopButton(page, 'Second').click();
  await expect(loopPanelToggle(page)).toHaveAttribute('aria-expanded', 'true');
  await expect(loopSpeed(page)).toBeVisible();
  await expect(status(page)).toContainText(/Bar [56] of 16/);

  // None of it stopped playback.
  await expect(playButton(page)).toHaveText('Pause');
  expect(await recordedStatuses(page)).toEqual(['playing']);

  // Paused, the same button starts playback again, and that closes the sheet again.
  await playButton(page).click();
  await expect(playButton(page)).toHaveText('Play');
  await expect(loopPanelToggle(page)).toHaveAttribute('aria-expanded', 'true');
  await playLoopButton(page, 'Second').click();
  await expect(playButton(page)).toHaveText('Pause');
  await expect(loopPanelToggle(page)).toHaveAttribute('aria-expanded', 'false');

  await playButton(page).click();
  await expect(playButton(page)).toHaveText('Play');
});

// The sheet lies over the score at every width, so Play loop closes it at every width.
for (const width of [767, 1023, 1024, 1440]) {
  test(`at ${width} px wide, Play loop closes the sheet`, async ({ user, page }, testInfo) => {
    test.skip(testInfo.project.name !== 'desktop', 'one browser is enough for the breakpoint');
    await page.setViewportSize({ width, height: 900 });
    await openFixture(page, user, 'groove-120', 'Groove 120');
    await saveNewLoop(page, { name: 'Edge', firstBar: 3, lastBar: 4 });
    await openLoopPanel(page);

    await playLoopButton(page, 'Edge').click();

    await expect(playButton(page)).toHaveText('Pause');
    await expect(loopPanelToggle(page)).toHaveAttribute('aria-expanded', 'false');
    await expect(loopSpeed(page)).toBeHidden();

    await playButton(page).click();
    await expect(playButton(page)).toHaveText('Play');
  });
}

// Copilot review on #18: an open "More" button carries aria-controls too, so the shared steps'
// sheet header matched two buttons and closing the sheet failed in strict mode.
test('the loop sheet closes with a loop’s More menu open', async ({ user, page }) => {
  await openFixture(page, user, 'groove-120', 'Groove 120');
  await saveNewLoop(page, { name: 'Menu', firstBar: 3, lastBar: 4 });
  await openLoopPanel(page);
  const more = loopItem(page, 'Menu').getByRole('button', { name: 'More actions for Menu' });
  await more.click();
  await expect(more).toHaveAttribute('aria-expanded', 'true');

  await closeLoopPanel(page);

  await expect(loopPanel(page).getByRole('menu')).toHaveCount(0);
});

test('with a count-in before every repeat, each repeat’s count-in has the loop’s first bar back in the score box', async ({
  user,
  page,
}, testInfo) => {
  test.setTimeout(90_000);
  // Long enough at each size that playing to the loop's end scrolls its first bar out of the
  // box: two bars side by side on a phone, lines down the page on the others.
  const lastBar = { phone: 6, tablet: 12, desktop: 12 }[testInfo.project.name];
  if (!lastBar) throw new Error(`No loop for project ${testInfo.project.name}`);
  await openFixture(page, user, 'groove-120', 'Groove 120');
  await chooseCountIn(page, 1);
  await chooseCountInMode(page, 'every_repeat');
  // A bar, and the count-in, last a second.
  await setSpeed(page, 200);
  await saveNewLoop(page, { name: 'Round', firstBar: 5, lastBar });
  await closeLoopPanel(page);
  await expect(status(page)).toHaveText('Bar 5 of 16');
  await recordGeometry(page);
  await recordStatuses(page);

  await playButton(page).click();
  await expect
    .poll(async () => (await recordedStatuses(page)).join(' '), { timeout: 60_000 })
    .toContain('countingIn playing countingIn playing countingIn playing');
  const statuses = await recordedStatuses(page);
  const all = await samples(page);
  await playButton(page).click();
  await expect(playButton(page)).toHaveText('Play');

  // Unit 07's behaviour is as it was: count in, play, count in, play, and never a stop between.
  expect(statuses.slice(1)).not.toContain('ready');

  const counted = all.filter((sample) => sample.status === 'countingIn');
  const countIns = new Set(counted.map((sample) => sample.countInNumber));
  expect(countIns.size).toBeGreaterThanOrEqual(3);
  for (const countInNumber of countIns) {
    const ofThisOne = counted.filter((sample) => sample.countInNumber === countInNumber);
    // Its first frame and its beats: at least the status change and three of the four beats.
    expect(ofThisOne.length, `count-in ${countInNumber}`).toBeGreaterThanOrEqual(4);
    for (const sample of ofThisOne) {
      const at = `count-in ${countInNumber}, beat ${sample.beat ?? '(before the first)'}`;
      expect(sample.loopStart, at).not.toBeNull();
      expect(contains(sample.scoreBox, startOf(sample.loopStart!)), at).toBe(true);
    }
  }
});

/**
 * Whether a count-in is on and whether the start of the highlighted loop is in
 * the score box, both read in the same instant.
 */
const loopStartDuringCountIn = (page: Page) =>
  page.evaluate(() => {
    const statusText = document.querySelector('[data-testid="player-status"]')?.textContent ?? '';
    const frame = document.querySelector('[data-testid="score-viewport"]')?.getBoundingClientRect();
    const first = document.querySelector('.bar-highlight > div')?.getBoundingClientRect();
    if (!frame || !first) return 'nothing to measure';
    if (!statusText.includes('Counting in')) return 'not counting in';
    const x = first.x + 20;
    const y = first.y + first.height / 2;
    const inBox = x >= frame.left && x <= frame.right && y >= frame.top && y <= frame.bottom;
    return `counting in, first bar ${inBox ? 'in' : 'out of'} the box`;
  });

test('with a count-in before every repeat, the score box is scrolled back at the wrap, not left at the loop’s end', async ({
  user,
  page,
}, testInfo) => {
  test.setTimeout(90_000);
  // A loop whose first bar the box leaves behind by its last. On a tablet in portrait, two
  // bars a line, the whole song is barely taller than the box: only a loop from bar 2 to the
  // end scrolls its first bar out.
  const bars = {
    phone: { firstBar: 5, lastBar: 6 },
    tablet: { firstBar: 2, lastBar: 16 },
    desktop: { firstBar: 5, lastBar: 12 },
  }[testInfo.project.name];
  if (!bars) throw new Error(`No loop for project ${testInfo.project.name}`);
  const { firstBar, lastBar } = bars;
  await openFixture(page, user, 'groove-120', 'Groove 120');
  test.skip(
    testInfo.project.name === 'desktop',
    'at 1440 px the score has the whole width and this song’s bars are on show: nothing to scroll',
  );
  await chooseCountIn(page, 2);
  await chooseCountInMode(page, 'every_repeat');
  await setSpeed(page, 200);
  await saveNewLoop(page, { name: 'Round', firstBar, lastBar });
  await closeLoopPanel(page);
  await recordStatuses(page);
  await playButton(page).click();

  // On the loop's last bar the box has followed the cursor away from the first bar.
  await expect(status(page)).toHaveText(`Bar ${lastBar} of 16`, { timeout: 30_000 });
  await expect.poll(() => loopStartInScoreBox(page)).toBe(false);

  // The repeat's count-in (two seconds here) has the first bar back from its start: read ten
  // times over its first second, with the status and the boxes taken in the same instant, so
  // a scroll that only came once playback started again would not count.
  await expect(status(page)).toHaveText(`Bar ${firstBar} of 16 · Counting in…`, {
    timeout: 10_000,
  });
  const reads: string[] = [];
  for (let read = 0; read < 10; read++) {
    reads.push(await loopStartDuringCountIn(page));
    await page.waitForTimeout(100);
  }
  const during = reads.filter((read) => read.startsWith('counting in'));
  expect(during.length).toBeGreaterThanOrEqual(5);
  expect([...new Set(during)]).toEqual(['counting in, first bar in the box']);
  expect((await recordedStatuses(page)).join(' ')).toContain('countingIn playing countingIn');

  await playButton(page).click();
  await expect(playButton(page)).toHaveText('Play');
});

test('Play with a count-in after the score was scrolled away brings the bar it counts into back', async ({
  user,
  page,
}, testInfo) => {
  await openFixture(page, user, 'groove-120', 'Groove 120');
  test.skip(
    testInfo.project.name === 'desktop',
    'at 1440 px the score has the whole width and this song’s bars are on show: nothing to scroll',
  );
  await chooseCountIn(page, 2);
  // Eight seconds of count-in.
  await setSpeed(page, 50);
  await expect(status(page)).toHaveText('Bar 1 of 16');

  // The user reads ahead to the end of the song; bar 1, where playback is, is out of the box.
  await scrollScoreToEnd(page);
  await expect.poll(() => cursorBarInScoreBox(page)).toBe(false);
  const scrolledAway = await scoreScroll(page);

  await playButton(page).click();
  await expect(status(page)).toHaveText('Bar 1 of 16 · Counting in…');
  await expect.poll(() => cursorBarInScoreBox(page)).toBe(true);
  expect(await scoreScroll(page)).not.toEqual(scrolledAway);
  // It came back during the count-in, not with the downbeat.
  await expect(page.getByTestId('count-in-beat')).toBeVisible();
  await expect(status(page)).toContainText('Counting in');
  await expect(playButton(page)).toHaveText('Pause');

  await playButton(page).click();
  await expect(playButton(page)).toHaveText('Play');
  await expect(status(page)).toHaveText('Bar 1 of 16');
});

interface SeekWindow {
  __drumPalPlayer?: { seekToBar(barNumber: number): boolean } | null;
}

/** Moves playback to a bar on the player itself, which never scrolls the score. */
async function seekWithoutTapping(page: Page, bar: number): Promise<void> {
  await page.evaluate((barNumber) => {
    const player = (window as unknown as SeekWindow).__drumPalPlayer;
    if (!player) throw new Error('No player on window.__drumPalPlayer');
    player.seekToBar(barNumber);
  }, bar);
  await expect(status(page)).toHaveText(`Bar ${bar} of 16`);
}

test('a tap on a bar that is only partly on show seeks there and the score does not move under the finger', async ({
  user,
  page,
}, testInfo) => {
  const touch = testInfo.project.use.hasTouch === true;
  const sideways = expectedLayout(page) === 'horizontal';
  await openFixture(page, user, 'groove-120', 'Groove 120');
  test.skip(
    testInfo.project.name === 'desktop',
    'at 1440 px the score has the whole width and this song’s bars are on show: nothing to scroll',
  );
  await expect(status(page)).toHaveText('Bar 1 of 16');

  // Where bar 2 is: the cursor shows it. Then back to bar 1, with the score where it was.
  const bar1 = await barCursorBox(page);
  await seekWithoutTapping(page, 2);
  await expect
    .poll(async () => {
      const cursor = await barCursorBox(page);
      return cursor.x !== bar1.x || cursor.y !== bar1.y;
    })
    .toBe(true);
  const bar2 = await barCursorBox(page);
  await seekWithoutTapping(page, 1);
  await expect.poll(async () => (await barCursorBox(page)).x).toBe(bar1.x);

  // Scroll the box so half of bar 2 is cut off: by the right edge in the phone's one
  // line, by the top edge in the page layout.
  const frame = await scoreBox(page);
  const before = await scoreScroll(page);
  await viewport(page).evaluate(
    (box, by) => box.scrollBy({ ...by, behavior: 'instant' }),
    sideways
      ? { left: bar2.x + bar2.width / 2 - (frame.x + frame.width), top: 0 }
      : { left: 0, top: bar2.y + bar2.height / 2 - frame.y },
  );
  const scrolled = await scoreScroll(page);
  const shownBar2: Box = {
    ...bar2,
    x: bar2.x - (scrolled.left - before.left),
    y: bar2.y - (scrolled.top - before.top),
  };
  // Half of it is outside the box now.
  expect(inside(frame, shownBar2)).toBe(false);
  const visiblePart: Point = sideways
    ? { x: frame.x + frame.width - bar2.width / 4, y: bar2.y + bar2.height / 2 }
    : { x: shownBar2.x + bar2.width / 2, y: frame.y + bar2.height / 4 };
  expect(contains(shownBar2, visiblePart)).toBe(true);
  expect(contains(frame, visiblePart)).toBe(true);
  // Nothing fixed (the sticky bar, the tab bar) is over the point about to be tapped.
  expect(
    await page.evaluate(
      ({ x, y }) =>
        document.elementFromPoint(x, y)?.closest('[data-testid="score-viewport"]') != null,
      visiblePart,
    ),
  ).toBe(true);
  const windowBefore = await page.evaluate(() => window.scrollY);

  if (touch) await page.touchscreen.tap(visiblePart.x, visiblePart.y);
  else await page.mouse.click(visiblePart.x, visiblePart.y);

  // It is a seek to the bar tapped, and the cursor is under the finger.
  await expect(status(page)).toHaveText('Bar 2 of 16');
  await expect.poll(async () => contains(await barCursorBox(page), visiblePart)).toBe(true);
  // Long enough for any scroll to have started and ended.
  await page.waitForTimeout(500);
  expect(await scoreScroll(page)).toEqual(scrolled);
  expect(await page.evaluate(() => window.scrollY)).toBe(windowBefore);
  // Still half out of the box: it was not pulled to the start of it.
  expect(await cursorBarInScoreBox(page)).toBe(false);
  await expect(playButton(page)).toHaveText('Play');
});

test('paused: a loop saved from typed bars, another one, and its bars edited each scroll the score to the loop’s first bar', async ({
  user,
  page,
}, testInfo) => {
  test.setTimeout(60_000);
  await openFixture(page, user, 'groove-120', 'Groove 120');
  test.skip(
    testInfo.project.name === 'desktop',
    'at 1440 px the score has the whole width and this song’s bars are on show: nothing to scroll',
  );
  await scrollScoreToStart(page);
  const atStart = await scoreScroll(page);

  /** The loop's first bar, all of it, is in the score box, under the start of the highlight. */
  async function expectLoopStartOnShow(bar: number): Promise<void> {
    await expect(status(page)).toHaveText(`Bar ${bar} of 16`);
    await expect.poll(() => cursorBarInScoreBox(page)).toBe(true);
    await expect.poll(() => loopStartInScoreBox(page)).toBe(true);
    // The cursor and the highlight are read one after the other: not while the window moves.
    await windowScrollSettled(page);
    const [first] = await highlightBoxes(page);
    if (!first) throw new Error('No highlight');
    expect(contains(await barCursorBox(page), startOf(first))).toBe(true);
    // Showing a bar starts nothing.
    await expect(playButton(page)).toHaveText('Play');
  }

  // Far from the cursor: QA's case, where the highlight was 1,400 px off to the right.
  await saveNewLoop(page, { name: 'Late', firstBar: 13, lastBar: 14 });
  await expectLoopStartOnShow(13);
  expect(await scoreScroll(page)).not.toEqual(atStart);

  // The song's last bar: there is no room to bring it to the start of the box, and it still shows.
  await saveNewLoop(page, { name: 'Last bar', firstBar: 16, lastBar: 16 });
  await expectLoopStartOnShow(16);

  // And back to the top.
  await saveNewLoop(page, { name: 'Early', firstBar: 1, lastBar: 2 });
  await expectLoopStartOnShow(1);

  // The paused loop's bars, edited: the score goes to its new first bar.
  await chooseLoopAction(page, 'Early', 'Edit');
  await firstBarField(page).fill('9');
  await lastBarField(page).fill('10');
  await saveLoopButton(page).click();
  await expect(loopForm(page)).toHaveCount(0);
  await expectLooping(page, 'Early', 'Bars 9 to 10');
  await expectLoopStartOnShow(9);

  // A bar already on show is left where it is: choosing its neighbour moves nothing.
  const settled = await scoreScroll(page);
  await chooseLoopAction(page, 'Early', 'Edit');
  await lastBarField(page).fill('9');
  await saveLoopButton(page).click();
  await expectLooping(page, 'Early', 'Bar 9');
  await page.waitForTimeout(300);
  expect(await scoreScroll(page)).toEqual(settled);
});

/**
 * Whether the middle of the bar under alphaTab's cursor (bar 1 on a fresh
 * page) is in the window and nothing is over it: a tap there picks the bar.
 */
async function cursorBarTappable(page: Page): Promise<{ point: Point; tappable: boolean }> {
  await scoreSettled(page);
  const cursor = await barCursorBox(page);
  const point = { x: cursor.x + cursor.width / 2, y: cursor.y + cursor.height / 2 };
  const tappable = await page.evaluate(
    ({ x, y }) =>
      y >= 0 &&
      y <= window.innerHeight &&
      document.elementFromPoint(x, y)?.closest('[data-testid="score-viewport"]') != null,
    point,
  );
  return { point, tappable };
}

// 16 QA issue 1: the overview's "New loop" and a row's Edit open the jam page with the loop form
// in the sheet, which asks for taps on the score; on a phone the page stayed at its top and the
// sheet covered all of the score. The score's first line comes on screen above the sheet.
for (const turned of [false, true]) {
  for (const link of ['New loop', 'Edit'] as const) {
    const where = turned ? ' on a phone in landscape' : '';
    test(`the overview's ${link} opens the form with the score's bars on show to tap${where}`, async ({
      user,
      page,
    }, testInfo) => {
      const touch = testInfo.project.use.hasTouch === true;
      if (turned) {
        test.skip(testInfo.project.name !== 'phone', 'a phone turned on its side');
        await page.setViewportSize({ width: 844, height: 390 });
      }
      await openFixture(page, user, 'groove-120', 'Groove 120');
      if (link === 'Edit') await saveNewLoop(page, { name: 'Verse', firstBar: 5, lastBar: 8 });
      await backTo(page, 'Groove 120').click();
      await expect(page.getByRole('link', { name: 'Tab', exact: true })).toBeVisible();

      if (link === 'New loop') {
        await page.getByRole('link', { name: 'New loop' }).click();
      } else {
        await overviewItem(page, 'on the go', 'Verse')
          .getByRole('button', { name: 'More actions for Verse' })
          .click();
        await page.getByRole('menuitem', { name: 'Edit' }).click();
      }
      await expect(loopForm(page)).toBeVisible({ timeout: 20_000 });
      await expect(viewport(page).locator('svg').first()).toBeAttached();

      const { point, tappable } = await cursorBarTappable(page);
      expect(tappable, `bar 1 at ${point.x}, ${point.y}`).toBe(true);
      // And the tap is heard: it picks the bar.
      if (touch) await page.touchscreen.tap(point.x, point.y);
      else await page.mouse.click(point.x, point.y);
      await expect(firstBarField(page)).toHaveValue('1');
    });
  }
}

// Unit 20, batch 4: the loop sheet when playback starts from outside it (13.32), where the
// reopened sheet's list is (13.28b), and bars typed into the loop form (13.27a). The focus
// hand-over after "Play loop" (13.28a) is in shortcuts.spec.ts, with the keys.

/** The player's status, the sheet and the highlighted bars, read in the page in one instant. */
const sheetAndBarsNow = (page: Page) =>
  page.evaluate(() => {
    const player = (window as unknown as RecorderWindow).__drumPalPlayer;
    if (!player) throw new Error('No player on window.__drumPalPlayer');
    const frame = document.querySelector('[data-testid="score-viewport"]')?.getBoundingClientRect();
    const first = document.querySelector('.bar-highlight > div')?.getBoundingClientRect();
    const header = document.querySelector('[data-testid="loop-panel"] > button[aria-controls]');
    const x = first ? first.x + 20 : 0;
    const y = first ? first.y + first.height / 2 : 0;
    return {
      status: player.getSnapshot().status,
      sheetExpanded: header?.getAttribute('aria-expanded') ?? null,
      /** Whether the start of the highlighted bars is in the score box; null with no highlight. */
      firstBarInBox:
        frame && first
          ? x >= frame.left && x <= frame.right && y >= frame.top && y <= frame.bottom
          : null,
    };
  });

/** How long after a count-in begins the sheet it closes may still be seen open. */
const SHEET_CLOSED_BY_MS = 250;

for (const start of ['Play in the page’s bar', 'Space'] as const) {
  // 08 QA fix round 1, N1: the sheet stays open after a loop is saved, and Play then counted in
  // with the number behind it.
  test(`${start}, with the sheet open and a count-in, closes the sheet: on every beat the number is in the clear (13.32)`, async ({
    user,
    page,
  }) => {
    test.setTimeout(60_000);
    await openFixture(page, user, 'groove-120', 'Groove 120');
    // Half speed: a beat lasts a second, so each one is on show long enough to measure.
    await setSpeed(page, 50);
    await chooseCountIn(page, 1);
    await saveNewLoop(page, { name: 'Verse', firstBar: 5, lastBar: 6 });
    await expect(loopPanelToggle(page)).toHaveAttribute('aria-expanded', 'true');
    await recordGeometry(page);

    if (start === 'Space') {
      // Focus is where the save left it, on "New loop" in the sheet: Space plays from anywhere.
      await expect(newLoopButton(page)).toBeFocused();
      await page.keyboard.press('Space');
    } else {
      await playButton(page).click();
    }
    await expect(status(page)).toContainText('Counting in');

    // The sheet's header takes focus that was in the sheet (it would fall to <body>); focus
    // on the page's own Play is left where it is.
    await expect(loopPanelToggle(page)).toHaveAttribute('aria-expanded', 'false');
    await expect(start === 'Space' ? loopPanelToggle(page) : playButton(page)).toBeFocused();
    await expect(loopPanel(page)).toContainText('Loop: Verse');

    await expect(status(page)).not.toContainText('Counting in', { timeout: 15_000 });
    await expect(playButton(page)).toHaveText('Pause');
    const counted = (await samples(page)).filter((sample) => sample.status === 'countingIn');
    const onBeats = counted.filter((sample) => sample.beat !== null);
    expect(onBeats.map((sample) => sample.beat)).toEqual(beatsOf(1));

    // The sheet closes in an effect of the render that shows the count-in, so the first
    // frames can still have it open (seen with Space under a full parallel run, never with a
    // click); from a quarter of a second in it is closed, which is before the second beat.
    const afterItClosed = counted.filter((sample) => sample.sinceCountIn >= SHEET_CLOSED_BY_MS);
    expect(afterItClosed.map((sample) => sample.beat)).toEqual(
      expect.arrayContaining(beatsOf(1).slice(1)),
    );
    for (const sample of afterItClosed) {
      const at = `count-in beat ${sample.beat ?? '(before the first)'}`;
      expect(sample.sheetExpanded, at).toBe('false');
      // Nothing of the sheet is over the number: only its header is left, under the score.
      const sheetOverNumber =
        sample.panel !== null && sample.number !== null && overlaps(sample.panel, sample.number);
      expect(sheetOverNumber, at).toBe(false);
    }
    for (const sample of onBeats) {
      const at = `count-in beat ${sample.beat}`;
      expect(sample.number, at).not.toBeNull();
      expect(overlaps(sample.scoreBox, sample.number!), at).toBe(true);
    }
    const settled = onBeats.filter((sample) => sample.sinceCountIn >= WINDOW_SETTLED_MS);
    expect(settled.length).toBeGreaterThanOrEqual(3);
    for (const sample of settled) {
      const at = `count-in beat ${sample.beat}`;
      expect(inside(sample.visible, sample.number!), at).toBe(true);
      expect(sample.numberCovered, at).toBe(false);
    }

    await playButton(page).click();
    await expect(playButton(page)).toHaveText('Play');
  });
}

// 20 batch 4 Build, Decisions: only the count-in that starts a run closes the sheet. One opened
// on purpose during a count-in, or while the loop plays (for its speed), is not closed under
// the finger at every pass.
test('with a count-in before every repeat, a sheet opened during the count-in stays open through the downbeat, and one opened mid-loop stays open over each repeat’s count-in (13.32)', async ({
  user,
  page,
}) => {
  test.setTimeout(90_000);
  await openFixture(page, user, 'groove-120', 'Groove 120');
  // Two bars at 120 BPM: four seconds of count-in to open the sheet in.
  await chooseCountIn(page, 2);
  await chooseCountInMode(page, 'every_repeat');
  await saveNewLoop(page, { name: 'Round', firstBar: 5, lastBar: 6 });
  await closeLoopPanel(page);
  await recordGeometry(page);
  await recordStatuses(page);

  await playButton(page).click();
  await expect(status(page)).toContainText('Counting in');
  await loopPanelToggle(page).click();
  // Opened while it still counted: both read in the same instant.
  expect(await sheetAndBarsNow(page)).toMatchObject({
    status: 'countingIn',
    sheetExpanded: 'true',
  });

  // Through the rest of the count-in and the downbeat.
  await expect(playButton(page)).toHaveText('Pause');
  await expect(status(page)).not.toContainText('Counting in', { timeout: 10_000 });
  expect(await sheetAndBarsNow(page)).toMatchObject({ status: 'playing', sheetExpanded: 'true' });

  // Closed and opened again while the loop plays, as for its speed.
  await loopPanelToggle(page).click();
  await loopPanelToggle(page).click();
  expect(await sheetAndBarsNow(page)).toMatchObject({ status: 'playing', sheetExpanded: 'true' });
  await expect(loopSpeed(page)).toBeVisible();

  await expect
    .poll(async () => (await recordedStatuses(page)).join(' '), { timeout: 60_000 })
    .toContain('countingIn playing countingIn playing countingIn playing');
  const all = await samples(page);
  await expect(loopPanelToggle(page)).toHaveAttribute('aria-expanded', 'true');
  await playButton(page).click();
  await expect(playButton(page)).toHaveText('Play');

  // Every frame measured in the two repeats' count-ins had the sheet open.
  for (const countInNumber of [2, 3]) {
    const ofThisOne = all.filter(
      (sample) => sample.status === 'countingIn' && sample.countInNumber === countInNumber,
    );
    expect(ofThisOne.length, `count-in ${countInNumber}`).toBeGreaterThanOrEqual(4);
    for (const sample of ofThisOne) {
      expect(sample.sheetExpanded, `count-in ${countInNumber}, beat ${sample.beat}`).toBe('true');
    }
  }
});

/** The sheet's scrolling body, under its header. */
const loopSheetBody = (page: Page) => loopPanel(page).locator(':scope > div[id]');

/**
 * Whether the playing loop's item is in the part of the sheet's list that
 * shows (the list's box, cut by the window): all of it, or, being taller than
 * the list (it holds the speed control and "Exit loop"), from its top down.
 */
const playingLoopOnShowInSheet = (page: Page) =>
  loopSheetBody(page).evaluate((list) => {
    const item = list.querySelector('[data-testid="active-loop"]')?.getBoundingClientRect();
    if (!item || item.height === 0) return 'no playing loop drawn';
    const box = list.getBoundingClientRect();
    const top = Math.max(box.top, 0);
    const bottom = Math.min(box.bottom, window.innerHeight);
    const startsInside = item.top >= top - 2 && item.top < bottom;
    const allInside = startsInside && item.bottom <= bottom + 2;
    // LIST_SCROLL_GAP_PX in LoopPanel.tsx is 8: the item's top just under the sheet's header.
    const fromItsTop = startsInside && item.top <= top + 16;
    return allInside || fromItsTop ? 'on show' : 'out of sight';
  });

/** Where the window and the score box are: neither may move when the sheet opens. */
const pagePlace = async (page: Page) => ({
  scrollY: await page.evaluate(() => window.scrollY),
  scoreBox: await scoreBox(page),
});

const TWELVE_LOOPS = Array.from({ length: 12 }, (_, index) => ({
  name: `Loop ${String(index + 1).padStart(2, '0')}`,
  firstBar: index + 1,
  lastBar: index + 1,
}));

// 08 QA fix round 1, N4.
test('reopened, a long list of loops is scrolled to the playing loop, and neither the window nor the score moves (13.28b)', async ({
  user,
  page,
}) => {
  test.setTimeout(60_000);
  await signIn(page, user, '/');
  await uploadFixture(page, 'groove-120', 'Groove 120');
  await addLoops(user, TWELVE_LOOPS);
  await openSongPlayer(page, 'Groove 120');
  await expect(playButton(page)).toBeEnabled({ timeout: 20_000 });
  await scoreSettled(page);

  await openLoopPanel(page);
  await expect(loopPanel(page).getByRole('listitem')).toHaveCount(12);
  // Enough loops to scroll: the list is more than twice as tall as the sheet shows.
  const list = await loopSheetBody(page).evaluate((body) => ({
    all: body.scrollHeight,
    shown: body.clientHeight,
  }));
  expect(list.all).toBeGreaterThan(list.shown * 2);

  // The last loop, at the end of the list. The press closes the sheet.
  await playLoopButton(page, 'Loop 12').click();
  await expect(playButton(page)).toHaveText('Pause');
  await expect(loopPanelToggle(page)).toHaveAttribute('aria-expanded', 'false');
  await windowScrollSettled(page);
  const closedPlace = await pagePlace(page);

  await openLoopPanel(page);
  await expectLooping(page, 'Loop 12');
  expect(await playingLoopOnShowInSheet(page)).toBe('on show');
  // What the sheet is opened for while a loop plays: its speed, all of it in reach.
  await expect(loopSpeed(page)).toBeInViewport({ ratio: 1 });
  expect(await pagePlace(page)).toEqual(closedPlace);

  // The list is the user's to scroll while it is open: to the top, the playing loop far below.
  await loopSheetBody(page).evaluate((body) => body.scrollTo({ top: 0, behavior: 'instant' }));
  expect(await playingLoopOnShowInSheet(page)).toBe('out of sight');
  await page.waitForTimeout(300);
  expect(await playingLoopOnShowInSheet(page)).toBe('out of sight');

  // Closed and opened again, it is back on the playing loop.
  await closeLoopPanel(page);
  await openLoopPanel(page);
  expect(await playingLoopOnShowInSheet(page)).toBe('on show');
  // Long enough for a scroll of the window or the score to have started and ended.
  await page.waitForTimeout(300);
  expect(await pagePlace(page)).toEqual(closedPlace);
  // It was playing all the while.
  await expect(playButton(page)).toHaveText('Pause');

  await playButton(page).click();
  await expect(playButton(page)).toHaveText('Play');
});

/** A laptop window short enough that the score box shows two of this song's four lines. */
const SHORT_LAPTOP = { width: 1440, height: 480 };

/**
 * Opens the 16-bar song with its last bars out of the score box at every size.
 * At 1440 x 900 all of it is on show and nothing can scroll (why the specs
 * above skip the desktop), so the desktop project gets a short window.
 */
async function openWithBarsOutOfSight(
  page: Page,
  user: E2eUser,
  projectName: string,
): Promise<void> {
  if (projectName === 'desktop') await page.setViewportSize(SHORT_LAPTOP);
  await openFixture(page, user, 'groove-120', 'Groove 120');
  await scrollScoreToStart(page);
}

// 08 QA issue 2, what was left: bars typed into the form were highlighted where nobody was looking.
test('bars typed into the loop form bring their first bar on screen, as soon as they make a range (13.27a)', async ({
  user,
  page,
}, testInfo) => {
  await openWithBarsOutOfSight(page, user, testInfo.project.name);
  await openLoopPanel(page);
  await newLoopButton(page).click();
  await expect(loopForm(page)).toBeVisible();
  // Opening the form brings the score on screen above the sheet; typing must not move the window.
  const windowBefore = await windowScrollSettled(page);
  const atStart = await scoreScroll(page);

  // One field is no range yet: nothing is highlighted, nothing moves.
  await firstBarField(page).fill('13');
  await page.waitForTimeout(300);
  expect(await highlightBoxes(page)).toEqual([]);
  expect(await scoreScroll(page)).toEqual(atStart);

  await lastBarField(page).fill('14');
  await expect.poll(async () => (await sheetAndBarsNow(page)).firstBarInBox).toBe(true);
  const onBar13 = await scoreScroll(page);
  expect(onBar13).not.toEqual(atStart);
  // It is a scroll of the score box and nothing else: no seek, no playback, the window still.
  await expect(status(page)).toHaveText('Bar 1 of 16');
  await expect(playButton(page)).toHaveText('Play');
  expect(await page.evaluate(() => window.scrollY)).toBe(windowBefore);
  // Focus stays in the field being typed in.
  await expect(lastBarField(page)).toBeFocused();

  // Typed back to the top of the song: the score follows.
  await firstBarField(page).fill('1');
  await expect.poll(() => scoreScroll(page)).not.toEqual(onBar13);
  await expect.poll(async () => (await sheetAndBarsNow(page)).firstBarInBox).toBe(true);
  expect(await page.evaluate(() => window.scrollY)).toBe(windowBefore);
});

test('a bar tapped on the score with the loop form open is picked where it is: the score does not move under the finger (13.27a)', async ({
  user,
  page,
}, testInfo) => {
  const touch = testInfo.project.use.hasTouch === true;
  await openWithBarsOutOfSight(page, user, testInfo.project.name);
  const sideways = expectedLayout(page) === 'horizontal';
  await openLoopPanel(page);
  await newLoopButton(page).click();
  await expect(loopForm(page)).toBeVisible();
  await windowScrollSettled(page);

  // Where bar 2 is: the cursor shows it. Then back to bar 1, with the score where it was.
  const bar1 = await barCursorBox(page);
  await seekWithoutTapping(page, 2);
  await expect
    .poll(async () => {
      const cursor = await barCursorBox(page);
      return cursor.x !== bar1.x || cursor.y !== bar1.y;
    })
    .toBe(true);
  const bar2 = await barCursorBox(page);
  await seekWithoutTapping(page, 1);
  await expect.poll(async () => (await barCursorBox(page)).x).toBe(bar1.x);

  // Half of bar 2 cut off: by the right edge in the phone's one line, by the top edge in the
  // page layout. A typed bar 2 would be scrolled to from here.
  const frame = await scoreBox(page);
  const before = await scoreScroll(page);
  await viewport(page).evaluate(
    (box, by) => box.scrollBy({ ...by, behavior: 'instant' }),
    sideways
      ? { left: bar2.x + bar2.width / 2 - (frame.x + frame.width), top: 0 }
      : { left: 0, top: bar2.y + bar2.height / 2 - frame.y },
  );
  const scrolled = await scoreScroll(page);
  const shownBar2: Box = {
    ...bar2,
    x: bar2.x - (scrolled.left - before.left),
    y: bar2.y - (scrolled.top - before.top),
  };
  expect(inside(frame, shownBar2)).toBe(false);
  const visiblePart: Point = sideways
    ? { x: frame.x + frame.width - bar2.width / 4, y: bar2.y + bar2.height / 2 }
    : { x: shownBar2.x + bar2.width / 2, y: frame.y + bar2.height / 4 };
  expect(contains(shownBar2, visiblePart)).toBe(true);
  // Nothing (the sheet, the sticky bar) is over the point about to be tapped.
  expect(
    await page.evaluate(
      ({ x, y }) =>
        document.elementFromPoint(x, y)?.closest('[data-testid="score-viewport"]') != null,
      visiblePart,
    ),
  ).toBe(true);
  const windowBefore = await page.evaluate(() => window.scrollY);

  if (touch) await page.touchscreen.tap(visiblePart.x, visiblePart.y);
  else await page.mouse.click(visiblePart.x, visiblePart.y);

  // The tap arrived: it picked bar 2, a one-bar range, which the score highlights.
  await expect(firstBarField(page)).toHaveValue('2');
  await expect(lastBarField(page)).toHaveValue('2');
  await expect.poll(async () => (await highlightBoxes(page)).length).toBeGreaterThan(0);
  // Long enough for any scroll to have started and ended.
  await page.waitForTimeout(500);
  expect(await scoreScroll(page)).toEqual(scrolled);
  expect(await page.evaluate(() => window.scrollY)).toBe(windowBefore);

  // The same bar typed is brought on screen: the difference is the tap, not the bar.
  await lastBarField(page).fill('3');
  await expect.poll(() => scoreScroll(page)).not.toEqual(scrolled);
});

test('bars typed while the song counts in or plays leave the score where the music is; paused again, they are scrolled to (13.27a)', async ({
  user,
  page,
}, testInfo) => {
  test.setTimeout(60_000);
  await openWithBarsOutOfSight(page, user, testInfo.project.name);
  // A quarter speed with two bars of count-in: sixteen seconds to type in, then eight a bar.
  await setSpeed(page, 25);
  await chooseCountIn(page, 2);
  await openLoopPanel(page);
  await newLoopButton(page).click();
  await expect(loopForm(page)).toBeVisible();

  // With the form open a count-in leaves the sheet open (20 batch 4 QA issue 3): taps on the
  // score pick the form's bars for as long as it is open, so it is never hidden by Play.
  await playButton(page).click();
  await expect(status(page)).toHaveText('Bar 1 of 16 · Counting in…');
  await page.waitForTimeout(SHEET_CLOSED_BY_MS * 2);
  expect(await sheetAndBarsNow(page)).toMatchObject({
    status: 'countingIn',
    sheetExpanded: 'true',
  });
  await expect(loopForm(page)).toBeVisible();
  await firstBarField(page).fill('13');
  await lastBarField(page).fill('14');
  // The bars are highlighted, out of sight, and it still counts in: read in one instant.
  await expect.poll(async () => (await sheetAndBarsNow(page)).firstBarInBox).toBe(false);
  await page.waitForTimeout(300);
  expect(await sheetAndBarsNow(page)).toEqual({
    status: 'countingIn',
    sheetExpanded: 'true',
    firstBarInBox: false,
  });

  // Playing: alphaTab keeps the score on its cursor, in the song's first bars.
  await expect(status(page)).not.toContainText('Counting in', { timeout: 25_000 });
  await expect(playButton(page)).toHaveText('Pause');
  await firstBarField(page).fill('15');
  await lastBarField(page).fill('16');
  await page.waitForTimeout(300);
  expect(await sheetAndBarsNow(page)).toEqual({
    status: 'playing',
    sheetExpanded: 'true',
    firstBarInBox: false,
  });

  // Paused, the next bar typed is shown.
  await playButton(page).click();
  await expect(playButton(page)).toHaveText('Play');
  await firstBarField(page).fill('14');
  await expect.poll(async () => (await sheetAndBarsNow(page)).firstBarInBox).toBe(true);
});

// The practice screen's "Save as loop" form is the same component. There a whole range, typed
// or tapped, is also what plays (the preview), and the player's own range brings it on screen.
test('on a loop’s practice screen, bars typed into Save as loop bring their first bar on screen (13.27a)', async ({
  user,
  page,
}, testInfo) => {
  test.setTimeout(60_000);
  await openWithBarsOutOfSight(page, user, testInfo.project.name);
  await saveNewLoop(page, { name: 'Middle', firstBar: 7, lastBar: 8 });
  await backTo(page, 'Groove 120').click();
  await openPractice(page, 'Middle');
  await page.getByRole('button', { name: 'Show whole song' }).click();
  const form = page.getByTestId('save-as-loop');
  await expect(form.getByLabel('First bar')).toBeVisible();
  // The whole song is drawn, on the loop's bars.
  await expect(viewport(page).locator('.bar-highlight > div').first()).toBeAttached();
  await scoreSettled(page);
  const onTheLoop = await scoreScroll(page);
  const windowBefore = await windowScrollSettled(page);

  // The top of the song: out of the box at every size while it is on the loop's bars 7 and 8.
  await form.getByLabel('First bar').fill('1');
  await form.getByLabel('Last bar').fill('2');

  await expect.poll(() => scoreScroll(page)).not.toEqual(onTheLoop);
  await expect.poll(async () => (await sheetAndBarsNow(page)).firstBarInBox).toBe(true);
  await expect(playButton(page)).toHaveText('Play');
  expect(await page.evaluate(() => window.scrollY)).toBe(windowBefore);
});

// 20 batch 4 Build, Known gaps: closing the sheet takes away the room it adds at the page's
// end, in the moment the controls fold for playback. "Play loop" has always done that; Play
// in the bar with the sheet open does it too (batch 4). Batch 4 measured how far the score
// moved (docs/units/20-loose-ends.md, Batch 4 Test, bug 1): on a phone with the page at its
// end, the score brought above the sheet by hand, 184 px down at the count-in and another
// 212 at the Pause. Batch 3 (20.4a): the window stays where it is, in room held at the
// page's end. So the only move left is Play's own, bringing a score that isn't all on show
// into the window, and no Pause moves it at all.
test('the score when playback closes the open sheet: it moves only as far as Play brings it on screen, the same for Play in the bar and Play loop, and Pause moves nothing (20.4a)', async ({
  user,
  page,
}, testInfo) => {
  test.setTimeout(90_000);
  await openFixture(page, user, 'groove-120', 'Groove 120');
  await setSpeed(page, 50);
  await chooseCountIn(page, 2);
  await saveNewLoop(page, { name: 'Verse', firstBar: 1, lastBar: 2 });
  // Once through first, so every measurement starts from the same page: a loop played and paused.
  await playLoopButton(page, 'Verse').click();
  await expect(status(page)).toContainText('Counting in');
  await playButton(page).click();
  await expect(playButton(page)).toHaveText('Play');

  /** With the sheet open and the page at `where`, how far `press` moves the score box. */
  async function scoreMove(where: 'top' | 'end', press: () => Promise<void>) {
    await openLoopPanel(page);
    // Anything still scrolling the window (the last Pause's unfold) ends before it is placed.
    await windowScrollSettled(page);
    await page.evaluate(
      (to) =>
        window.scrollTo({
          top: to === 'top' ? 0 : document.documentElement.scrollHeight,
          behavior: 'instant',
        }),
      where,
    );
    const before = await settledScoreTop(page);
    await press();
    await expect(status(page)).toContainText('Counting in');
    await expect(loopPanelToggle(page)).toHaveAttribute('aria-expanded', 'false');
    const counting = await settledScoreTop(page);
    // Still counting in when it was measured.
    expect((await sheetAndBarsNow(page)).status).toBe('countingIn');
    await playButton(page).click();
    await expect(playButton(page)).toHaveText('Play');
    const paused = await settledScoreTop(page);
    return { before, atCountIn: counting - before, afterPause: paused - before };
  }

  /** Where the score box's top is when it has been brought just clear of the bars that stick. */
  const clearOfStickyBars = () =>
    viewport(page).evaluate((box) => Number.parseFloat(getComputedStyle(box).scrollMarginTop));

  for (const where of ['top', 'end'] as const) {
    const byPlayLoop = await scoreMove(where, () => playLoopButton(page, 'Verse').click());
    const byPlay = await scoreMove(where, () => playButton(page).click());
    testInfo.annotations.push({
      type: `score move, page at its ${where}`,
      description: `Play loop ${JSON.stringify(byPlayLoop)}; Play in the bar ${JSON.stringify(byPlay)}`,
    });
    console.log(
      `[${testInfo.project.name}] sheet open, page at its ${where}: Play loop ${JSON.stringify(byPlayLoop)}, Play in the bar ${JSON.stringify(byPlay)}`,
    );
    expect(byPlay.before, `page at its ${where}: both start from the same place`).toBe(
      byPlayLoop.before,
    );
    const clear = await clearOfStickyBars();
    for (const [press, moved] of [
      ['Play loop', byPlayLoop],
      ['Play in the bar', byPlay],
    ] as const) {
      const at = `[${testInfo.project.name}] page at its ${where}, ${press}`;
      // Pause, and the controls coming back above the score, move nothing.
      expect(Math.abs(moved.afterPause - moved.atCountIn), `${at}: at Pause`).toBeLessThanOrEqual(
        2,
      );
      if (moved.before >= clear - 1 && where === 'end') {
        // All on show above the sheet already (a phone, the score scrolled up to it by hand):
        // it stays there, give or take the few pixels to its place under the bars.
        expect(Math.abs(moved.atCountIn), `${at}: at the count-in`).toBeLessThanOrEqual(6);
      } else {
        // Not all on show (under the sheet, or its top under the bars): Play brings it on,
        // to just under the bars or up from below, and no further than on screen.
        const top = moved.before + moved.atCountIn;
        expect(top, `${at}: the score's top once playing`).toBeGreaterThanOrEqual(clear - 2);
        expect(moved.atCountIn, `${at}: Play moved it`).not.toBe(0);
      }
    }
    expect(Math.abs(byPlay.atCountIn - byPlayLoop.atCountIn)).toBeLessThanOrEqual(2);
    expect(Math.abs(byPlay.afterPause - byPlayLoop.afterPause)).toBeLessThanOrEqual(2);
  }
});

// Unit 20 batch 3, Test: 13.31b, measured. 12 QA after fix round 3, issue 1: with the sheet
// open and the page at its top, Play folds the controls and the window can't make up for it,
// so room is held above the score; the sheet closed while it plays takes the room it added at
// the page's end, and the Pause then had no page left to scroll back into, so the score moved
// down by up to 32 px (25 on a phone). Room is now held at the page's end for it (20.4a). The
// two paths QA gave: the sheet closed once, and closed, opened and closed again.
test('the sheet closed while the song plays, then Pause: the score stays where it is, from the page’s top, a little down it and its end (13.31b)', async ({
  user,
  page,
}, testInfo) => {
  test.setTimeout(90_000);
  await openFixture(page, user, 'groove-120', 'Groove 120');
  // No count-in: Play in the bar leaves the open sheet open (13.32 closes it for a count-in).
  await chooseCountIn(page, 0);
  await saveNewLoop(page, { name: 'Verse', firstBar: 1, lastBar: 2 });
  await saveNewLoop(page, { name: 'Chorus', firstBar: 5, lastBar: 6 });

  // "a little down" is QA's phone path: the window part of the way into what the fold takes
  // away, so Play scrolls it to the top and holds the rest as room, and the Pause has to
  // scroll it back down a page the closed sheet has made too short.
  const paths = [
    { where: 'top', toggles: 1 },
    { where: 'a little down', toggles: 1 },
    { where: 'a little down', toggles: 3 },
    { where: 'end', toggles: 1 },
    { where: 'end', toggles: 3 },
  ] as const;
  for (const { where, toggles } of paths) {
    const at = `[${testInfo.project.name}] page at its ${where}, the sheet toggled ${toggles} time(s)`;
    await openLoopPanel(page);
    await windowScrollSettled(page);
    await page.evaluate(
      (to) =>
        window.scrollTo({
          top: to === 'top' ? 0 : to === 'end' ? document.documentElement.scrollHeight : 100,
          behavior: 'instant',
        }),
      where,
    );
    await windowScrollSettled(page);
    await playButton(page).click();
    await expect(playButton(page)).toHaveText('Pause');
    await expect(loopPanelToggle(page), `${at}: the sheet is still open`).toHaveAttribute(
      'aria-expanded',
      'true',
    );
    const playing = await settledScoreTop(page);

    for (let toggle = 0; toggle < toggles; toggle += 1) {
      await loopPanelToggle(page).click();
    }
    await expect(loopPanelToggle(page)).toHaveAttribute('aria-expanded', 'false');
    const closed = await settledScoreTop(page);
    // Still playing when it was measured, and the controls still folded.
    await expect(playButton(page)).toHaveText('Pause');

    await playButton(page).click();
    await expect(playButton(page)).toHaveText('Play');
    const paused = await settledScoreTop(page);
    const pageNow = await page.evaluate(() => ({
      scrollY: Math.round(window.scrollY),
      canScroll: document.documentElement.scrollHeight - window.innerHeight,
    }));
    console.log(`${at}: ${JSON.stringify({ playing, closed, paused, ...pageNow })}`);
    // The item itself: the Pause after the sheet was closed.
    expect(Math.abs(paused - closed), `${at}: at Pause`).toBeLessThanOrEqual(1);
    // And the close before it, which takes the sheet's room from under the window (20.4a,
    // by hand this time): Play had the score all on show, so nothing is left to bring on.
    expect(Math.abs(closed - playing), `${at}: at the close`).toBeLessThanOrEqual(1);
  }
});
