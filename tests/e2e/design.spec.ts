/// <reference lib="dom" />
import type { Locator, Page } from '@playwright/test';
import { expect, signIn, test } from './auth';
import { everyKindOfEntry, EVERY_KIND_LINES, leaveInOutbox, writesNeverAnswer } from './unsentPage';
import {
  auditScreen,
  controlsWithoutFocusRing,
  faults,
  motionOf,
  NO_FAULTS,
  rowsOf,
  textSpillingOutOf,
} from './designPage';
import {
  backing,
  bandDrums,
  drillBar,
  drillReady,
  drillRows,
  DRILLS_PATH,
  groupSelect,
  lately,
  PARADIDDLE,
} from './drillsPage';
import {
  FREE_CONTROLS,
  FREE_PARTS,
  FREE_ROWS,
  idlePausedLine,
  metronome,
  ONE_WINDOW_SIZES,
  only,
  openFreePractice,
  pageOverflow,
  placedParts,
  refuseSessions,
  shortIdleStop,
  shownBeat,
  SMALL_WINDOW_SIZES,
  soundSelect,
  soundsFields,
  soundsToggle,
  todayLine,
  todayLineFor,
  uncountedLine,
  volumeSlider,
} from './freePracticePage';
import {
  closeLoopPanel,
  loopPanelToggle,
  loopItem,
  loopPanel,
  loopSheetHeader,
  openLoopPanel,
  saveNewLoop,
} from './loopsPage';
import {
  boxOf,
  controls,
  chooseCountIn,
  offlineBanner,
  openFixture,
  openSongOverview,
  playButton,
  viewport,
  visibleBottom,
} from './playerPage';
import {
  addFreeSession,
  addLoopLeftAlone,
  backTo,
  loopsOf,
  navLink,
  nudge,
  openLoopHistory,
  openPractice,
  overviewItem,
  playFor,
  practiceSpeed,
  sessionLogged,
  visitSummary,
  shortSessions,
} from './practicePage';
import {
  addRecordingButton,
  linkField,
  openNewSongOverview,
  openRecordingsForm,
  playAlong,
  recordingFrame,
  recordingLink,
  lineUp,
  lineUpButton,
  recordingsForm,
  saveRecordingsButton,
  stubServices,
  videoStub,
  WATCH_URL,
} from './recordingsPage';

// Unit 12: what the visual design promises, measured on every screen at the
// phone, tablet and desktop sizes. Behaviour is the other specs' subject; they
// passing unchanged is the "no change to behaviour" half of the acceptance.

/** Audits the screen on show and expects nothing at fault, naming what it audited. */
async function expectWellDrawn(page: Page, screen: string): Promise<void> {
  const audit = await auditScreen(page);
  expect(faults(audit), screen).toEqual(NO_FAULTS);
  // Not vacuous: the screen had controls and text to measure.
  expect(audit.counted.targets, `${screen}: controls audited`).toBeGreaterThan(0);
  expect(audit.counted.texts, `${screen}: texts audited`).toBeGreaterThan(0);
}

async function expectFocusRings(page: Page, screen: string): Promise<string[]> {
  const { reached, missing, throughLabel } = await controlsWithoutFocusRing(page);
  expect(missing, `${screen}: controls Tab reached with no visible focus ring`).toEqual([]);
  expect(reached, `${screen}: controls Tab reached`).toBeGreaterThan(1);
  return throughLabel;
}

const focusNothing = (page: Page) =>
  page.evaluate(() => {
    if (document.activeElement instanceof HTMLElement) document.activeElement.blur();
  });

const shortcutDialog = (page: Page) => page.getByRole('dialog', { name: 'Keyboard shortcuts' });

// Unit 20 batch 6: Sign out held up by a write that never answers, and its way round.
test('settings with a save that never answers: the note, "Sign out anyway" and its question', async ({
  user,
  page,
}) => {
  await signIn(page, user, '/settings');
  await page.route('**/rest/v1/user_settings*', async (route) => {
    if (route.request().method() === 'GET') await route.continue();
  });
  await page.getByRole('radio', { name: '1 bar' }).check();
  await page.getByRole('button', { name: 'Save settings' }).click();
  const account = page.getByRole('main');
  const opener = account.getByRole('button', { name: 'Sign out anyway' });
  await expect(opener).toBeVisible();
  await expectWellDrawn(page, 'settings, sign-out held up');
  await expectFocusRings(page, 'settings, sign-out held up');

  await opener.click();
  const question = page.getByRole('group', { name: 'Sign out anyway' });
  await expect(question.getByRole('listitem')).toHaveCount(1);
  await expectWellDrawn(page, 'settings, sign out anyway?');
  await expectFocusRings(page, 'settings, sign out anyway?');
  expect(await textSpillingOutOf(question), 'the question keeps its text inside').toEqual([]);
  await page.unrouteAll({ behavior: 'ignoreErrors' });
});

// 20 batch 6 Test: the question at its longest (every kind of write listed), at the
// project's size and on a 320 px phone, where its two buttons wrap.
test('"Sign out anyway" with every kind of write listed, down to 320 px', async ({
  user,
  page,
  context,
  viewport,
}) => {
  await signIn(page, user, '/settings');
  await writesNeverAnswer(context);
  await leaveInOutbox(page, everyKindOfEntry(user.id));
  await page.reload();
  const widths = (viewport?.width ?? 0) < 768 ? [viewport?.width ?? 390, 320] : [1440];
  for (const width of widths) {
    await page.setViewportSize({ width, height: viewport?.height ?? 844 });
    const opener = page.getByRole('main').getByRole('button', { name: 'Sign out anyway' });
    await expect(opener).toBeVisible();
    await expectWellDrawn(page, `settings at ${width} px, sign-out held up`);

    await opener.click();
    const question = page.getByRole('group', { name: 'Sign out anyway' });
    await expect(question.getByRole('listitem')).toHaveText(EVERY_KIND_LINES);
    await question.scrollIntoViewIfNeeded();
    await expectWellDrawn(page, `settings at ${width} px, sign out anyway?`);
    await expectFocusRings(page, `settings at ${width} px, sign out anyway?`);
    expect(
      await textSpillingOutOf(question),
      `at ${width} px the question keeps its text inside`,
    ).toEqual([]);
    // The question is inside the page's column, both buttons on show and big enough to press.
    const box = await question.boundingBox();
    expect(box?.x ?? -1).toBeGreaterThanOrEqual(0);
    expect((box?.x ?? 0) + (box?.width ?? 0)).toBeLessThanOrEqual(width);
    for (const name of ['Sign out and lose them', 'Keep waiting']) {
      const button = await question.getByRole('button', { name }).boundingBox();
      expect(button?.height ?? 0, `${name} at ${width} px`).toBeGreaterThanOrEqual(44);
      expect((button?.x ?? 0) + (button?.width ?? 0)).toBeLessThanOrEqual(width);
    }
    await question.getByRole('button', { name: 'Keep waiting' }).click();
    await expect(question).toHaveCount(0);
  }
  await context.unrouteAll({ behavior: 'ignoreErrors' });
});

test('the login page', async ({ page }) => {
  await page.goto('/login');
  await expect(page.getByRole('button', { name: 'Email me a sign-in link' })).toBeVisible();
  await expectWellDrawn(page, 'login');
  await expectFocusRings(page, 'login');
});

test('the home page, settings and a missing page, before any song', async ({ user, page }) => {
  await signIn(page, user, '/');
  await expect(page.getByText('No songs yet.', { exact: false })).toBeVisible();
  await expect(page.getByText(/Loading/)).toHaveCount(0);
  await expectWellDrawn(page, 'home, empty');
  await expectFocusRings(page, 'home, empty');

  await page.goto('/settings');
  await expect(page.getByRole('button', { name: 'Save' })).toBeVisible();
  await expectWellDrawn(page, 'settings');
  await expectFocusRings(page, 'settings');

  await page.goto('/no-such-page');
  await expect(page.getByRole('heading', { name: 'Page not found' })).toBeVisible();
  await expectWellDrawn(page, 'not found');
});

