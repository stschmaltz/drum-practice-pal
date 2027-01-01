/// <reference lib="dom" />
// Unit 23, Test round 2: the layout round of 23 QA fix round 1, from the other side.
// design.spec.ts says each line arrives without moving anything, at the project's own
// window and at 390 x 664. These take the page through every window a phone gives it
// (390 x 844, 390 x 664, 360 x 640 and 844 x 390), with the longest words each row can
// hold, with every row full at once, with text at 125%, and in the states the layout
// pass said it does not hold, each pinned as it is today.
import type { Page } from '@playwright/test';
import { expect, signIn, test, type E2eUser } from './auth';
import {
  boxesOverlap,
  drawnLines,
  FREE_CONTROLS,
  FREE_PRACTICE_PATH,
  FREE_ROWS,
  beatOneSelect,
  idlePausedLine,
  metronome,
  meterSegments,
  ONE_WINDOW_SIZES,
  only,
  openFreePractice,
  pageOverflow,
  placedParts,
  refuseSessions,
  shortIdleStop,
  SMALL_WINDOW_SIZES,
  soundSelect,
  soundsFields,
  soundsToggle,
  startClick,
  stopClick,
  textSize,
  todayLine,
  uncountedLine,
  volumeSlider,
  type DrawnLines,
  type FreeLine,
  type FreePart,
  type PlacedBox,
} from './freePracticePage';
import { offlineBanner, playButton, visibleBottom } from './playerPage';
import { addFreeSession, shortSessions } from './practicePage';

test.skip(
  ({ viewport }) => viewport?.width !== 390,
  'The phone project: these specs set a phone’s windows themselves.',
);

type Window = readonly [width: number, height: number];
const INSTALLED: Window = [390, 844];
/** Every window the page must be one screen in: an installed app's, a browser's two, and a phone on its side. */
const WINDOWS: readonly Window[] = [INSTALLED, ...ONE_WINDOW_SIZES];
const isUpright = ([width, height]: Window) => height > width;
const named = ([width, height]: Window, percent = 100) =>
  `at ${width} x ${height}${percent === 100 ? '' : `, text at ${percent}%`}`;

interface Reading {
  placed: Record<FreePart, PlacedBox>;
  drawn: DrawnLines;
  overflow: { down: number; across: number };
  /** The top of the tab bar, or the window's foot. */
  foot: number;
}

/** The page in a window and at a text size, read in one go; the text size is put back by `textSize(page, 100)`. */
async function readAt(page: Page, [width, height]: Window, percent = 100): Promise<Reading> {
  await page.setViewportSize({ width, height });
  await textSize(page, percent);
  return {
    placed: await placedParts(page),
    drawn: await drawnLines(page),
    overflow: await pageOverflow(page),
    foot: await visibleBottom(page),
  };
}

/** Each row's top and bottom: what a line arriving must not change. (In a phone on its side a row is as wide as its words.) */
const rowSpans = ({ placed }: Reading) =>
  FREE_ROWS.map((row) => [placed[row].top, placed[row].bottom]);

const LINES: readonly FreeLine[] = ['uncounted', 'today', 'idle', 'notice'];

/** Every pair of lines on show that share a pixel, and every line that lies over a control or the beat's marks. */
function collisions({ placed, drawn }: Reading): string[] {
  const shown = LINES.flatMap((line) => {
    const box = drawn.lines[line];
    return box ? [{ line, box }] : [];
  });
  const found: string[] = [];
  for (const [index, a] of shown.entries()) {
    for (const b of shown.slice(index + 1)) {
      if (boxesOverlap(a.box, b.box)) found.push(`${a.line} over ${b.line}`);
    }
    for (const control of FREE_CONTROLS) {
      // The beat display's own box is the spare room above the number: its marks are what count.
      if (control === 'beat') continue;
      if (boxesOverlap(a.box, placed[control])) found.push(`${a.line} over the ${control}`);
    }
    if (boxesOverlap(a.box, drawn.marks)) found.push(`${a.line} over the beat's marks`);
  }
  return found;
}

