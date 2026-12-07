/// <reference lib="dom" />
// Unit 23: free practice. The metronome with no song, on its own page: it
// sounds from the nav in two taps, its BPM and meter change live, and its time
// is logged like any other practice (free_sessions), with the page hidden too.
// The click's score is never shown, so these specs are also what proves that
// alphaTab plays a score whose element nobody can see.
import { expect, signIn, test } from './auth';
import {
  beatMarks,
  bpm,
  chooseMeter,
  FREE_PRACTICE_PATH,
  idlePausedLine,
  metronome,
  openFreePractice,
  pageOverflow,
  recordBeats,
  recordedBeats,
  shortIdleStop,
  shownBeat,
  tapButton,
  tempoStep,
  todayLine,
} from './freePracticePage';
import { playButton, recordedStatuses, recordStatuses } from './playerPage';
import {
  freeSessionCount,
  freeSessionsOf,
  navLink,
  recordSentSessions,
  sentSessions,
  sessionsOf,
  setPageVisibility,
  shortSessions,
  songSessionsOf,
} from './practicePage';

test('from the nav, Play sounds a click at 120 in 4/4 and the page is one screen', async ({
  page,
  user,
}) => {
  await signIn(page, user, '/');
  // A new user has a way to sound before any upload.
  await expect(page.getByRole('link', { name: 'Or start with free practice' })).toBeVisible();
  await navLink(page, 'Free practice').click();
  await expect(page).toHaveURL(new RegExp(`${FREE_PRACTICE_PATH}$`));
  await expect(navLink(page, 'Free practice')).toHaveAttribute('aria-current', 'page');

  await expect(bpm(page)).toHaveText('120');
  await expect(metronome(page).getByRole('radio', { name: '4/4', exact: true })).toBeChecked();
  await expect(beatMarks(page)).toHaveCount(4);
  await expect(playButton(page)).toBeEnabled({ timeout: 30_000 });
  expect(await shownBeat(page)).toBeNull();

  // Nothing to scroll, before or while it plays.
  expect(await pageOverflow(page)).toEqual({ down: 0, across: 0 });

  await recordBeats(page);
  await playButton(page).click();
  await expect(playButton(page)).toHaveText('Pause');
  // At 120 a bar of four is two seconds: every beat of it comes up, in order, from beat one,
  // and the bar comes round again.
  const beatsSoFar = async () => (await recordedBeats(page)).filter((beat) => beat !== '');
  await expect
    .poll(async () => (await beatsSoFar()).length, { timeout: 10_000 })
    .toBeGreaterThan(4);
  const beats = await beatsSoFar();
  expect(beats.slice(0, 5)).toEqual(['1', '2', '3', '4', '1']);
  expect(await pageOverflow(page)).toEqual({ down: 0, across: 0 });

  await playButton(page).click();
  await expect(playButton(page)).toHaveText('Play');
  expect(await shownBeat(page)).toBeNull();
});

test('the BPM and the meter change live, and the session is logged at the ones most played', async ({
  page,
  user,
}) => {
  await shortSessions(page, 4);
  await openFreePractice(page, user);
  await recordStatuses(page);

  // Set before Play: this is what most of the session is played at.
  await tempoStep(page, 'Slower by 5 BPM').click();
  await tempoStep(page, 'Slower by 1 BPM').click();
  await expect(bpm(page)).toHaveText('114');
  await chooseMeter(page, '3/4');
  await expect(beatMarks(page)).toHaveCount(3);

  await playButton(page).click();
  await expect(playButton(page)).toHaveText('Pause');
  await page.waitForTimeout(5000);

  // A last try faster, in another meter: neither stops the click.
  await tempoStep(page, 'Faster by 5 BPM').click();
  await tempoStep(page, 'Faster by 5 BPM').click();
  await expect(bpm(page)).toHaveText('124');
  await chooseMeter(page, '7/8');
  await expect(beatMarks(page)).toHaveCount(7);
  await recordBeats(page);
  await expect.poll(() => recordedBeats(page), { timeout: 10_000 }).toContain('7');
  await page.waitForTimeout(500);
  expect(await recordedStatuses(page)).toEqual(['ready', 'playing']);

  await playButton(page).click();
  await expect(playButton(page)).toHaveText('Play');

  await freeSessionCount(user).toBe(1);
  const [session] = await freeSessionsOf(user);
  expect(session).toMatchObject({ bpm: 114, beats_per_bar: 3, beat_unit: 4 });
  expect(session!.duration_seconds).toBeGreaterThanOrEqual(5);
  expect(session!.duration_seconds).toBeLessThan(20);
  // Free practice is no loop's and no song's.
  expect(await sessionsOf(user)).toEqual([]);
  expect(await songSessionsOf(user)).toEqual([]);

  await expect(todayLine(page)).toHaveText('Today: <1 min of free practice');

  // Where it was left: the page opens at the session's BPM and meter, on this device or another.
  await page.reload();
  await expect(bpm(page)).toHaveText('114');
  await expect(metronome(page).getByRole('radio', { name: '3/4', exact: true })).toBeChecked();
  await expect(todayLine(page)).toHaveText('Today: <1 min of free practice');
});

