/// <reference lib="dom" />
import type { Page } from '@playwright/test';
import { expect, signIn, test } from './auth';
import { exitLoop, openLoopPanel, playLoopButton, saveNewLoop } from './loopsPage';
import {
  chooseCountIn,
  openFixture,
  openSongPlayer,
  playButton,
  uploadFixture,
  viewport,
} from './playerPage';
import {
  backTo,
  loopsOf,
  navLink,
  openPractice,
  playFor,
  playOn,
  recordSentSessions,
  sentSessions,
  sessionCount,
  sessionLogged,
  sessionsOf,
  setPageVisibility,
  shortSessions,
  songSessionCount,
  songSessionsOf,
  visitSummary,
} from './practicePage';
import {
  EMBED_URL,
  lastPlayedOf,
  openNewSongOverview,
  recordingFrame,
  recordingLink,
  saveRecordings,
  sourceOption,
  stubServices,
  videoStub,
  WATCH_URL,
} from './recordingsPage';

// Unit 21: playing a whole song counts as practice, on the tab with no loop set
// or along to its YouTube recording in the app, with nothing to press. The
// minimum play time is lowered in each spec (shortSessions); the 30 seconds
// themselves are the tracker's unit tests and practice.spec.ts's.

const songTitles = (page: Page) =>
  page.getByRole('main').getByRole('list').getByRole('link').allTextContents();

/** Within a second and a half of what the spec played through. */
function expectAbout(seconds: number, playedMs: number) {
  expect(Math.abs(seconds - playedMs / 1000)).toBeLessThanOrEqual(1.5);
}

const DRUMLESS_URL = 'https://www.youtube.com/watch?v=aBcDeFgHiJk';

test('the tab’s whole song: a short go is kept and added to, a count-in adds nothing, and the song moves up @one-size', async ({
  page,
  user,
}) => {
  test.setTimeout(90_000);
  await shortSessions(page, 5);
  await signIn(page, user, '/');
  await uploadFixture(page, 'groove-120', 'Groove 120');
  await uploadFixture(page, 'waltz-34', 'Waltz 3-4');
  await expect.poll(() => songTitles(page)).toEqual(['Groove 120', 'Waltz 3-4']);
  const headings = page.getByRole('main').getByRole('heading', { level: 3 });
  await expect(headings).toHaveCount(0);

  await openSongPlayer(page, 'Groove 120');
  await expect(playButton(page)).toBeEnabled({ timeout: 20_000 });
  await viewport(page).scrollIntoViewIfNeeded();
  // Opening the tab moves nothing: what moves the song below is the session.
  expect((await lastPlayedOf(user))['Groove 120']).toBeNull();
  await chooseCountIn(page, 1);

  // Three seconds: under the (lowered) minimum, so nothing yet.
  await playButton(page).click();
  const first = await playFor(page, 3_000);
  await page.waitForTimeout(1_500);
  expect(await songSessionsOf(user)).toEqual([]);

  // Three more, after a second count-in: now one session of the two goes together.
  await playButton(page).click();
  const second = await playFor(page, 3_000);
  await songSessionCount(user).toBe(1);
  const [session] = await songSessionsOf(user);
  expect(session).toMatchObject({ source: 'tab', speed_ratio: 1 });
  // Two one-bar count-ins at 120 BPM would add four seconds.
  expectAbout(session!.duration_seconds, first + second);
  // Never a loop's session, and no "Practice logged" line for a whole song.
  expect(await sessionsOf(user)).toEqual([]);
  await expect(sessionLogged(page)).toHaveCount(0);
  // The song was played at the session's start.
  await expect
    .poll(async () => Date.parse((await lastPlayedOf(user))['Groove 120'] ?? ''))
    .toBe(Date.parse(session!.started_at));
  expect((await lastPlayedOf(user))['Waltz 3-4']).toBeNull();

  // The overview sums the sitting up as the whole song's.
  await backTo(page, 'Groove 120').click();
  const summary = visitSummary(page);
  await expect(summary).toBeVisible();
  await expect(summary.getByRole('listitem')).toHaveText([/^Played through · [5-9] s$/]);
  await expect(summary).toContainText('Streak: 1 day');

  // And the Songs list has it as started, above the one that isn't, also from the server's rows.
  await navLink(page, 'Songs').click();
  await expect(headings).toHaveText(['Started', 'Not started yet']);
  await expect.poll(() => songTitles(page)).toEqual(['Groove 120', 'Waltz 3-4']);
  await page.reload();
  await expect.poll(() => songTitles(page)).toEqual(['Groove 120', 'Waltz 3-4']);
});