/** Left running until it pauses itself, with its session refused: the pause's line and the session's card at once. */
async function leftRunningAndRefused(page: Page): Promise<void> {
  await refuseSessions(page);
  await playButton(page).click();
  await expect(idlePausedLine(page)).toHaveText(/^Paused after an hour/, { timeout: 30_000 });
  await expect(metronome(page).getByRole('alert')).toContainText("Couldn't save");
}

test('in every window a phone gives it, the longest today’s line, silent time, and then the pause nobody pressed beside a session it couldn’t save move nothing and lie over nothing', async ({
  page,
  user,
}) => {
  test.setTimeout(180_000);
  await shortSessions(page, 2);
  await shortIdleStop(page, 12_000);
  await openFreePractice(page, user);

  // The page with nothing said, in every window and at both text sizes: what each line is held to.
  const layouts = [
    ...WINDOWS.map((window) => ({ window, percent: 100, oneWindow: true })),
    ...SMALL_WINDOW_SIZES.map((window) => ({ window, percent: 100, oneWindow: false })),
    ...WINDOWS.map((window) => ({ window, percent: 125, oneWindow: false })),
  ];
  const empty = new Map<string, Reading>();
  for (const { window, percent, oneWindow } of layouts) {
    const at = named(window, percent);
    const reading = await readAt(page, window, percent);
    empty.set(at, reading);
    expect(reading.drawn.lines, `nothing is said yet ${at}`).toEqual({
      uncounted: null,
      today: null,
      idle: null,
      notice: null,
    });
    if (oneWindow) expect(reading.overflow, `one window ${at}`).toEqual({ down: 0, across: 0 });

    // Tap is hit in time with a stick hand: 56 px tall at least, a miss's width from Play.
    const { tap, play } = reading.placed;
    expect(tap.bottom - tap.top, `Tap's height ${at}`).toBeGreaterThanOrEqual(56);
    expect(tap.right - tap.left, `Tap's width ${at}`).toBeGreaterThanOrEqual(56);
    expect(play.left - tap.right, `from Tap to Play ${at}`).toBeGreaterThanOrEqual(24);

    // The meter's six choices lie inside their track and inside the window, at both text
    // sizes and down to 320 px (23 QA round 2, issue 3: the last one or two were drawn past
    // the track's edge, and with larger text past the phone's); a thumb's width at the usual size.
    const segments = await meterSegments(page);
    expect(
      segments.map(({ name }) => name),
      `the meters ${at}`,
    ).toEqual(['2/4', '3/4', '4/4', '5/4', '6/8', '7/8']);
    expect(
      segments.filter(({ outside }) => outside > 0),
      `no meter is drawn outside the track ${at}`,
    ).toEqual([]);
    expect(reading.overflow.across, `no sideways scroll ${at}`).toBe(0);
    if (percent === 100) {
      expect(
        Math.min(...segments.map(({ width }) => width)),
        `each meter is a target ${at}`,
      ).toBeGreaterThanOrEqual(44);
    }

    // The heading is drawn only where the window has height for it, and is a heading everywhere.
    await expect(
      page.getByRole('heading', { level: 1, name: 'Free practice' }),
      `a screen reader's heading ${at}`,
    ).toHaveCount(1);
    const { heading } = reading.drawn;
    if (window === INSTALLED) {
      expect(heading.bottom - heading.top, `the heading is drawn ${at}`).toBeGreaterThan(20);
    } else {
      expect(heading.bottom - heading.top, `the heading is left to screen readers ${at}`).toBe(1);
    }
  }
  await textSize(page, 100);

  /** What every state is held to, in every window: no control has moved, and no row is higher or lower. */
  const held = (reading: Reading, at: string, what: string) => {
    const before = empty.get(at)!;
    expect(only(reading.placed, FREE_CONTROLS), `${what} ${at}: no control moved`).toEqual(
      only(before.placed, FREE_CONTROLS),
    );
    expect(rowSpans(reading), `${what} ${at}: no row moved up or down`).toEqual(rowSpans(before));
  };
  /** And in the windows that are one screen at the usual text size: nothing to scroll, and every line readable where it is. */
  const readable = (reading: Reading, at: string, what: string) => {
    expect(reading.overflow, `${what} ${at}: nothing to scroll`).toEqual({ down: 0, across: 0 });
    expect(collisions(reading), `${what} ${at}: no line lies over anything`).toEqual([]);
    for (const line of LINES) {
      const box = reading.drawn.lines[line];
      if (!box) continue;
      expect(box.top, `${what} ${at}: the ${line} line is in the window`).toBeGreaterThanOrEqual(0);
      expect(
        box.bottom,
        `${what} ${at}: the ${line} line is above the tab bar`,
      ).toBeLessThanOrEqual(reading.foot);
    }
  };

  // The longest today's line there can be: a day's cap of practice, a minute short.
  const midnight = new Date();
  midnight.setHours(0, 0, 1, 0);
  await addFreeSession(user, { startedAt: midnight, seconds: 23 * 3600 + 59 * 60 });
  await page.reload();
  await expect(playButton(page)).toBeEnabled({ timeout: 30_000 });
  await expect(todayLine(page)).toHaveText('Today: 23 h 59 min of free practice');
  for (const { window, percent, oneWindow } of layouts) {
    const at = named(window, percent);
    const reading = await readAt(page, window, percent);
    held(reading, at, 'the longest today’s line');
    if (!oneWindow) continue;
    readable(reading, at, 'the longest today’s line');
    const { today } = reading.drawn.lines;
    expect(today?.textLines, `it is one line ${at}`).toBe(1);
    expect(today!.bottom, `it is in today’s row ${at}`).toBeLessThanOrEqual(
      reading.placed.todayRow.bottom,
    );
  }
  await textSize(page, 100);
  await page.setViewportSize({ width: INSTALLED[0], height: INSTALLED[1] });

  // Silent time, said in today's row while the click runs: today's line gives way to it.
  await volumeSlider(page).fill('0');
  await playButton(page).click();
  await expect(uncountedLine(page)).toHaveText("Volume is at 0, so this time isn't counted.");
  for (const { window, percent, oneWindow } of layouts) {
    const at = named(window, percent);
    const reading = await readAt(page, window, percent);
    held(reading, at, 'silent time said');
    expect(reading.drawn.lines.today, `today’s line gives way ${at}`).toBeNull();
    if (!oneWindow) continue;
    readable(reading, at, 'silent time said');
    const { uncounted } = reading.drawn.lines;
    expect(uncounted?.textLines, `it is one line ${at}`).toBe(1);
    expect(uncounted!.top, `it is in today’s row ${at}`).toBeGreaterThanOrEqual(
      reading.placed.todayRow.top,
    );
    expect(uncounted!.bottom, `it is in today’s row ${at}`).toBeLessThanOrEqual(
      reading.placed.todayRow.bottom,
    );
  }
  await textSize(page, 100);
  await page.setViewportSize({ width: INSTALLED[0], height: INSTALLED[1] });
  await stopClick(page);
  await volumeSlider(page).fill('60');

  // Every row full at once: today's line, the pause nobody pressed, and the session it
  // ended refused, which is the tallest thing the last row can hold.
  await leftRunningAndRefused(page);
  for (const { window, percent, oneWindow } of layouts) {
    const at = named(window, percent);
    const reading = await readAt(page, window, percent);
    held(reading, at, 'every row full');
    expect(
      LINES.filter((line) => reading.drawn.lines[line] !== null),
      `three lines are on show ${at}`,
    ).toEqual(['today', 'idle', 'notice']);
    if (oneWindow) {
      readable(reading, at, 'every row full');
      const retry = (await metronome(page)
        .getByRole('button', { name: 'Try again' })
        .boundingBox())!;
      expect(Math.round(retry.height), `Try again is a target ${at}`).toBeGreaterThanOrEqual(44);
      expect(retry.y + retry.height, `Try again is above the tab bar ${at}`).toBeLessThanOrEqual(
        reading.foot,
      );
      continue;
    }
    // Not one window (smaller than the unit names, or text at 125%): pinned as it is today.
    const { idle, notice } = reading.drawn.lines;
    const { marks } = reading.drawn;
    // The card is taller than its row; it never reaches the beat's marks or anything pressed.
    expect(boxesOverlap(notice!, marks), `the card is clear of the beat’s marks ${at}`).toBe(false);
    expect(
      collisions(reading).filter((collision) => !collision.endsWith('over notice')),
      `no line lies over a control ${at}`,
    ).toEqual([]);
    // Bug 3 of Test round 2: with text at 125% the pause's line wrapped in a 360 px window
    // and in a phone on its side, and its second line lay over the session's. Review
    // shortened its words: it is one line in its row, clear of the card, in every upright
    // window at both text sizes.
    // What is left, pinned: a phone on its side with text at 125% and the longest today's
    // line beside it (an hour or more of free practice today). The two share a row there,
    // 514 px for 544 px of words, so the pause's still wraps onto the card under it.
    const cramped = percent === 125 && !isUpright(window);
    expect(idle!.textLines, `the pause’s line is ${cramped ? 'two lines' : 'one line'} ${at}`).toBe(
      cramped ? 2 : 1,
    );
    expect(
      boxesOverlap(idle!, notice!) ? 'lies over' : 'is clear of',
      `the pause’s line and the session’s ${at}`,
    ).toBe(cramped ? 'lies over' : 'is clear of');
  }
  await textSize(page, 100);
  await page.unrouteAll({ behavior: 'ignoreErrors' });
});