test('the library, the song page with its loops, and the home page with a loop', async ({
  user,
  page,
}) => {
  test.setTimeout(90_000);
  await shortSessions(page, 2);
  await openFixture(page, user, 'groove-120', 'Groove 120');
  await expectWellDrawn(page, 'song, jam');
  await expectFocusRings(page, 'song, jam');

  await saveNewLoop(page, { name: 'Verse', firstBar: 5, lastBar: 8 });
  await openLoopPanel(page);
  await expect(loopItem(page, 'Verse')).toBeVisible();
  await expectWellDrawn(page, 'song, loop panel');
  await expectFocusRings(page, 'song, loop panel');

  await openLoopHistory(page, 'Verse');
  await expect(loopPanel(page).getByText(/^No practice logged yet/)).toBeVisible();
  await expectWellDrawn(page, 'song, loop history');

  await focusNothing(page);
  await page.keyboard.press('?');
  await expect(shortcutDialog(page)).toBeVisible();
  await expectWellDrawn(page, 'shortcut overlay');
  await page.keyboard.press('Escape');
  await expect(shortcutDialog(page)).toHaveCount(0);

  await backTo(page, 'Groove 120').click();
  await expect(overviewItem(page, 'on the go', 'Verse')).toBeVisible();
  await expectWellDrawn(page, 'song overview');
  await expectFocusRings(page, 'song overview');

  // No practice yet: Stats is one card pointing to Songs (16 QA issue 5).
  await navLink(page, 'Stats').click();
  await expect(page.getByText(/^No practice yet/)).toBeVisible();
  await expectWellDrawn(page, 'stats, no practice');
  await expectFocusRings(page, 'stats, no practice');

  await navLink(page, 'Songs').click();
  await openSongOverview(page, 'Groove 120');
  await page.getByRole('link', { name: 'Practise Verse' }).click();
  await expect(playButton(page)).toBeEnabled({ timeout: 20_000 });
  await expectWellDrawn(page, 'practice');
  await expectFocusRings(page, 'practice');

  // A short session, summed up on the song's overview on the way out.
  await playButton(page).click();
  await playFor(page, 3_000);
  await backTo(page, 'Groove 120').click();
  await expect(visitSummary(page)).toContainText('Streak: 1 day');
  await expectWellDrawn(page, 'song overview, practice summary');
  await expectFocusRings(page, 'song overview, practice summary');

  // A second loop practised once, nine days ago: with it the page has every
  // block it can draw (17 QA fix round 1): the lines against the week before,
  // "Not practised lately" and, from a second practice day, Records.
  await addLoopLeftAlone(user, 'Fill', 9);
  await navLink(page, 'Stats').click();
  await expect(page.getByRole('heading', { name: 'Badges' })).toBeVisible();
  // The loop came from outside the page, as from another device: a reload reads it.
  await page.reload();
  await expect(
    page.getByTestId('neglected-loop').getByRole('link', { name: 'Fill' }),
  ).toBeVisible();
  await expect(page.getByRole('heading', { name: /^Records/ })).toBeVisible();
  await expect(page.getByTestId('total-time-change')).toBeVisible();
  await expectWellDrawn(page, 'stats');
  await expectFocusRings(page, 'stats');

  // Unit 17: a loop's chart open under its row, and every badge on show.
  await page.getByRole('button', { name: 'Chart of Verse' }).click();
  await expect(page.getByRole('img', { name: /^Speed of Verse/ })).toBeVisible();
  await page.getByRole('button', { name: 'Show all badges' }).click();
  await expect(page.getByRole('list', { name: 'More badges' })).toBeVisible();
  await expectWellDrawn(page, 'stats, chart and all badges');
  await expectFocusRings(page, 'stats, chart and all badges');

  // Unit 22: "Add practice" open in the page, then an entry under the totals with its
  // Delete asked about.
  await page.getByRole('button', { name: 'Add practice' }).click();
  const addForm = page.getByRole('form', { name: 'Add practice' });
  await addForm.locator('label', { hasText: 'Another day' }).click();
  await expect(addForm.getByLabel('Day', { exact: true })).toBeVisible();
  await expectWellDrawn(page, 'stats, add practice');
  // Without the date field: Tab steps through a date field's parts, which the audit takes
  // for the end of the page.
  await addForm.locator('label', { hasText: 'Today' }).click();
  await expectFocusRings(page, 'stats, add practice');
  await addForm.locator('label', { hasText: '15 min' }).click();
  await addForm.getByRole('textbox', { name: 'What (optional)' }).fill('Drumeo: paradiddles');
  await addForm.getByRole('button', { name: 'Save' }).click();
  await expect(page.getByTestId('added-entry')).toHaveCount(1);
  await page.getByRole('button', { name: /^Delete Today/ }).click();
  await expect(page.getByRole('group', { name: /^Delete Today/ })).toBeFocused();
  await expectWellDrawn(page, 'stats, added by you');
  await expectFocusRings(page, 'stats, added by you');

  await navLink(page, 'Songs').click();
  await expect(page.getByRole('main').getByRole('link', { name: 'Groove 120' })).toBeVisible();
  await expectWellDrawn(page, 'library');
  // The upload's file input is sr-only: its ring was judged on the label that shows it.
  expect(await expectFocusRings(page, 'library'), 'library: rings measured on a label').toContain(
    '<label> "Upload a Guitar Pro file"',
  );
});

// Unit 23: the Free practice page, idle and with the click running, its sounds open, and
// after it has paused itself: every target 44 px, every control named and ringed, text
// on its surface, and no sideways scroll, down to a 320 px phone and a phone on its side.
test('the free practice page: the metronome idle, playing, with its sounds open and paused by itself', async ({
  user,
  page,
}) => {
  await shortIdleStop(page, 2500);
  await openFreePractice(page, user);
  await expectWellDrawn(page, 'free practice');
  await expectFocusRings(page, 'free practice');

  await playButton(page).click();
  await expect(playButton(page)).toHaveText('Pause');
  await expect.poll(() => shownBeat(page), { timeout: 10_000 }).not.toBeNull();
  await expectWellDrawn(page, 'free practice, playing');

  await expect(idlePausedLine(page)).toHaveText(/^Paused after an hour/, { timeout: 10_000 });
  await expectWellDrawn(page, 'free practice, paused by itself');

  await soundsToggle(page).click();
  await expect(soundSelect(page)).toBeVisible();
  await expectWellDrawn(page, 'free practice, sounds open');
  await expectFocusRings(page, 'free practice, sounds open');
  await soundsToggle(page).click();

  for (const [width, height] of [...ONE_WINDOW_SIZES, ...SMALL_WINDOW_SIZES]) {
    await page.setViewportSize({ width, height });
    await expectWellDrawn(page, `free practice at ${width} x ${height}`);
    expect(
      await textSpillingOutOf(metronome(page)),
      `free practice at ${width} x ${height}: text past the panel's edges`,
    ).toEqual([]);
  }
});

/** The page's text sizes, largest first, with what is written in each: the beat's number and the BPM lead. */
const textSizes = (page: Page) =>
  page.evaluate(() => {
    const panel = document.querySelector('section[aria-label="Metronome"]')!;
    const sizes = new Map<string, number>();
    const walker = document.createTreeWalker(panel, NodeFilter.SHOW_TEXT);
    for (let node = walker.nextNode(); node; node = walker.nextNode()) {
      const text = node.textContent?.trim() ?? '';
      const parent = node.parentElement;
      if (text === '' || !parent || parent.closest('.sr-only, [hidden], [inert]')) continue;
      const tested = parent.closest('[data-testid]')?.getAttribute('data-testid') ?? text;
      const size = parseFloat(getComputedStyle(parent).fontSize);
      sizes.set(tested, Math.max(size, sizes.get(tested) ?? 0));
    }
    return Array.from(sizes, ([what, size]) => ({ what, size })).sort((a, b) => b.size - a.size);
  });

// 23 QA issues 2, 3 and 8: the windows phones really give the page, not only an installed
// app's 390 x 844. One window with nothing to scroll, the beat and the BPM the largest
// things on it, Play in the lower half, and Tap a target a stick hand can hit.
/** Unit 38: a drill with its band chosen, and the band's drums on, which is as many controls as it has. */
async function expectBandWellDrawn(page: Page) {
  await backing(page).selectOption('reggae');
  await bandDrums(page).click();
  await expectWellDrawn(page, 'a drill with a backing');
  await expectFocusRings(page, 'a drill with a backing');
}