test('moving between a loop and the whole song while playing logs each under its own kind; “Show whole song” counts to the loop @one-size', async ({
  page,
  user,
}) => {
  test.setTimeout(120_000);
  await shortSessions(page, 2);
  await openFixture(page, user, 'groove-120', 'Groove 120');
  await saveNewLoop(page, { name: 'Verse', firstBar: 5, lastBar: 6 });

  // The loop, then Exit loop with the song playing on: the loop's session ends there.
  await playOn(page, 3_000);
  await exitLoop(page);
  await sessionCount(user).toBe(1);
  expect(await songSessionsOf(user)).toEqual([]);
  // The whole song's starts where the loop's ended.
  await page.waitForTimeout(3_000);
  await playButton(page).click();
  await expect(playButton(page)).toHaveText('Play');
  await songSessionCount(user).toBe(1);
  const [loopSession] = await sessionsOf(user);
  const [songSession] = await songSessionsOf(user);
  expect(loopSession!.loop_id).toBe((await loopsOf(user))[0]!.id);
  expect(songSession).toMatchObject({ source: 'tab' });
  expect(songSession!.duration_seconds).toBeGreaterThanOrEqual(2);
  expect(songSession!.duration_seconds).toBeLessThanOrEqual(5);
  expect(Date.parse(songSession!.started_at)).toBeGreaterThanOrEqual(
    Date.parse(loopSession!.started_at) + (loopSession!.duration_seconds - 1) * 1000,
  );

  // And the reverse: the whole song playing, then "Play loop".
  await playOn(page, 3_000);
  await openLoopPanel(page);
  await playLoopButton(page, 'Verse').click();
  await songSessionCount(user).toBe(2);
  await playFor(page, 3_000);
  await sessionCount(user).toBe(2);

  // Back on the song: one line per kind, a loop's and the whole song's, each added up.
  await backTo(page, 'Groove 120').click();
  await expect(visitSummary(page).getByRole('listitem')).toHaveText([
    /^Verse: \d+ s, 100%$/,
    /^Played through · \d+ s$/,
  ]);

  // On a loop's practice screen, "Show whole song" is still the loop's time.
  await openPractice(page, 'Verse');
  await page.getByRole('button', { name: 'Show whole song' }).click();
  await playButton(page).click();
  await playFor(page, 3_000);
  await sessionCount(user).toBe(3);
  await page.waitForTimeout(1_500);
  expect(await songSessionsOf(user)).toHaveLength(2);
});