// Bug 3 of Test round 2 (checklist 6, "Words in a box that can't grow"), a `test.fixme`
// until Review shortened the pause's words to fit their row at this size.
test('with text at 125% the pause nobody pressed and the session’s line are both readable: neither lies over the other, in a 360 px window or in a phone on its side', async ({
  page,
  user,
}) => {
  await shortSessions(page, 2);
  await shortIdleStop(page, 4_000);
  await openFreePractice(page, user);
  await leftRunningAndRefused(page);

  for (const window of [
    [360, 640],
    [844, 390],
  ] as const) {
    const reading = await readAt(page, window, 125);
    const { idle, notice } = reading.drawn.lines;
    expect(idle!.textLines, `one line ${named(window, 125)}`).toBe(1);
    expect(boxesOverlap(idle!, notice!), named(window, 125)).toBe(false);
  }
  await textSize(page, 100);
  await page.unrouteAll({ behavior: 'ignoreErrors' });
});

test('“Metronome sounds” opened and closed in each window: nothing above it moves, and closed again the page is as it was', async ({
  page,
  user,
}) => {
  await openFreePractice(page, user);
  const above = FREE_CONTROLS.filter((part) => part !== 'sounds');
  const fields = soundsFields(page);

  for (const window of WINDOWS) {
    const at = named(window);
    const before = await readAt(page, window);
    expect(before.overflow, `one window ${at}`).toEqual({ down: 0, across: 0 });

    await soundsToggle(page).click();
    await expect(fields).toBeVisible();
    const open = await readAt(page, window);
    if (isUpright(window)) {
      expect(only(open.placed, above), `opened ${at}: nothing above it moved`).toEqual(
        only(before.placed, above),
      );
    } else {
      // A phone on its side: the sounds open beside the volume, in its row, and take their
      // width from the slider (23 QA issue 11, left as it is). Everything else stays put, and
      // the slider keeps its place and a thumb's width. Pinned.
      const others = above.filter((part) => part !== 'volume');
      expect(only(open.placed, others), `opened ${at}: nothing else above it moved`).toEqual(
        only(before.placed, others),
      );
      const { volume } = open.placed;
      expect([volume.top, volume.bottom, volume.left], `opened ${at}: the slider’s place`).toEqual([
        before.placed.volume.top,
        before.placed.volume.bottom,
        before.placed.volume.left,
      ]);
      expect(volume.right, `opened ${at}: the slider gives up width`).toBeLessThan(
        before.placed.volume.right,
      );
      expect(
        volume.right - volume.left,
        `opened ${at}: and is still 44 px wide`,
      ).toBeGreaterThanOrEqual(44);
    }
    expect(open.placed.sounds.top, `opened ${at}: its own row stayed put`).toBe(
      before.placed.sounds.top,
    );
    if (isUpright(window)) {
      // The rows are above the controls: opening what is last in the page leaves them alone.
      expect(rowSpans(open), `opened ${at}: no row moved`).toEqual(rowSpans(before));
    } else {
      // A phone on its side is laid out from the top, the rows under the sounds: they go
      // down by what opened (a stated limit of the layout pass, pinned).
      expect(
        open.placed.todayRow.top,
        `opened ${at}: the rows are under the sounds`,
      ).toBeGreaterThan(before.placed.todayRow.top);
    }
    expect(open.overflow.down, `opened ${at}: the page grew downward`).toBeGreaterThan(0);
    expect(open.overflow.across, `opened ${at}: no sideways scroll`).toBe(0);

    await soundsToggle(page).click();
    await expect(fields).toBeHidden();
    const closed = await readAt(page, window);
    expect(closed.placed, `closed again ${at}`).toEqual(before.placed);
    expect(closed.overflow, `closed again ${at}`).toEqual({ down: 0, across: 0 });
  }
});