// Unit 33: the drills. The list whole and as one group, and a drill idle, playing with
// nothing sounding, paused by itself and at the sizes a phone gives it.
test('the drills: the list and a drill’s screen', async ({ user, page }) => {
  await shortIdleStop(page, 2500);
  const ago = (days: number) => new Date(Date.now() - days * 86_400_000);
  await addFreeSession(user, { startedAt: ago(9), seconds: 600, bpm: 70, drill: PARADIDDLE.key });
  await addFreeSession(user, { startedAt: ago(3), seconds: 720, bpm: 92, drill: PARADIDDLE.key });
  await signIn(page, user, DRILLS_PATH);
  await expect(lately(page)).toBeVisible();
  await expectWellDrawn(page, 'drills');
  // One group: a ring check on every one of the drills' links would say the same a hundred times.
  await groupSelect(page).selectOption({ value: 'diddles' });
  await expectFocusRings(page, 'drills, one group');

  await drillRows(page, PARADIDDLE.name).click();
  await drillReady(page);
  await expectWellDrawn(page, 'a drill');
  await expectFocusRings(page, 'a drill');
  await page.getByRole('slider', { name: 'Metronome volume' }).fill('0');
  await playButton(page).click();
  await expect(uncountedLine(page)).toHaveText(/isn't counted/, { timeout: 10_000 });
  await expectWellDrawn(page, 'a drill, playing in silence');
  await expect(idlePausedLine(page)).toHaveText(/^Paused after an hour/, { timeout: 10_000 });
  await expectWellDrawn(page, 'a drill, paused by itself');

  // Three figures, the widest the BPM gets.
  await page.getByRole('button', { name: /^Type a tempo/ }).click();
  await page.getByRole('textbox', { name: 'BPM' }).fill('240');
  await page.keyboard.press('Enter');
  await expectBandWellDrawn(page);
  for (const [width, height] of [...ONE_WINDOW_SIZES, ...SMALL_WINDOW_SIZES]) {
    await page.setViewportSize({ width, height });
    await expectWellDrawn(page, `a drill at ${width} x ${height}`);
    expect(
      await textSpillingOutOf(page.getByTestId('drill-backing')),
      `a drill at ${width} x ${height}: text past the backing's edges`,
    ).toEqual([]);
    expect(
      await textSpillingOutOf(drillBar(page)),
      `a drill at ${width} x ${height}: text past the band's edges`,
    ).toEqual([]);
  }
});

test('free practice is one window: nothing scrolls at 390 x 664, 360 x 640 or on a phone’s side, and smaller still Play and the BPM are in the window', async ({
  user,
  page,
  viewport,
}) => {
  await openFreePractice(page, user);
  // Play runs so the beat's number is drawn: the page must fit with it, and it must lead.
  await playButton(page).click();
  await expect.poll(() => shownBeat(page), { timeout: 10_000 }).not.toBeNull();

  const own = [viewport!.width, viewport!.height] as const;
  for (const [width, height] of [own, ...ONE_WINDOW_SIZES]) {
    const at = `at ${width} x ${height}`;
    await page.setViewportSize({ width, height });
    expect(await pageOverflow(page), `nothing to scroll ${at}`).toEqual({ down: 0, across: 0 });

    const placed = await placedParts(page);
    const foot = await visibleBottom(page);
    for (const part of FREE_PARTS) {
      expect(placed[part].top, `the ${part} is in the window ${at}`).toBeGreaterThanOrEqual(0);
      expect(placed[part].bottom, `the ${part} is above the tab bar ${at}`).toBeLessThanOrEqual(
        foot,
      );
    }

    // The beat's number, then the BPM: nothing else on the page is written as large.
    const sizes = await textSizes(page);
    expect(sizes[0]?.what, `the largest text ${at}`).toBe('beat-number');
    expect(sizes[1]?.what, `the next largest ${at}`).toBe('free-bpm');
    expect(sizes[1]!.size, `the BPM is larger than everything after it ${at}`).toBeGreaterThan(
      sizes[2]!.size,
    );

    // Tap is hit in time, over and over: a tall target, a miss's width from Play.
    const tap = placed.tap;
    expect(tap.bottom - tap.top, `Tap's height ${at}`).toBeGreaterThanOrEqual(56);
    expect(tap.right - tap.left, `Tap's width ${at}`).toBeGreaterThanOrEqual(56);
    expect(placed.play.left - tap.right, `from Tap to Play ${at}`).toBeGreaterThanOrEqual(24);

    if (height > width) {
      // Upright, Play is in the lower half of the window, under the tempo, in reach of a thumb.
      const playMiddle = (placed.play.top + placed.play.bottom) / 2;
      expect(playMiddle, `Play is in the lower half ${at}`).toBeGreaterThan(height / 2);
      expect(placed.tempo.bottom, `the tempo is above Play ${at}`).toBeLessThanOrEqual(
        placed.play.top,
      );
    }
    await expectWellDrawn(page, `free practice, playing, ${at}`);
  }

  for (const [width, height] of SMALL_WINDOW_SIZES) {
    const at = `at ${width} x ${height}`;
    await page.setViewportSize({ width, height });
    await page.evaluate(() => window.scrollTo(0, 0));
    const placed = await placedParts(page);
    const foot = await visibleBottom(page);
    // It may scroll here, but not for what is pressed while playing.
    for (const part of ['tempo', 'bpm', 'tap', 'play'] as const) {
      expect(placed[part].top, `the ${part} is in the window ${at}`).toBeGreaterThanOrEqual(0);
      expect(placed[part].bottom, `the ${part} is above the tab bar ${at}`).toBeLessThanOrEqual(
        foot,
      );
    }
    expect((await pageOverflow(page)).across, `no sideways scroll ${at}`).toBe(0);
  }
});

// 23 QA issues 2, 4 and 6: every line the page says has its row from the first render.
test('nothing on the free practice page moves when a line arrives: silent time, today’s line, the pause nobody pressed, the connection going and the session kept on the device', async ({
  user,
  page,
  context,
  viewport,
}, testInfo) => {
  test.setTimeout(120_000);
  await shortSessions(page, 2);
  await shortIdleStop(page, 5000);
  await openFreePractice(page, user);
  // The project's own window, and for the phone the window its browser leaves it.
  if (testInfo.project.name === 'phone') await page.setViewportSize({ width: 390, height: 664 });
  let before = await placedParts(page);
  const unmoved = async (what: string, parts = FREE_PARTS) => {
    expect(only(await placedParts(page), parts), `${what}: nothing moved`).toEqual(
      only(before, parts),
    );
    expect(await pageOverflow(page), `${what}: nothing to scroll`).toEqual({ down: 0, across: 0 });
  };
  expect(await pageOverflow(page)).toEqual({ down: 0, across: 0 });
  await expect(todayLine(page)).toHaveText('');
  await expect(uncountedLine(page)).toHaveText('');

  // Silent time isn't counted, and the page says so where today's line is.
  await volumeSlider(page).fill('0');
  await playButton(page).click();
  await expect(playButton(page)).toHaveText('Pause');
  await expect(uncountedLine(page)).toHaveText("Volume is at 0, so this time isn't counted.");
  await expect(uncountedLine(page)).toHaveAttribute('role', 'status');
  const said = (await uncountedLine(page).boundingBox())!;
  expect(said.y, 'said in today’s row').toBeGreaterThanOrEqual(before.todayRow.top);
  expect(said.y + said.height, 'said in today’s row').toBeLessThanOrEqual(before.todayRow.bottom);
  await unmoved('volume 0 while playing');
  await expectWellDrawn(page, 'free practice, silent time said');

  // Heard again: the line goes, and three seconds are a session, so today's line arrives.
  const heardFrom = new Date().toISOString();
  await volumeSlider(page).fill('60');
  await expect(uncountedLine(page)).toHaveText('');
  await page.waitForTimeout(3_000);
  await playButton(page).click();
  await expect(playButton(page)).toHaveText('Play');
  await expect(todayLine(page)).toHaveText(
    await todayLineFor(page, heardFrom, 'Today: <1 min of free practice'),
  );
  await unmoved('today’s line arrived');

  // Left running untouched, it pauses itself and says so.
  await playButton(page).click();
  await expect(idlePausedLine(page)).toHaveText(/^Paused after an hour/, { timeout: 15_000 });
  const pausedLine = (await idlePausedLine(page).boundingBox())!;
  expect(pausedLine.y + pausedLine.height).toBeLessThanOrEqual(await visibleBottom(page));
  await unmoved('paused by itself');

  // The connection goes: the app's banner takes its room from the top of the page, and
  // nothing a hand is on moves (the rows and the heading are above the room it takes).
  // On a phone that is the installed app's window: a browser's 664 px has no such room.
  await page.setViewportSize(viewport!);
  before = await placedParts(page);
  await context.setOffline(true);
  await expect(offlineBanner(page)).toBeVisible();
  await unmoved('offline', FREE_CONTROLS);

  // A session ends offline: it is kept on the device, and the page says so in its row,
  // above the tab bar, where a drummer who never scrolls reads it.
  const offlineRows = only(await placedParts(page), FREE_ROWS);
  await playButton(page).click();
  await expect(playButton(page)).toHaveText('Pause');
  await page.waitForTimeout(3_000);
  await playButton(page).click();
  const waiting = page.getByTestId('session-waiting');
  await expect(waiting).toContainText('saved on this device');
  const kept = (await waiting.boundingBox())!;
  expect(kept.y, 'the kept session’s line is in the window').toBeGreaterThanOrEqual(0);
  expect(kept.y + kept.height, 'and above the tab bar').toBeLessThanOrEqual(
    await visibleBottom(page),
  );
  await unmoved('kept on the device', FREE_CONTROLS);
  expect(only(await placedParts(page), FREE_ROWS), 'the rows stayed where they were').toEqual(
    offlineRows,
  );
  await expectWellDrawn(page, 'free practice, offline with a session kept');
  await context.setOffline(false);
});

// 23 QA issue 4: "Metronome sounds" opened grows the page downward, under everything else.
test('opening the metronome’s sounds on free practice moves neither Play nor the BPM, and its fields can be scrolled clear of the tab bar', async ({
  user,
  page,
}, testInfo) => {
  await openFreePractice(page, user);
  if (testInfo.project.name === 'phone') await page.setViewportSize({ width: 390, height: 664 });
  const before = await placedParts(page);
  const above = FREE_CONTROLS.filter((part) => part !== 'sounds');

  await soundsToggle(page).click();
  const fields = soundsFields(page);
  await expect(fields).toBeVisible();

  const open = await placedParts(page);
  expect(only(open, [...above, ...FREE_ROWS]), 'nothing above it moved').toEqual(
    only(before, [...above, ...FREE_ROWS]),
  );
  expect(open.sounds.top, 'its own row stayed put').toBe(before.sounds.top);
  // The tablet can fit the fields below the controls without scrolling. On
  // shorter screens the page must scroll far enough to reach the last field.
  const bounds = (await fields.boundingBox())!;
  expect(bounds.y).toBeGreaterThanOrEqual(open.sounds.top);
  if (bounds.y + bounds.height > (await visibleBottom(page))) {
    expect((await pageOverflow(page)).down).toBeGreaterThan(0);
    await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
  } else {
    await expect(fields).toBeInViewport({ ratio: 1 });
  }
  const last = (await fields.boundingBox())!;
  expect(last.y + last.height, 'the fields end above the tab bar').toBeLessThanOrEqual(
    await visibleBottom(page),
  );
  await expectWellDrawn(page, 'free practice, sounds open, scrolled to them');

  // Closed again, the page is one window as before.
  await page.evaluate(() => window.scrollTo(0, 0));
  await soundsToggle(page).click();
  await expect(fields).toBeHidden();
  expect(await placedParts(page)).toEqual(before);
  expect(await pageOverflow(page)).toEqual({ down: 0, across: 0 });
});

// The rarest line is the tallest: a session the server refused, with "Try again".
test('a session free practice couldn’t save is said in its row, with Try again in reach, and moves nothing', async ({
  user,
  page,
}, testInfo) => {
  await shortSessions(page, 2);
  await openFreePractice(page, user);
  if (testInfo.project.name === 'phone') await page.setViewportSize({ width: 390, height: 664 });
  await refuseSessions(page);
  const before = await placedParts(page);

  await playButton(page).click();
  await expect(playButton(page)).toHaveText('Pause');
  await page.waitForTimeout(3_000);
  await playButton(page).click();
  const alert = metronome(page).getByRole('alert');
  await expect(alert).toContainText("Couldn't save your last practice session.");

  expect(await placedParts(page), 'nothing moved').toEqual(before);
  const retry = (await alert.getByRole('button', { name: 'Try again' }).boundingBox())!;
  expect(retry.y).toBeGreaterThanOrEqual(0);
  expect(retry.y + retry.height, 'Try again is above the tab bar').toBeLessThanOrEqual(
    await visibleBottom(page),
  );
  // It is taller than its row and runs on under it: clear of the beat's marks all the same.
  const said = (await alert.boundingBox())!;
  const marks = (await metronome(page).getByTestId('beat-mark').first().boundingBox())!;
  expect(said.y + said.height, 'clear of the beat’s marks').toBeLessThanOrEqual(marks.y);
  await expectWellDrawn(page, 'free practice, a session refused');
  await page.unrouteAll({ behavior: 'ignoreErrors' });
});

test('icons are hidden from screen readers and every control keeps its words', async ({
  user,
  page,
}) => {
  await openFixture(page, user, 'multi-track', 'Multi Track');
  const audit = await auditScreen(page);
  // The page draws icons (so the check has something to check) and none of them is spoken.
  expect(audit.counted.icons).toBeGreaterThan(5);
  expect(audit.spokenIcons).toEqual([]);
  expect(audit.unnamedControls).toEqual([]);

  // The names the earlier units' specs find them by, exactly: no icon adds to or replaces one.
  const bar = controls(page);
  for (const name of ['Back to start', 'Metronome', 'Mute drums', 'Drums only']) {
    await expect(bar.getByRole('button', { name, exact: true })).toBeVisible();
  }
  await expect(bar.getByRole('slider', { name: 'Speed', exact: true })).toBeVisible();
  // Its words are screen-reader only on a phone; the name is the same at every size.
  await expect(bar.getByRole('slider', { name: 'Metronome volume', exact: true })).toBeVisible();
  await expect(bar.getByRole('slider', { name: 'Song volume', exact: true })).toBeVisible();
  // Segmented controls since the 12 UX pass; the mode shows only with a count-in to play.
  await expect(bar.getByRole('radiogroup', { name: 'Count-in', exact: true })).toBeVisible();
  for (const name of ['Off', '1 bar', '2 bars']) {
    await expect(bar.getByRole('radio', { name, exact: true })).toBeAttached();
  }
  await expect(bar.getByRole('radiogroup', { name: 'When to count in' })).toHaveCount(0);
  await expect(playButton(page)).toHaveAccessibleName('Play');
  for (const name of ['Songs', 'Stats', 'Settings']) {
    await expect(
      page.getByRole('navigation', { name: 'Main' }).getByRole('link', { name, exact: true }),
    ).toBeVisible();
  }
});

/**
 * The boxes of the controls bar's controls on show: a segmented control's
 * option by its label, which is what draws it (the radio is visually hidden).
 */
const controlBoxes = (page: Page) =>
  controls(page)
    .locator('button, input:not([type="radio"]), select, label:has(> input[type="radio"])')
    .evaluateAll((els) =>
      els
        .filter((el) => el.checkVisibility())
        .map((el) => {
          const rect = el.getBoundingClientRect();
          return { y: rect.y, height: rect.height, left: rect.left, right: rect.right };
        }),
    );

test('the controls bar fits a phone in four rows, and spills nowhere at 320 px', async ({
  user,
  page,
}) => {
  test.skip(test.info().project.name !== 'phone', 'about phone widths');
  await openFixture(page, user, 'groove-120', 'Groove 120');

  // An iPhone, an iPhone mini or SE, a common Android width, and the narrowest
  // phone: tiles, speed, the two volumes side by side, count-in.
  for (const width of [390, 375, 360, 320]) {
    await page.setViewportSize({ width, height: 844 });
    const region = await controls(page).boundingBox();
    if (!region) throw new Error('No controls bar');
    const boxes = await controlBoxes(page);
    // Back to start, Metronome, Mute drums, Drums only, Mute all, Speed, the metronome's
    // volume and the song's, and the count-in's Off / 1 bar / 2 bars (its mode shows only
    // once a count-in is chosen).
    expect(boxes, `${width} px: controls on show`).toHaveLength(11);
    expect(rowsOf(boxes), `${width} px: rows of ${JSON.stringify(boxes)}`).toBeLessThanOrEqual(4);
    // The two volumes share their row, each wide enough for a thumb.
    const [metronomeVolume, songVolume] = await Promise.all(
      ['Metronome volume', 'Song volume'].map((name) =>
        controls(page).getByRole('slider', { name, exact: true }).boundingBox(),
      ),
    );
    expect(metronomeVolume?.y, `${width} px`).toBe(songVolume?.y);
    for (const slider of [metronomeVolume, songVolume]) {
      expect(slider?.width ?? 0, `${width} px`).toBeGreaterThanOrEqual(80);
    }
    // Nothing spills out of the bar sideways (06 QA: the volume readout at 320 px).
    for (const box of boxes) {
      expect(box.left, `${width} px`).toBeGreaterThanOrEqual(region.x - 0.5);
      expect(box.right, `${width} px`).toBeLessThanOrEqual(region.x + region.width + 0.5);
    }
    const audit = await auditScreen(page);
    expect(audit.overflow, `${width} px`).toEqual([]);
    expect(audit.smallTargets, `${width} px`).toEqual([]);
  }
});

test.describe('reduced motion', () => {
  // The shortcut overlay fades in, the count-in number pops on each beat, and
  // controls change colour over 150 ms. Under "reduce motion" none of it moves
  // (WCAG 2.3.3); without it, each does, which is what proves the check bites.
  for (const reduced of [false, true]) {
    test(
      reduced ? 'nothing moves with reduce motion on' : 'small motion with it off',
      async ({ user, page }) => {
        await page.emulateMedia({ reducedMotion: reduced ? 'reduce' : 'no-preference' });
        await openFixture(page, user, 'groove-120', 'Groove 120');

        const button = controls(page).getByRole('button', { name: 'Metronome' });
        const buttonMotion = await motionOf(button);
        if (reduced) expect(buttonMotion.transitionSeconds).toBeLessThan(0.001);
        else expect(buttonMotion.transitionSeconds).toBeCloseTo(0.15);

        await focusNothing(page);
        await page.keyboard.press('?');
        const backdrop = shortcutDialog(page).locator('..');
        await expect(shortcutDialog(page)).toBeVisible();
        const fade = await motionOf(backdrop);
        if (reduced) {
          expect(fade.animationName === 'none' || fade.animationSeconds < 0.001).toBe(true);
        } else {
          expect(fade).toMatchObject({ animationName: 'fade-in', animationSeconds: 0.15 });
        }
        await page.keyboard.press('Escape');
        await expect(shortcutDialog(page)).toHaveCount(0);

        // Two bars at 120 BPM: four seconds of count-in to read the number's motion in.
        await chooseCountIn(page, 2);
        await playButton(page).click();
        const beat = page.getByTestId('count-in-beat');
        await expect(beat).toHaveText(/\d/);
        const pop = await motionOf(beat);
        if (reduced) {
          expect(pop.animationName === 'none' || pop.animationSeconds < 0.001).toBe(true);
        } else {
          expect(pop).toMatchObject({ animationName: 'beat-pop', animationSeconds: 0.16 });
        }

        // alphaTab's beat cursor is timing, not decoration: it glides across each beat
        // with an inline transition as long as the beat. Cut to nothing, it would jump
        // to the end of the beat as the beat starts and point a beat ahead throughout.
        const beatCursor = viewport(page).locator('.at-cursor-beat');
        await expect
          .poll(async () => (await motionOf(beatCursor)).transitionSeconds, { timeout: 10_000 })
          .toBeGreaterThan(0.05);
        await playButton(page).click();
        await expect(playButton(page)).toHaveText('Play');
      },
    );
  }
});

test('the shortcut overlay opens with its title on screen on a landscape phone', async ({
  user,
  page,
}) => {
  test.skip(test.info().project.name !== 'phone', 'about a phone turned sideways');
  await openFixture(page, user, 'groove-120', 'Groove 120');
  await page.setViewportSize({ width: 844, height: 390 });

  await focusNothing(page);
  await page.keyboard.press('?');
  const dialog = shortcutDialog(page);
  await expect(dialog).toBeVisible();
  // Focus is on Close, and the dialog hasn't scrolled its title away to show it (10 QA issue 2).
  await expect(dialog.getByRole('button', { name: 'Close' })).toBeFocused();
  await expect(dialog.getByRole('heading', { name: 'Keyboard shortcuts' })).toBeInViewport({
    ratio: 1,
  });
  await expect(dialog.getByRole('term').first()).toBeInViewport();
  // The rest is a scroll away inside the dialog, not off the page.
  expect(await dialog.evaluate((el) => el.scrollHeight > el.clientHeight)).toBe(true);
});

test('a song’s recordings: the overview’s buttons and form, and the play screen on a video', async ({
  user,
  page,
  context,
}) => {
  test.setTimeout(90_000);
  await stubServices(context);
  await openNewSongOverview(page, user);
  await expect(addRecordingButton(page)).toBeVisible();
  await expectWellDrawn(page, 'overview, no recordings');
  await expectFocusRings(page, 'overview, no recordings');

  // The form, with a refused link's message, a recognised one, and an other link being added.
  await openRecordingsForm(page, 'Groove 120');
  await linkField(page, 'Original').fill(WATCH_URL);
  await linkField(page, 'Drumless').fill('javascript:alert(1)');
  await recordingsForm(page).getByRole('button', { name: 'Add another link' }).click();
  await saveRecordingsButton(page).click();
  await expect(recordingsForm(page).getByRole('alert')).toBeVisible();
  await expectWellDrawn(page, 'recordings form');
  await expectFocusRings(page, 'recordings form');

  // A host and an address as long as they come, with nowhere to break.
  const longHost = `${'drumlessons'.repeat(5)}.example.com`;
  const longUrl = `https://example.com/${'cover'.repeat(380)}`;
  await linkField(page, 'Drumless').fill(`https://${longHost}/drumless`);
  await linkField(page, 'Other link 1').fill(longUrl);
  await expect(recordingsForm(page)).toContainText(`Link to ${longHost}.`);
  expect(await textSpillingOutOf(recordingsForm(page)), 'recordings form').toEqual([]);
  await saveRecordingsButton(page).click();
  await expect(recordingsForm(page)).toHaveCount(0);

  await expect(
    playAlong(page).getByRole('link', { name: `Drumless on ${longHost}` }),
  ).toBeVisible();
  await expect(playAlong(page).getByRole('list', { name: 'Other links' })).toBeVisible();
  await expectWellDrawn(page, 'overview, with recordings');
  await expectFocusRings(page, 'overview, with recordings');
  expect(await textSpillingOutOf(playAlong(page)), 'play along').toEqual([]);
  expect((await auditScreen(page)).overflow).toEqual([]);

  await recordingLink(page, 'Original').click();
  await expect(recordingFrame(page)).toBeVisible();
  await expect(viewport(page).locator('svg').first()).toBeVisible({ timeout: 20_000 });
  await expectWellDrawn(page, 'play screen, on a recording');
  const throughLabel = await expectFocusRings(page, 'play screen, on a recording');
  // The source switch's radios are hidden inside their labels, which draw the ring.
  expect(throughLabel.join(' ')).toContain('Original');
  // The line-up under the video (Unit 19), as a prompt and then as the nudges.
  expect(await textSpillingOutOf(lineUp(page)), 'line-up prompt').toEqual([]);
  const video = videoStub(page);
  await video.tapPlay();
  await lineUpButton(page, 'Bar 1 starts now').click();
  await expect(lineUpButton(page, 'Tab later')).toBeVisible();
  await video.pause();
  await expectWellDrawn(page, 'play screen, video lined up');
  await expectFocusRings(page, 'play screen, video lined up');
  expect(await textSpillingOutOf(lineUp(page)), 'line-up nudges').toEqual([]);
  await lineUpButton(page, 'Line up again').click();
  await expect(lineUpButton(page, 'Cancel')).toBeVisible();
  await expectWellDrawn(page, 'play screen, lining up again');
});

test('a long unbroken loop name wraps inside the loop panel and on the home page', async ({
  user,
  page,
}) => {
  await openFixture(page, user, 'groove-120', 'Groove 120');
  // 100 characters, the longest name the database takes (LOOP_NAME_MAX_LENGTH),
  // with nowhere to break: wider than any panel.
  const name = 'Paradiddle'.repeat(10);
  await saveNewLoop(page, { name, firstBar: 1, lastBar: 2 });
  await openLoopPanel(page);
  const item = loopItem(page, name);
  await expect(item).toBeVisible();
  expect(await textSpillingOutOf(item), 'loop item').toEqual([]);
  expect(await textSpillingOutOf(loopPanel(page)), 'loop panel').toEqual([]);
  const sidewaysScrollers = await loopPanel(page).evaluate((panel) =>
    [panel, ...Array.from(panel.querySelectorAll('*'))]
      // Screen-reader-only text is a clipped 1 px box by design.
      .filter((el) => {
        if (el.closest('.sr-only')) return false;
        const { overflowX, textOverflow } = getComputedStyle(el);
        return (
          el.scrollWidth > el.clientWidth + 1 &&
          overflowX !== 'visible' &&
          textOverflow !== 'ellipsis'
        );
      })
      .map(
        (el) =>
          `<${el.tagName.toLowerCase()} class="${el.className}"> ${el.scrollWidth} in ${el.clientWidth}`,
      ),
  );
  expect(sidewaysScrollers, 'nothing in the panel scrolls sideways').toEqual([]);
  expect((await auditScreen(page)).overflow).toEqual([]);
  // Not vacuous: the name is on show, on more than one line.
  const lines = await item
    .getByRole('paragraph')
    .filter({ hasText: name })
    .evaluate((el) => {
      const range = document.createRange();
      range.selectNodeContents(el);
      return new Set(Array.from(range.getClientRects()).map((rect) => Math.round(rect.top))).size;
    });
  expect(lines, 'the name wraps').toBeGreaterThan(1);

  await backTo(page, 'Groove 120').click();
  const row = overviewItem(page, 'on the go', name);
  await expect(row).toBeVisible();
  expect(await textSpillingOutOf(row), 'overview row').toEqual([]);
  expect((await auditScreen(page)).overflow).toEqual([]);
});

test('the loop sheet and panel keep 44 px targets with a loop playing', async ({ user, page }) => {
  await openFixture(page, user, 'groove-120', 'Groove 120');
  await saveNewLoop(page, { name: 'Fill', firstBar: 1, lastBar: 2 });
  // The saved loop is the one set up; Play starts it.
  await playButton(page).click();
  await expect(playButton(page)).toHaveText('Pause');
  await openLoopPanel(page);
  await expect(loopPanel(page).getByRole('group', { name: 'Loop speed' })).toBeVisible();
  await expectWellDrawn(page, 'song, loop playing');
  await playButton(page).click();
});

/**
 * Where a loop's open "More" menu lies outside the window, the loop panel or
 * any ancestor that clips it, as text for the failure; empty when all of it shows.
 */
function menuOutside(menu: Locator): Promise<string[]> {
  return menu.evaluate((el) => {
    const rect = el.getBoundingClientRect();
    const panel = el.closest('[data-testid="loop-panel"]');
    const boxes: {
      box: DOMRect | { left: number; top: number; right: number; bottom: number };
      what: string;
    }[] = [
      {
        box: { left: 0, top: 0, right: window.innerWidth, bottom: window.innerHeight },
        what: 'window',
      },
    ];
    if (panel) boxes.push({ box: panel.getBoundingClientRect(), what: 'loop panel' });
    for (let up = el.parentElement; up; up = up.parentElement) {
      const { overflowX, overflowY } = getComputedStyle(up);
      if (overflowX !== 'visible' || overflowY !== 'visible') {
        boxes.push({
          box: up.getBoundingClientRect(),
          what: `<${up.tagName.toLowerCase()}>`,
        });
      }
    }
    return boxes
      .filter(
        ({ box }) =>
          rect.left < box.left - 0.5 ||
          rect.top < box.top - 0.5 ||
          rect.right > box.right + 0.5 ||
          rect.bottom > box.bottom + 0.5,
      )
      .map(
        ({ box, what }) =>
          `${what}: menu ${Math.round(rect.left)}..${Math.round(rect.right)} x ${Math.round(rect.top)}..${Math.round(rect.bottom)} in ${Math.round(box.left)}..${Math.round(box.right)} x ${Math.round(box.top)}..${Math.round(box.bottom)}`,
      );
  });
}

// 12 QA after the UX pass, issue 1: a loop's "More" menu hung off the panel's left edge
// wherever More started its row (a phone's active loops, the column's finished ones).
test('a loop’s More menu opens inside the loop panel, for active and finished loops', async ({
  user,
  page,
}) => {
  await openFixture(page, user, 'groove-120', 'Groove 120');
  await saveNewLoop(page, { name: 'Fill', firstBar: 3, lastBar: 4 });
  await loopItem(page, 'Fill')
    .getByRole('button', { name: /^Mark finished/ })
    .click();
  await expect(
    loopPanel(page)
      .getByRole('region', { name: 'Finished loops' })
      .getByRole('listitem')
      .filter({ hasText: 'Fill' }),
  ).toBeVisible();
  await saveNewLoop(page, { name: 'Verse', firstBar: 5, lastBar: 8 });
  await saveNewLoop(page, { name: 'Chorus', firstBar: 9, lastBar: 12 });

  // Chorus is the loop set up (Now looping), Verse an active loop beside it, Fill finished.
  for (const name of ['Chorus', 'Verse', 'Fill']) {
    await openLoopPanel(page);
    const more = loopItem(page, name).getByRole('button', { name: `More actions for ${name}` });
    await more.click();
    const menu = loopPanel(page).getByRole('menu', { name: `Actions for ${name}` });
    await expect(menu).toBeVisible();
    // Inside the panel's box and every box that clips it, the window included: all of it shows.
    await expect
      .poll(() => menuOutside(menu), { message: `${name}'s menu lies outside` })
      .toEqual([]);
    await page.keyboard.press('Escape');
    await expect(menu).toHaveCount(0);
    await expect(more).toBeFocused();
  }
});

// 12 Test after the QA fix round: the narrowest phone, where finished loops' buttons wrap too.
test('at 320 px a loop’s More menu opens inside the sheet, active and finished', async ({
  user,
  page,
}) => {
  test.skip(test.info().project.name !== 'phone', 'about phone widths');
  await page.setViewportSize({ width: 320, height: 640 });
  await openFixture(page, user, 'groove-120', 'Groove 120');
  await saveNewLoop(page, { name: 'Fill', firstBar: 3, lastBar: 4 });
  await loopItem(page, 'Fill')
    .getByRole('button', { name: /^Mark finished/ })
    .click();
  await saveNewLoop(page, { name: 'Verse', firstBar: 5, lastBar: 8 });

  for (const name of ['Verse', 'Fill']) {
    await openLoopPanel(page);
    await loopItem(page, name)
      .getByRole('button', { name: `More actions for ${name}` })
      .click();
    const menu = loopPanel(page).getByRole('menu', { name: `Actions for ${name}` });
    await expect(menu).toBeVisible();
    await expect
      .poll(() => menuOutside(menu), { message: `${name}'s menu lies outside` })
      .toEqual([]);
    await page.keyboard.press('Escape');
    await expect(menu).toHaveCount(0);
  }
});

// 20 batch 8 (13.35c, 13.21): a refused "Mark finished" says so under the loop with a
// "Dismiss" beside it, in the loop panel and on the song's page. Each write is held first,
// so the loop is seen in the other list, with focus on it, before the refusal moves it back.
test('a refused status change: its message and Dismiss, in the loop panel and on the song’s page', async ({
  user,
  page,
}) => {
  test.setTimeout(90_000);
  await openFixture(page, user, 'groove-120', 'Groove 120');
  await saveNewLoop(page, { name: 'Verse', firstBar: 5, lastBar: 8 });
  await openLoopPanel(page);

  // Refused as a missing grant is: a code, so no retry, and nothing reaches the database.
  const held: (() => void)[] = [];
  await page.route('**/rest/v1/loops*', async (route) => {
    if (route.request().method() !== 'PATCH') return route.continue();
    await new Promise<void>((resolve) => held.push(resolve));
    await route.fulfill({
      status: 403,
      contentType: 'application/json',
      headers: { 'access-control-allow-origin': '*' },
      body: JSON.stringify({ code: '42501', message: 'permission denied for table loops' }),
    });
  });
  const refuseWrite = async () => {
    await expect.poll(() => held.length).toBe(1);
    held.shift()?.();
  };

  const finish = loopItem(page, 'Verse').getByRole('button', { name: 'Mark finished Verse' });
  await finish.focus();
  await page.keyboard.press('Enter');
  await expect(loopPanel(page).getByRole('button', { name: 'Reopen Verse' })).toBeFocused();
  await refuseWrite();

  const panelAlert = loopItem(page, 'Verse').getByRole('alert');
  await expect(panelAlert).toContainText("Couldn't mark the loop finished.");
  // Back among the active loops, and focus with it, not on <body>.
  await expect(finish).toBeFocused();
  const panelDismiss = loopItem(page, 'Verse').getByRole('button', { name: /^Dismiss/ });
  await expect(panelDismiss).toBeVisible();
  await expectWellDrawn(page, 'loop panel, refused status change');
  await expectFocusRings(page, 'loop panel, refused status change');

  await panelDismiss.click();
  await expect(panelAlert).toHaveCount(0);
  await expect(panelDismiss).toHaveCount(0);
  await expect(finish).toBeFocused();

  // The song's page: the change is in the loop's More menu, which takes the focus.
  await backTo(page, 'Groove 120').click();
  const row = overviewItem(page, 'on the go', 'Verse');
  const more = row.getByRole('button', { name: 'More actions for Verse' });
  await more.click();
  await page.getByRole('menuitem', { name: 'Mark finished' }).click();
  await expect(
    overviewItem(page, 'mastered', 'Verse').getByRole('button', { name: 'More actions for Verse' }),
  ).toBeFocused();
  await refuseWrite();

  await expect(row.getByRole('alert')).toContainText("Couldn't mark the loop finished.");
  await expect(more).toBeFocused();
  await expectWellDrawn(page, 'song overview, refused status change');
  await expectFocusRings(page, 'song overview, refused status change');

  // Left without dismissing: the message is not there on coming back.
  await navLink(page, 'Settings').click();
  await expect(page.getByRole('heading', { level: 1, name: 'Settings' })).toBeVisible();
  await page.goBack();
  await expect(overviewItem(page, 'on the go', 'Verse')).toBeVisible();
  await expect(page.getByRole('alert')).toHaveCount(0);
  expect((await loopsOf(user)).map((loop) => loop.status)).toEqual(['active']);
});

// 20 batch 8, Test. Holds each write of a loop's status, then refuses it as a missing grant
// is refused (a code, so no retry). Any other write of a loop (a speed saving itself) goes
// through. The returned function lets the one held write be refused.
async function refuseStatusWrites(page: Page): Promise<() => Promise<void>> {
  const held: (() => void)[] = [];
  await page.route('**/rest/v1/loops*', async (route) => {
    const request = route.request();
    if (request.method() !== 'PATCH' || !(request.postData() ?? '').includes('"status"')) {
      return route.fallback();
    }
    await new Promise<void>((resolve) => held.push(resolve));
    await route.fulfill({
      status: 403,
      contentType: 'application/json',
      headers: { 'access-control-allow-origin': '*' },
      body: JSON.stringify({ code: '42501', message: 'permission denied for table loops' }),
    });
  });
  return async () => {
    await expect.poll(() => held.length).toBe(1);
    const refused = page.waitForResponse(
      (response) => response.status() === 403 && response.request().method() === 'PATCH',
    );
    held.shift()?.();
    await refused;
  };
}

/** Where focus is: never `<body>` after any of this batch's changes. */
const focusIsOnAControl = (page: Page) =>
  page.evaluate(() => {
    const active = document.activeElement;
    return active !== null && active !== document.body && active.isConnected;
  });

/**
 * A refusal's message and its "Dismiss", drawn inside `container`: nothing spills, Dismiss
 * is a 44 px target that lies inside the container, and the two don't overlap.
 */
async function expectRefusalDrawnIn(container: Locator, where: string): Promise<void> {
  const alert = container.getByRole('alert');
  const dismiss = container.getByRole('button', { name: /^Dismiss/ });
  await expect(alert, where).toBeVisible();
  await expect(dismiss, where).toBeVisible();
  expect(await textSpillingOutOf(container), `${where}: text spilling`).toEqual([]);
  const [outer, message, button] = await Promise.all([
    container.boundingBox(),
    alert.boundingBox(),
    dismiss.boundingBox(),
  ]);
  if (!outer || !message || !button) throw new Error(`${where}: nothing to measure`);
  expect(button.height, `${where}: Dismiss's height`).toBeGreaterThanOrEqual(44);
  expect(button.width, `${where}: Dismiss's width`).toBeGreaterThanOrEqual(44);
  expect(button.x, `${where}: Dismiss's left edge`).toBeGreaterThanOrEqual(outer.x - 0.5);
  expect(button.x + button.width, `${where}: Dismiss's right edge`).toBeLessThanOrEqual(
    outer.x + outer.width + 0.5,
  );
  expect(message.x + message.width, `${where}: the message's right edge`).toBeLessThanOrEqual(
    outer.x + outer.width + 0.5,
  );
  // Side by side or wrapped under: either way one doesn't lie over the other.
  const apart =
    button.x >= message.x + message.width - 0.5 || button.y >= message.y + message.height - 0.5;
  expect(apart, `${where}: Dismiss lies over the message`).toBe(true);
}

// The narrowest phone: the message is three short sentences and Dismiss wraps under it.
test('at 320 px a refused status change’s message and Dismiss fit the loop sheet and the song’s row, and Dismiss leaves focus on a control', async ({
  user,
  page,
}) => {
  test.skip(test.info().project.name !== 'phone', 'about phone widths');
  test.setTimeout(90_000);
  await page.setViewportSize({ width: 320, height: 640 });
  await openFixture(page, user, 'groove-120', 'Groove 120');
  await saveNewLoop(page, { name: 'Verse', firstBar: 5, lastBar: 8 });
  await openLoopPanel(page);
  const refuse = await refuseStatusWrites(page);

  const item = loopItem(page, 'Verse');
  const finish = item.getByRole('button', { name: 'Mark finished Verse' });
  await finish.focus();
  await page.keyboard.press('Enter');
  await expect(loopPanel(page).getByRole('button', { name: 'Reopen Verse' })).toBeFocused();
  await refuse();
  await expect(item.getByRole('alert')).toContainText("Couldn't mark the loop finished.");
  await expect(finish).toBeFocused();
  await expectRefusalDrawnIn(item, 'loop sheet at 320 px');
  await expectWellDrawn(page, 'loop sheet at 320 px, refused status change');

  // Dismiss by keyboard: it goes with the message, and focus is on the loop's button.
  await item.getByRole('button', { name: /^Dismiss/ }).focus();
  await page.keyboard.press('Enter');
  await expect(item.getByRole('alert')).toHaveCount(0);
  await expect(finish).toBeFocused();

  // Refused while the sheet is closed: its buttons are hidden, and focus stays on the
  // header that closed it. The message is there when the sheet is opened.
  await finish.press('Enter');
  await expect(loopPanel(page).getByRole('button', { name: 'Reopen Verse' })).toBeFocused();
  const header = loopSheetHeader(page);
  await closeLoopPanel(page);
  await expect(header).toBeFocused();
  await refuse();
  // A frame or two for the page to draw the refusal it was just given.
  await page.evaluate(
    () => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done))),
  );
  await expect(header).toBeFocused();
  await openLoopPanel(page);
  await expect(item.getByRole('alert')).toContainText("Couldn't mark the loop finished.");
  await expect(header).toBeFocused();
  await item.getByRole('button', { name: /^Dismiss/ }).click();
  await expect(item.getByRole('alert')).toHaveCount(0);
  expect(await focusIsOnAControl(page)).toBe(true);

  // The song's page: the row is the page's width, the message under the loop's line.
  await backTo(page, 'Groove 120').click();
  const row = overviewItem(page, 'on the go', 'Verse');
  const more = row.getByRole('button', { name: 'More actions for Verse' });
  await more.click();
  await page.getByRole('menuitem', { name: 'Mark finished' }).click();
  await expect(
    overviewItem(page, 'mastered', 'Verse').getByRole('button', { name: 'More actions for Verse' }),
  ).toBeFocused();
  await refuse();
  await expect(row.getByRole('alert')).toContainText("Couldn't mark the loop finished.");
  await expect(more).toBeFocused();
  await expectRefusalDrawnIn(row, 'song overview at 320 px');
  await expectWellDrawn(page, 'song overview at 320 px, refused status change');

  await row.getByRole('button', { name: /^Dismiss/ }).click();
  await expect(row.getByRole('alert')).toHaveCount(0);
  await expect(row.getByRole('button', { name: /^Dismiss/ })).toHaveCount(0);
  await expect(more).toBeFocused();
  expect((await loopsOf(user)).map((loop) => loop.status)).toEqual(['active']);
});