test.describe('a recording in the app', () => {
  test('a video played along to is logged by its source and rate; pausing or switching source ends it; a hidden page doesn’t, and the tab’s does @one-size', async ({
    page,
    context,
    user,
  }) => {
    test.setTimeout(150_000);
    await shortSessions(page, 2);
    await recordSentSessions(page, 'song_sessions');
    await stubServices(context);
    await openNewSongOverview(page, user);
    await saveRecordings(page, 'Groove 120', { Original: WATCH_URL, Drumless: DRUMLESS_URL });
    await recordingLink(page, 'Original').click();
    await expect(recordingFrame(page)).toHaveAttribute('src', EMBED_URL);
    await expect(viewport(page).locator('svg').first()).toBeVisible({ timeout: 20_000 });
    const video = videoStub(page);

    // Played at half speed, then paused on YouTube's own control.
    await video.tapPlay();
    await video.setRate(0.5);
    const started = Date.now();
    await page.waitForTimeout(3_000);
    await video.pause();
    const playedMs = Date.now() - started;
    await songSessionCount(user).toBe(1);
    const [first] = await songSessionsOf(user);
    expect(first).toMatchObject({ source: 'original', speed_ratio: 0.5 });
    expectAbout(first!.duration_seconds, playedMs);
    expect(await sessionsOf(user)).toEqual([]);
    await expect(sessionLogged(page)).toHaveCount(0);

    // Played on with the page hidden (a laptop's tab in the background): still practice.
    await video.setRate(1);
    await video.play();
    const resumed = Date.now();
    await page.waitForTimeout(1_500);
    await setPageVisibility(page, 'hidden');
    await page.waitForTimeout(4_000);
    // Hiding logged nothing: the video plays on.
    expect(await songSessionsOf(user)).toHaveLength(1);
    await video.pause();
    const hiddenMs = Date.now() - resumed;
    await songSessionCount(user, { timeout: 10_000 }).toBe(2);
    const hidden = (await songSessionsOf(user)).find((session) => session.id !== first!.id)!;
    expect(hidden).toMatchObject({ source: 'original', speed_ratio: 1 });
    // The hidden time is in it.
    expectAbout(hidden.duration_seconds, hiddenMs);
    // Ended while hidden, so sent to outlive the page.
    expect((await sentSessions(page)).at(-1)).toEqual({ id: hidden.id, keepalive: true });
    await setPageVisibility(page, 'visible');

    // Switching to Drumless while the Original plays ends the Original's session.
    await video.play();
    await page.waitForTimeout(3_000);
    await sourceOption(page, 'Drumless').click();
    await expect(page).toHaveURL(/\?source=drumless$/);
    await songSessionCount(user).toBe(3);
    expect((await songSessionsOf(user)).at(-1)).toMatchObject({ source: 'original' });
    // The Drumless one is its own.
    await expect(recordingFrame(page)).toHaveAttribute('src', /aBcDeFgHiJk/);
    await videoStub(page).tapPlay();
    await page.waitForTimeout(3_000);
    // Switching to the tab ends it too, and the tab under it never counted meanwhile.
    await sourceOption(page, 'Tab').click();
    await expect(page).toHaveURL(/\/play$/);
    await songSessionCount(user).toBe(4);
    expect((await songSessionsOf(user)).map((session) => session.source)).toEqual([
      'original',
      'original',
      'original',
      'drumless',
    ]);

    // The tab's whole song keeps the hidden-page rule: hiding stops its time and logs it.
    await expect(playButton(page)).toBeEnabled({ timeout: 20_000 });
    await playOn(page, 3_500);
    await setPageVisibility(page, 'hidden');
    await songSessionCount(user, { timeout: 10_000 }).toBe(5);
    const tab = (await songSessionsOf(user)).find((session) => session.source === 'tab')!;
    expect(tab.duration_seconds).toBeGreaterThanOrEqual(3);
    expect(tab.duration_seconds).toBeLessThanOrEqual(6);
    expect((await sentSessions(page)).at(-1)).toEqual({ id: tab.id, keepalive: true });
    // Five seconds in the pocket, still "playing": none of it counts.
    await page.waitForTimeout(5_000);
    await expect(playButton(page)).toHaveText('Pause');
    expect(await songSessionsOf(user)).toHaveLength(5);
    await setPageVisibility(page, 'visible');
    const backMs = await playFor(page, 3_000);
    await songSessionCount(user, { timeout: 10_000 }).toBe(6);
    const sessions = await songSessionsOf(user);
    expectAbout(sessions.at(-1)!.duration_seconds, backMs);

    // Back on the song: a line per source, in the order first played.
    await backTo(page, 'Groove 120').click();
    await expect(visitSummary(page).getByRole('listitem')).toHaveText([
      /^Original · \d+ s$/,
      /^Drumless · \d+ s$/,
      /^Played through · \d+ s$/,
    ]);
  });
});