// 23 QA round 2, issue 1. In a phone on its side the volume and "Metronome sounds" share a
// row. The volume's box could shrink under its own slider and words (`min-w-0`), which
// don't shrink, so they were drawn under the sounds' summary whenever that was long (a long
// sound name, or the sounds open), and a tap on the slider's middle opened or closed the
// sounds. The spec above measures that row with the default sound and by the slider's box
// alone, which can't see it: this asks what is at the slider's middle, with the longest
// name the sounds can have.
test('in a phone on its side the volume is never under “Metronome sounds”: with the longest sound name, closed and open, a tap on the slider’s middle lands on the slider', async ({
  page,
  user,
}) => {
  await openFreePractice(page, user);
  // The longest summary there is, chosen on the page itself: the player's voice, not a setting.
  await soundsToggle(page).click();
  await soundSelect(page).selectOption({ label: 'Woodblock (high)' });
  await beatOneSelect(page).selectOption({ label: 'Woodblock (low), louder' });
  await metronome(page).getByRole('radio', { name: '4 per beat' }).dispatchEvent('click');
  await expect(soundsToggle(page)).toContainText(
    'Woodblock (high), beat one Woodblock (low), 4 per beat',
  );
  await soundsToggle(page).click();
  await expect(soundsFields(page)).toBeHidden();

  for (const window of [
    [667, 375],
    [740, 360],
    [844, 390],
    [915, 412],
  ] as const) {
    for (const open of [false, true]) {
      await page.setViewportSize({ width: window[0], height: window[1] });
      if (open) {
        await soundsToggle(page).click();
        await expect(soundsFields(page)).toBeVisible();
      }
      const at = `${named(window)}, the sounds ${open ? 'open' : 'closed'}`;
      const row = await page.evaluate(() => {
        scrollTo(0, 0);
        const panel = document.querySelector('section[aria-label="Metronome"]')!;
        const slider = panel.querySelector<HTMLInputElement>('input[type="range"]')!;
        const sounds = panel.querySelector('details')!;
        // The volume's own box (its icon, slider and readout) inside the row's first cell.
        const volume = sounds.parentElement!.previousElementSibling!.firstElementChild!;
        const box = (element: Element) => element.getBoundingClientRect();
        const middle = box(slider);
        const hit = document.elementFromPoint(
          middle.left + middle.width / 2,
          middle.top + middle.height / 2,
        );
        return {
          hitsSlider: hit === slider,
          hit: hit ? `${hit.tagName.toLowerCase()} "${(hit.textContent ?? '').slice(0, 40)}"` : '',
          // Side by side, or one under the other: never sharing a pixel.
          apart:
            box(volume).right <= box(sounds).left + 0.5 ||
            box(volume).bottom <= box(sounds).top + 0.5,
          sliderWidth: Math.round(middle.width),
          inWindow: middle.top >= 0 && middle.bottom <= innerHeight,
        };
      });
      expect(row.inWindow, `the slider is in the window ${at}`).toBe(true);
      expect(row.hitsSlider, `what is at the slider’s middle ${at}: ${row.hit}`).toBe(true);
      expect(row.apart, `the volume and the sounds share no pixel ${at}`).toBe(true);
      expect(row.sliderWidth, `the slider is a thumb’s width ${at}`).toBeGreaterThanOrEqual(44);
      if (open) {
        await soundsToggle(page).click();
        await expect(soundsFields(page)).toBeHidden();
      }
    }
  }
});