test('a short go logs nothing, and tapping sets the tempo', async ({ page, user }) => {
  await openFreePractice(page, user);

  // Four taps half a second apart: 120 a minute, whatever it was set to.
  await tempoStep(page, 'Faster by 5 BPM').click();
  await expect(bpm(page)).toHaveText('125');
  for (let tap = 0; tap < 4; tap++) {
    await tapButton(page).click();
    if (tap < 3) await page.waitForTimeout(500);
  }
  const tapped = Number(await bpm(page).textContent());
  expect(tapped).toBeGreaterThan(105);
  expect(tapped).toBeLessThan(125);

  // Three seconds is under the 30 a session needs.
  await playButton(page).click();
  await expect(playButton(page)).toHaveText('Pause');
  await page.waitForTimeout(3000);
  await playButton(page).click();
  await expect(playButton(page)).toHaveText('Play');
  await page.waitForTimeout(1500);
  expect(await freeSessionsOf(user)).toEqual([]);
  await expect(todayLine(page)).toHaveText('');
});

test('time counts with the page hidden while the click sounds, and the session then goes with keepalive', async ({
  page,
  user,
}) => {
  await shortSessions(page, 3);
  await recordSentSessions(page, 'free_sessions');
  await openFreePractice(page, user);
  await recordStatuses(page);

  await playButton(page).click();
  await expect(playButton(page)).toHaveText('Pause');
  await page.waitForTimeout(1500);

  // Another window comes to the front: nothing is logged, and the click plays on.
  await setPageVisibility(page, 'hidden');
  await page.waitForTimeout(3000);
  expect(await sentSessions(page)).toEqual([]);
  expect(await recordedStatuses(page)).toEqual(['ready', 'playing']);

  // Paused from the keyboard while still hidden: the whole stretch is one session.
  await page.keyboard.press('Space');
  await expect(playButton(page)).toHaveText('Play');
  await freeSessionCount(user).toBe(1);
  const [session] = await freeSessionsOf(user);
  expect(session!.duration_seconds).toBeGreaterThanOrEqual(4);
  expect(await sentSessions(page)).toEqual([{ id: session!.id, keepalive: true }]);
});

test('left running with nothing pressed, it pauses itself, says so, and the session ends there', async ({
  page,
  user,
}) => {
  await shortSessions(page, 2);
  await shortIdleStop(page, 4000);
  await openFreePractice(page, user);

  await playButton(page).click();
  await expect(playButton(page)).toHaveText('Pause');
  await expect(idlePausedLine(page)).toHaveText('');

  // A press while it plays starts the wait again: two seconds in, four more from here.
  await page.waitForTimeout(2000);
  await tempoStep(page, 'Faster by 1 BPM').click();
  await page.waitForTimeout(2500);
  await expect(playButton(page)).toHaveText('Pause');

  await expect(playButton(page)).toHaveText('Play', { timeout: 10_000 });
  await expect(idlePausedLine(page)).toHaveText('Paused after an hour. Press Play to carry on.');
  await freeSessionCount(user).toBe(1);
  const [session] = await freeSessionsOf(user);
  // Two seconds, then the four of the idle stop.
  expect(session!.duration_seconds).toBeGreaterThanOrEqual(5);
  expect(session!.duration_seconds).toBeLessThanOrEqual(8);

  // Play carries on, and the line goes.
  await playButton(page).click();
  await expect(playButton(page)).toHaveText('Pause');
  await expect(idlePausedLine(page)).toHaveText('');
});

test('the page fits a phone on its side without scrolling', async ({ page, user }, testInfo) => {
  test.skip(testInfo.project.name !== 'phone', 'A phone turned on its side.');
  await page.setViewportSize({ width: 844, height: 390 });
  await openFreePractice(page, user);
  expect(await pageOverflow(page)).toEqual({ down: 0, across: 0 });
  await playButton(page).click();
  await expect(playButton(page)).toHaveText('Pause');
  expect(await pageOverflow(page)).toEqual({ down: 0, across: 0 });
});