// 20 batch 8, Review (Test's bug 2): the practice band's speed and Play were about 334 px wide
// side by side, so a 320 px phone's page panned sideways with the row cut at both edges. Under
// 360 px the two sit closer and the pill's ends are narrower; from 360 px nothing changed.
// The row's width is its text's, so it differs by font: on CI it was 335 px, and a switch at
// 334 px (the width measured locally) left a 334 px window a pixel too narrow there. The
// widths between (334, 344, 359) are asserted to fit, whichever fonts drew them.
test('the practice screen fits a 320 px phone, and its speed and Play row is as it was from 360 px', async ({
  user,
  page,
}) => {
  test.skip(test.info().project.name !== 'phone', 'about phone widths');
  await openFixture(page, user, 'groove-120', 'Groove 120');
  await saveNewLoop(page, { name: 'Verse', firstBar: 5, lastBar: 8 });
  await backTo(page, 'Groove 120').click();
  await openPractice(page, 'Verse');
  await expect(playButton(page)).toBeEnabled({ timeout: 20_000 });

  /** The row's box and gap, the "−5%" end's width, and how wide the page is. */
  const measure = () =>
    page.evaluate(() => {
      const slower = document.querySelector('button[aria-label="Slower by 5%"]');
      const row = slower?.closest('[role="group"]')?.parentElement;
      if (!slower || !row) return null;
      const box = row.getBoundingClientRect();
      return {
        left: box.left,
        right: box.right,
        gap: getComputedStyle(row).columnGap,
        endWidth: slower.getBoundingClientRect().width,
        pageWidth: document.documentElement.scrollWidth,
        windowWidth: window.innerWidth,
      };
    });

  for (const width of [320, 328, 334, 344, 359]) {
    await page.setViewportSize({ width, height: 640 });
    const narrow = await measure();
    if (!narrow) throw new Error('no speed and Play row to measure');
    expect(narrow.pageWidth, `the page's width in a ${width} px window`).toBe(width);
    expect(narrow.left, `the row's left edge at ${width} px`).toBeGreaterThanOrEqual(0);
    expect(narrow.right, `the row's right edge at ${width} px`).toBeLessThanOrEqual(width);
    // Still a touch target.
    expect(narrow.endWidth, `the −5% end at ${width} px`).toBeGreaterThanOrEqual(44);
    await expectWellDrawn(page, `practice at ${width} px`);
  }

  // From 360 px up it is as it was: the wider gap and ends, the page no wider.
  for (const width of [360, 390]) {
    await page.setViewportSize({ width, height: 844 });
    const wide = await measure();
    expect(wide, `at ${width} px`).toMatchObject({
      gap: '16px',
      endWidth: 56,
      pageWidth: width,
    });
  }
});