// What the layout pass said it does not hold (docs/units/23-free-practice.md, "What the
// layout pass does not hold"), each pinned as it behaves today, so a change to any of them
// is seen. None of these is the unit's acceptance; each is said in the note as a limit.

test('offline (a stated limit): at 390 x 844 nothing moves, and in a window with no height to spare the banner pushes the page by no more than its own height, with Play still in the window', async ({
  page,
  user,
  context,
}) => {
  test.setTimeout(90_000);
  await shortSessions(page, 2);
  await openFreePractice(page, user);
  const online = new Map<string, Reading>();
  for (const window of WINDOWS) online.set(named(window), await readAt(page, window));

  await page.setViewportSize({ width: INSTALLED[0], height: INSTALLED[1] });
  await context.setOffline(true);
  await expect(offlineBanner(page)).toBeVisible();
  const banner = (await page.getByTestId('app-banner').boundingBox())!;
  for (const window of WINDOWS) {
    const at = named(window);
    const before = online.get(at)!;
    const offline = await readAt(page, window);
    const { play } = offline.placed;
    // Held everywhere: Play is in the window, above the tab bar, before any scroll.
    expect(play.top, `Play is in the window ${at}`).toBeGreaterThanOrEqual(0);
    expect(play.bottom, `Play is above the tab bar ${at}`).toBeLessThanOrEqual(offline.foot);
    if (window === INSTALLED) {
      expect(offline.overflow, `nothing to scroll ${at}`).toEqual({ down: 0, across: 0 });
      expect(only(offline.placed, FREE_CONTROLS), `no control moved ${at}`).toEqual(
        only(before.placed, FREE_CONTROLS),
      );
      continue;
    }
    // Not held: the banner takes what spare height there is, and the rest scrolls.
    expect(offline.overflow.down, `the page scrolls ${at}`).toBeGreaterThan(0);
    expect(
      offline.overflow.down,
      `by no more than the banner and its gap ${at}`,
    ).toBeLessThanOrEqual(Math.ceil(banner.height) + 16);
    expect(offline.overflow.across, `never sideways ${at}`).toBe(0);
    if (isUpright(window)) {
      // Everything a hand is on goes down together, by what the page scrolls.
      expect(play.top - before.placed.play.top, `Play moved by the scroll ${at}`).toBe(
        offline.overflow.down,
      );
      expect(offline.placed.bpm.top - before.placed.bpm.top, `and the BPM with it ${at}`).toBe(
        offline.overflow.down,
      );
    }
  }

  // A session ends offline. At 390 x 844 its line is in the window, above the tab bar; in
  // a phone on its side the row it is said in is cut by the window's foot until scrolled to.
  await page.setViewportSize({ width: INSTALLED[0], height: INSTALLED[1] });
  await startClick(page);
  await page.waitForTimeout(3_000);
  await playButton(page).click();
  await expect(page.getByTestId('session-waiting')).toContainText('saved on this device');
  const installed = await readAt(page, INSTALLED);
  expect(installed.drawn.lines.notice!.top).toBeGreaterThanOrEqual(0);
  expect(installed.drawn.lines.notice!.bottom).toBeLessThanOrEqual(installed.foot);
  expect(installed.overflow).toEqual({ down: 0, across: 0 });
  const onItsSide = await readAt(page, [844, 390]);
  const kept = onItsSide.drawn.lines.notice!;
  expect(kept.top, 'on its side the kept session’s line starts in the window').toBeLessThan(
    onItsSide.foot,
  );
  expect(kept.bottom, 'and runs under its foot (pinned: a scroll shows it)').toBeGreaterThan(
    onItsSide.foot,
  );
  expect(kept.bottom - onItsSide.foot, 'by no more than the page scrolls').toBeLessThanOrEqual(
    onItsSide.overflow.down,
  );

  // Wider system fonts can wrap the offline New button onto a second row in landscape.
  const picker = page.getByRole('group', { name: 'Working on' });
  await picker.evaluate((element) => {
    element.style.letterSpacing = '0.5px';
  });
  const buttons = picker.getByRole('button');
  const tops = await buttons.evaluateAll((items) =>
    items.map((item) => item.getBoundingClientRect().top),
  );
  expect(new Set(tops).size).toBe(1);
  const wider = await readAt(page, [844, 390]);
  expect(wider.drawn.lines.notice!.top).toBeLessThan(wider.foot);

  // Stress the starter and Offline together on Windows, where the default font is narrower.
  await picker.evaluate((element) => {
    element.style.fontFamily = 'Verdana, system-ui';
    element.style.letterSpacing = '1px';
  });
  const bounds = await buttons.evaluateAll((items) =>
    items.map((item) => ({
      top: item.getBoundingClientRect().top,
      width: item.clientWidth,
      content: item.scrollWidth,
    })),
  );
  expect(new Set(bounds.map(({ top }) => top)).size).toBe(1);
  for (const { width, content } of bounds) {
    expect(width).toBeGreaterThanOrEqual(44);
    expect(content).toBeLessThanOrEqual(width);
  }
  await context.setOffline(false);
});

/** The page in each window with a failure line on show: what holds everywhere, and what is pinned. */
async function failureLineHeld(
  page: Page,
  line: { top: () => Promise<{ y: number; height: number }>; name: string },
) {
  for (const window of WINDOWS) {
    const at = named(window);
    const reading = await readAt(page, window);
    const said = await line.top();
    const { play, beat } = reading.placed;
    // Held everywhere: the line is in the window, and Play (on or off) is above the tab bar.
    expect(said.y, `${line.name} is in the window ${at}`).toBeGreaterThanOrEqual(0);
    expect(said.y + said.height, `${line.name} is above the tab bar ${at}`).toBeLessThanOrEqual(
      reading.foot,
    );
    expect(play.bottom, `Play is above the tab bar ${at}`).toBeLessThanOrEqual(reading.foot);
    expect(reading.overflow.across, `no sideways scroll ${at}`).toBe(0);
    if (window === INSTALLED) {
      // With height to spare the line takes its room from above the beat: nothing scrolls.
      expect(reading.overflow, `nothing to scroll ${at}`).toEqual({ down: 0, across: 0 });
      expect(beat.bottom, `the beat is above the tempo ${at}`).toBeLessThanOrEqual(
        reading.placed.tempo.top,
      );
    } else {
      // Not held: without that room the page scrolls, by no more than the line and its gap.
      expect(
        reading.overflow.down,
        `the page scrolls by at most the line ${at}`,
      ).toBeLessThanOrEqual(Math.ceil(said.height) + 16);
    }
  }
}