// The third place a loop's status is changed: the practice screen's "Mark finished?" prompt.
test('a refused Mark finished from the practice screen’s prompt: the prompt is back with the message and Dismiss, and focus is never on <body>', async ({
  user,
  page,
}) => {
  test.setTimeout(90_000);
  await openFixture(page, user, 'groove-120', 'Groove 120');
  await saveNewLoop(page, { name: 'Verse', firstBar: 5, lastBar: 8 });
  await backTo(page, 'Groove 120').click();
  await openPractice(page, 'Verse');
  // Worked back up to full speed, which is what the prompt asks about.
  await nudge(page, 'Slower').click();
  await expect(practiceSpeed(page)).toContainText('95%');
  await nudge(page, 'Faster').click();
  await expect(practiceSpeed(page)).toContainText('100%');
  const prompt = page.getByTestId('finish-prompt');
  await expect(prompt).toBeVisible();
  const refuse = await refuseStatusWrites(page);

  const finish = prompt.getByRole('button', { name: 'Mark finished' });
  await finish.focus();
  await page.keyboard.press('Enter');
  // The loop is finished, for now: the prompt goes and focus goes on to Play.
  await expect(prompt).toHaveCount(0);
  await expect(playButton(page)).toBeFocused();
  await refuse();

  await expect(prompt).toContainText("Couldn't mark the loop finished.");
  expect(await focusIsOnAControl(page)).toBe(true);
  await expect(playButton(page)).toBeFocused();
  await expectRefusalDrawnIn(prompt, 'practice prompt');
  await expectWellDrawn(page, 'practice screen, refused Mark finished');
  await expectFocusRings(page, 'practice screen, refused Mark finished');
  if (test.info().project.name === 'phone') {
    // The narrowest phone: the prompt, and the page with it (the band's speed and Play
    // fit 320 px since 20 batch 8 Review; the test below is about that row).
    await page.setViewportSize({ width: 320, height: 640 });
    await expectRefusalDrawnIn(prompt, 'practice prompt at 320 px');
    await expectWellDrawn(page, 'practice screen at 320 px, refused Mark finished');
    await page.setViewportSize({ width: 390, height: 844 });
  }

  await prompt.getByRole('button', { name: /^Dismiss/ }).click();
  await expect(prompt.getByRole('alert')).toHaveCount(0);
  await expect(prompt.getByRole('button', { name: /^Dismiss/ })).toHaveCount(0);
  await expect(finish).toBeFocused();
  expect((await loopsOf(user)).map((loop) => loop.status)).toEqual(['active']);

  // Refused once more and left as it is: not said again under the loop on the song's page.
  await page.keyboard.press('Enter');
  await expect(prompt).toHaveCount(0);
  await refuse();
  await expect(prompt.getByRole('alert')).toBeVisible();
  await backTo(page, 'Groove 120').click();
  await expect(overviewItem(page, 'on the go', 'Verse')).toBeVisible();
  await expect(page.getByRole('button', { name: /^Dismiss/ })).toHaveCount(0);
  await expect(page.getByText(/Couldn't (mark the loop finished|reopen the loop)/)).toHaveCount(0);
});

// Copilot review on #49: the notice rose over the score by a fixed 4rem at most, so one
// taller than that (a long loop name over several lines, the narrowest phone, larger text)
// still ran behind the sheet's header. Its whole box is asked about, not its middle.
test('a “Practice logged” of several lines is all above the loop sheet’s header where it arrives, at the reader’s text size too', async ({
  user,
  page,
}, testInfo) => {
  test.setTimeout(90_000);
  const name = 'The long fill that leads out of the second chorus and into the bridge, slowly';
  await shortSessions(page, 2);
  if (testInfo.project.name === 'phone') await page.setViewportSize({ width: 320, height: 640 });
  await openFixture(page, user, 'groove-120', 'Groove 120');
  await chooseCountIn(page, 0);
  await saveNewLoop(page, { name, firstBar: 1, lastBar: 2 });
  await closeLoopPanel(page);
  await page.evaluate(() => window.scrollTo({ top: 0, behavior: 'instant' }));
  await playButton(page).click();
  await playFor(page, 3_000);
  const notice = page.getByTestId('session-notice-under-score');
  await expect(notice).toContainText('into the bridge');

  /** The notice against the header, with the score's lower edge at `offset` px above the header's top. */
  const placed = async (offset: number | null) => {
    if (offset !== null) {
      const scoreNow = await boxOf(viewport(page), 'score');
      const headerNow = await boxOf(loopSheetHeader(page), 'sheet header');
      const by = scoreNow.y + scoreNow.height - headerNow.y + offset;
      await page.evaluate((top) => window.scrollBy({ top, behavior: 'instant' }), by);
    }
    const box = await boxOf(notice, 'notice');
    const header = await boxOf(loopSheetHeader(page), 'sheet header');
    const score = await boxOf(viewport(page), 'score');
    return {
      // How far the header's top is under the notice's end: negative when it runs behind.
      clear: Math.round(header.y - (box.y + box.height)),
      beside: box.x < header.x + header.width && header.x < box.x + box.width,
      scoreEnd: Math.round(header.y - (score.y + score.height)),
      height: Math.round(box.height),
    };
  };
  for (const text of ['', '125%']) {
    await page.evaluate((size) => {
      document.documentElement.style.fontSize = size;
    }, text);
    const at = `[${testInfo.project.name}] text ${text || '100%'}`;
    // The score's end a line above the header's top, right at it (the notice's own line is
    // then all behind the header), and 30 px under it, still in the window: the notice has to
    // rise over the score by all of its height and more. Each place is checked to have been
    // reached, so a pass can't be a page that didn't scroll there.
    for (const offset of [20, 0, -30]) {
      const place = await placed(offset);
      const where = `${at}, the score's end ${offset} px above the header: ${JSON.stringify(place)}`;
      expect(Math.abs(place.scoreEnd - offset), `${where}: reached`).toBeLessThanOrEqual(2);
      if (testInfo.project.name !== 'desktop') {
        expect(place.height, `${where}: several lines`).toBeGreaterThan(40);
      }
      if (place.beside) expect(place.clear, where).toBeGreaterThanOrEqual(0);
      await expect(notice, where).toBeInViewport({ ratio: 1 });
    }
    expect(await textSpillingOutOf(notice), at).toEqual([]);
  }
});

/** What is drawn over the middle of `locator`, as words for the failure; null when nothing is. */
const coveredBy = (locator: Locator) =>
  locator.evaluate((element) => {
    const { left, top, width, height } = element.getBoundingClientRect();
    const onTop = document.elementFromPoint(left + width / 2, top + height / 2);
    if (!onTop) return 'outside the window';
    if (onTop === element || element.contains(onTop)) return null;
    return `${onTop.tagName.toLowerCase()} ${onTop.getAttribute('data-testid') ?? onTop.textContent?.trim().slice(0, 40)}`;
  });

// Unit 20 batch 3, Test: the states that batch moved or made. "Practice logged" now sits
// under the score on the Tab page; the offline banner comes above a play screen, and once it
// has gone its box stays there, empty; the practice screen says a session is kept for the
// connection above its band.
test('the Tab page with “Practice logged” under the score, the offline banner and the room it keeps, and the practice screen offline with a session kept', async ({
  user,
  page,
  context,
}) => {
  test.setTimeout(90_000);
  await shortSessions(page, 2);
  await openFixture(page, user, 'groove-120', 'Groove 120');
  await chooseCountIn(page, 0);
  await saveNewLoop(page, { name: 'Verse', firstBar: 1, lastBar: 2 });
  await closeLoopPanel(page);
  // From the top of the page, where a tablet's score box ends just above the sheet's header.
  await page.evaluate(() => window.scrollTo({ top: 0, behavior: 'instant' }));
  await playButton(page).click();
  await playFor(page, 3_000);

  // The notice: under the score box, and readable, not behind the loop sheet's header.
  const notice = sessionLogged(page);
  await expect(notice).toContainText('of Verse');
  // Where it arrives, with nothing scrolled (20 batch 3 QA, issue 1: on a tablet in portrait
  // the sheet's header was drawn over all of it, on a phone over its lower third): all of it
  // in the window, clear of the sheet's header, and at the score's lower edge, over no more
  // of the score than the notice is tall.
  await expect(notice).toBeInViewport({ ratio: 1 });
  expect(await coveredBy(notice), 'what lies over “Practice logged” as it arrives').toBeNull();
  const score = await boxOf(viewport(page), 'score box');
  const noticeBox = await boxOf(notice, 'session notice');
  const header = await boxOf(loopPanelToggle(page), 'loop sheet header');
  const besideHeader =
    noticeBox.x < header.x + header.width && header.x < noticeBox.x + noticeBox.width;
  if (besideHeader) {
    expect(
      noticeBox.y + noticeBox.height,
      'the notice ends above the sheet’s header',
    ).toBeLessThanOrEqual(header.y);
  }
  expect(noticeBox.y + noticeBox.height, 'the notice is at the score’s end').toBeGreaterThanOrEqual(
    score.y + score.height,
  );
  // Scrolled to the page's end nothing lies over it either.
  await page.evaluate(() =>
    window.scrollTo({ top: document.documentElement.scrollHeight, behavior: 'instant' }),
  );
  expect(await coveredBy(notice), 'what lies over “Practice logged”').toBeNull();
  expect(await textSpillingOutOf(page.getByTestId('song-player'))).toEqual([]);
  await expectWellDrawn(page, 'song, practice logged');
  await expectFocusRings(page, 'song, practice logged');

  // Offline: the banner above the song.
  const banner = page.getByTestId('app-banner');
  await context.setOffline(true);
  await expect(offlineBanner(page)).toBeVisible();
  await page.evaluate(() => window.scrollTo({ top: 0, behavior: 'instant' }));
  await expect(offlineBanner(page)).toBeInViewport();
  expect(await textSpillingOutOf(banner)).toEqual([]);
  await expectWellDrawn(page, 'song, offline banner');
  const shown = await boxOf(banner, 'banner');

  // Online again: its box stays, with nothing in it and nothing drawn (no edge, no fill).
  await context.setOffline(false);
  await expect(offlineBanner(page)).toHaveCount(0);
  await expect(banner).toBeEmpty();
  const kept = await boxOf(banner, 'kept box');
  expect(Math.abs(kept.height - shown.height), 'as tall as the banner was').toBeLessThanOrEqual(1);
  const drawn = await banner.evaluate((element) => {
    const style = getComputedStyle(element);
    return {
      background: style.backgroundColor,
      border: style.borderTopWidth,
      shadow: style.boxShadow,
      focusable: element.tabIndex >= 0,
      role: element.getAttribute('role'),
    };
  });
  expect(drawn).toEqual({
    background: 'rgba(0, 0, 0, 0)',
    border: '0px',
    shadow: 'none',
    focusable: false,
    role: null,
  });
  await expectWellDrawn(page, 'song, the banner’s room kept');
  await expectFocusRings(page, 'song, the banner’s room kept');

  // The practice screen, offline, with a session it couldn't send yet.
  await backTo(page, 'Groove 120').click();
  await openPractice(page, 'Verse');
  await context.setOffline(true);
  await expect(offlineBanner(page)).toBeVisible();
  await playButton(page).click();
  await playFor(page, 3_000);
  const waiting = page.getByTestId('session-waiting');
  await expect(waiting).toContainText('saved on this device');
  await page.evaluate(() => window.scrollTo({ top: 0, behavior: 'instant' }));
  expect(await coveredBy(waiting), 'what lies over the line about the session').toBeNull();
  expect(await textSpillingOutOf(waiting)).toEqual([]);
  await expectWellDrawn(page, 'practice, offline with a session kept');
  await expectFocusRings(page, 'practice, offline with a session kept');
  await context.setOffline(false);
  await expect(waiting).toHaveCount(0);
});