test('the sounds refused (a stated limit): the failure is said in the window with every control off, Play above the tab bar, and the page scrolls by at most the line’s height where there is no room', async ({
  page,
  user,
}) => {
  await page.route(/\/(soundfont|drumkit)\//, (route) => route.abort('connectionfailed'));
  await signIn(page, user, FREE_PRACTICE_PATH);
  const alert = metronome(page).getByRole('alert');
  await expect(alert).toContainText("The metronome's sounds couldn't be loaded", {
    timeout: 30_000,
  });
  await expect(playButton(page)).toBeDisabled();
  await expect(volumeSlider(page)).toBeDisabled();

  await failureLineHeld(page, {
    name: 'the failure',
    top: async () => (await alert.boundingBox())!,
  });
  await page.unrouteAll({ behavior: 'ignoreErrors' });
});

test('settings that can’t be read (a stated limit): the page says it plays on the defaults, Play is on and above the tab bar, and the page scrolls by at most the line’s height where there is no room', async ({
  page,
  user,
}: {
  page: Page;
  user: E2eUser;
}) => {
  await page.route('**/rest/v1/user_settings*', (route) => route.abort('connectionfailed'));
  await signIn(page, user, FREE_PRACTICE_PATH);
  const line = page.getByText(
    "Couldn't load your settings, so the metronome is using the defaults.",
  );
  await expect(line).toBeVisible({ timeout: 30_000 });
  await expect(playButton(page)).toBeEnabled({ timeout: 30_000 });

  await failureLineHeld(page, {
    name: 'the settings line',
    top: async () => (await line.boundingBox())!,
  });
  await page.unrouteAll({ behavior: 'ignoreErrors' });
});
