/// <reference lib="dom" />
// Unit 23: free practice. The metronome with no song, on its own page: it
// sounds from the nav in two taps, its BPM and meter change live, and its time
// is logged like any other practice (free_sessions), with the page hidden too.
// The click's score is never shown, so these specs are also what proves that
// alphaTab plays a score whose element nobody can see.
import { expect, signIn, test } from './auth';
import {
  beatGapsMs,
  beatMarks,
  bpm,
  chooseMeter,
  FREE_PRACTICE_PATH,
  idlePausedLine,
  metronome,
  openFreePractice,
  pageOverflow,
  recordBeats,
  recordBeatTimes,
  recordedBeats,
  recordSynthCommands,
  shortIdleStop,
  shownBeat,
  synthCommands,
  tapButton,
  tempoStep,
  todayLine,
  typeBpm,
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

// From 23 Test. The specs above shorten the 30 seconds a session needs; this one doesn't.
test('a real minute at the real 30-second minimum: 20 seconds logs nothing until it is added to, then it is one row', async ({
  page,
  user,
}) => {
  test.setTimeout(180_000);
  await recordSentSessions(page, 'free_sessions');
  await openFreePractice(page, user);
  await tempoStep(page, 'Slower by 1 BPM').click();
  await expect(bpm(page)).toHaveText('119');
  await chooseMeter(page, '5/4');

  const firstPress = Date.now();
  await playButton(page).click();
  await expect(playButton(page)).toHaveText('Pause');
  await page.waitForTimeout(20_000);
  await playButton(page).click();
  await expect(playButton(page)).toHaveText('Play');
  // Under the 30 seconds: nothing is sent, nothing is stored, nothing is claimed.
  await page.waitForTimeout(3_000);
  expect(await sentSessions(page)).toEqual([]);
  expect(await freeSessionsOf(user)).toEqual([]);
  await expect(todayLine(page)).toHaveText('');

  // Added to: 41 more seconds make a minute, though neither go was one.
  await playButton(page).click();
  await expect(playButton(page)).toHaveText('Pause');
  await page.waitForTimeout(41_000);
  await playButton(page).click();
  await expect(playButton(page)).toHaveText('Play');

  await freeSessionCount(user).toBe(1);
  const [session] = await freeSessionsOf(user);
  expect(session).toMatchObject({ bpm: 119, beats_per_bar: 5, beat_unit: 4 });
  // 61 seconds of sound; the three seconds paused between the goes are not in it.
  expect(session!.duration_seconds).toBeGreaterThanOrEqual(60);
  expect(session!.duration_seconds).toBeLessThanOrEqual(63);
  // It began when the first go did, not the second.
  expect(Math.abs(Date.parse(session!.started_at) - firstPress)).toBeLessThan(5_000);
  expect(await sentSessions(page)).toEqual([{ id: session!.id, keepalive: false }]);
  await expect(todayLine(page)).toHaveText('Today: 1 min of free practice');
  expect(await sessionsOf(user)).toEqual([]);
  expect(await songSessionsOf(user)).toEqual([]);
});

test('typed to its ends the click really goes there: four beats a second at 240, one every two seconds at 30', async ({
  page,
  user,
}) => {
  await openFreePractice(page, user);
  await recordStatuses(page);

  // Past the end goes to the end.
  await typeBpm(page, '999');
  await expect(bpm(page)).toHaveText('240');
  await playButton(page).click();
  await expect(playButton(page)).toHaveText('Pause');
  await recordBeatTimes(page);
  await expect
    .poll(async () => (await beatGapsMs(page)).length, { timeout: 15_000 })
    .toBeGreaterThan(9);
  // The first gap is from whenever the recording began; the rest are whole beats.
  const fast = (await beatGapsMs(page)).slice(1);
  const meanFast = fast.reduce((sum, gap) => sum + gap, 0) / fast.length;
  expect(Math.abs(meanFast - 250)).toBeLessThan(40);

  // Typed while it plays: live, with no stop.
  await typeBpm(page, '30');
  await expect(bpm(page)).toHaveText('30');
  await recordBeatTimes(page);
  await expect
    .poll(async () => (await beatGapsMs(page)).length, { timeout: 20_000 })
    .toBeGreaterThan(1);
  const slow = (await beatGapsMs(page)).slice(1);
  expect(Math.abs(slow[0]! - 2000)).toBeLessThan(200);
  expect(await recordedStatuses(page)).toEqual(['ready', 'playing']);

  await typeBpm(page, '5');
  await expect(bpm(page)).toHaveText('30');
  await playButton(page).click();
  await expect(playButton(page)).toHaveText('Play');
});

test('a metronome sound changed mid-click reaches the synth and carries on: no stop is seen, the beats keep coming, the session is one', async ({
  page,
  user,
}) => {
  await shortSessions(page, 4);
  await recordSentSessions(page, 'free_sessions');
  await recordSynthCommands(page);
  await openFreePractice(page, user);
  await recordStatuses(page);
  const loads = async () =>
    (await synthCommands(page)).filter((command) => command === 'alphaSynth.loadMidi').length;
  // The recorder works: the click score's own MIDI went to the synth as the page opened.
  const loadsAtOpen = await loads();
  expect(loadsAtOpen).toBeGreaterThan(0);

  await playButton(page).click();
  await expect(playButton(page)).toHaveText('Pause');
  await recordBeats(page);
  await expect.poll(() => recordedBeats(page), { timeout: 10_000 }).toContain('3');
  await page.waitForTimeout(1500);

  // Another sound for the beats, another for beat one, and two clicks a beat: each a new MIDI.
  await metronome(page).getByText('Metronome sounds').click();
  await metronome(page).getByLabel('Metronome sound').selectOption('cowbell');
  await expect.poll(loads, { timeout: 10_000 }).toBe(loadsAtOpen + 1);
  await metronome(page).getByLabel('Beat one').selectOption('claves');
  await expect.poll(loads, { timeout: 10_000 }).toBe(loadsAtOpen + 2);
  await expect(metronome(page).getByText('Metronome sounds')).toContainText('Cowbell');

  // The synth was told to play again after the last new MIDI, and the beats come round again.
  await expect
    .poll(async () => {
      const commands = await synthCommands(page);
      return commands
        .slice(commands.lastIndexOf('alphaSynth.loadMidi'))
        .some((command) => /^alphaSynth\.play/.test(command));
    })
    .toBe(true);
  const beatsBefore = (await recordedBeats(page)).length;
  await expect
    .poll(async () => (await recordedBeats(page)).length, { timeout: 10_000 })
    .toBeGreaterThan(beatsBefore + 4);
  await page.waitForTimeout(1500);
  // None of it was a stop the page or the tracker saw.
  expect(await recordedStatuses(page)).toEqual(['ready', 'playing']);
  expect(await sentSessions(page)).toEqual([]);
  await expect(playButton(page)).toHaveText('Pause');

  await playButton(page).click();
  await expect(playButton(page)).toHaveText('Play');
  await freeSessionCount(user).toBe(1);
  const [session] = await freeSessionsOf(user);
  // All of it, the stretch before the change included, in the one row.
  expect(session!.duration_seconds).toBeGreaterThanOrEqual(5);
  expect(await sentSessions(page)).toEqual([{ id: session!.id, keepalive: false }]);
});

test('with the volume at 0 the click runs unheard and nothing is recorded; raised, the time counts from there', async ({
  page,
  user,
}) => {
  await shortSessions(page, 2);
  await recordSentSessions(page, 'free_sessions');
  await openFreePractice(page, user);
  const volume = metronome(page).getByRole('slider', { name: 'Metronome volume' });

  await volume.fill('0');
  await playButton(page).click();
  await expect(playButton(page)).toHaveText('Pause');
  await page.waitForTimeout(5_000);
  await playButton(page).click();
  await expect(playButton(page)).toHaveText('Play');
  await page.waitForTimeout(1_500);
  expect(await sentSessions(page)).toEqual([]);
  expect(await freeSessionsOf(user)).toEqual([]);
  await expect(todayLine(page)).toHaveText('');

  // Heard again: three seconds of it are a session, and the silent five are not in it.
  await volume.fill('60');
  await playButton(page).click();
  await expect(playButton(page)).toHaveText('Pause');
  await page.waitForTimeout(3_000);
  await playButton(page).click();
  await expect(playButton(page)).toHaveText('Play');
  await freeSessionCount(user).toBe(1);
  const [session] = await freeSessionsOf(user);
  expect(session!.duration_seconds).toBeGreaterThanOrEqual(2);
  expect(session!.duration_seconds).toBeLessThanOrEqual(5);
});

// 23 QA issue 1. A closed lid: the clock is half an hour on and nothing ran in between
// (`page.clock.setSystemTime` moves the clock and runs no timer). The player still says it
// plays, and before the fix every one of those minutes was logged.
test('a machine asleep with the click on is not practice: five seconds of click and half an hour asleep is a session of seconds', async ({
  page,
  user,
}) => {
  await shortSessions(page, 2);
  await page.clock.install();
  await openFreePractice(page, user);

  await playButton(page).click();
  await expect(playButton(page)).toHaveText('Pause');
  const started = Date.now();
  await expect.poll(() => shownBeat(page), { timeout: 10_000 }).not.toBeNull();
  await page.waitForTimeout(5_000);
  const heardMs = Date.now() - started;

  const asleepMs = 30 * 60 * 1000;
  const before = await page.evaluate(() => Date.now());
  await page.clock.setSystemTime(before + asleepMs);
  // The page's clock really is half an hour on: without that the test proves nothing.
  expect(await page.evaluate(() => Date.now())).toBeGreaterThanOrEqual(before + asleepMs);
  await playButton(page).click();
  await expect(playButton(page)).toHaveText('Play');

  await freeSessionCount(user).toBe(1);
  const [session] = await freeSessionsOf(user);
  // What was heard, give or take the press: nowhere near the 1,806 seconds of the clock.
  expect(session!.duration_seconds).toBeGreaterThanOrEqual(3);
  expect(session!.duration_seconds).toBeLessThanOrEqual(Math.ceil(heardMs / 1000) + 3);
  await expect(todayLine(page)).toHaveText('Today: <1 min of free practice');
});

test('awake again with the click still going, the session carries on: one row with both stretches and none of the sleep', async ({
  page,
  user,
}) => {
  await shortSessions(page, 2);
  await recordSentSessions(page, 'free_sessions');
  await page.clock.install();
  await openFreePractice(page, user);

  await playButton(page).click();
  await expect(playButton(page)).toHaveText('Pause');
  const started = Date.now();
  await expect.poll(() => shownBeat(page), { timeout: 10_000 }).not.toBeNull();
  await page.waitForTimeout(4_000);
  const before = await page.evaluate(() => Date.now());
  await page.clock.setSystemTime(before + 30 * 60 * 1000);
  // The click sounds on, the beats come up, and nothing was sent for the gap.
  await recordBeats(page);
  await expect
    .poll(async () => (await recordedBeats(page)).length, { timeout: 10_000 })
    .toBeGreaterThan(3);
  await page.waitForTimeout(3_000);
  expect(await sentSessions(page)).toEqual([]);
  await playButton(page).click();
  await expect(playButton(page)).toHaveText('Play');
  const awakeMs = Date.now() - started;

  await freeSessionCount(user).toBe(1);
  expect(await sentSessions(page)).toHaveLength(1);
  const [session] = await freeSessionsOf(user);
  expect(session!.duration_seconds).toBeGreaterThanOrEqual(7);
  expect(session!.duration_seconds).toBeLessThanOrEqual(Math.ceil(awakeMs / 1000) + 2);
  // It began when the click first sounded, before the sleep: one session, not a new one after it.
  expect(Date.parse(session!.started_at)).toBeLessThan(before);
});

// The other side of the same guard: a background tab is not asleep. A browser throttles a
// hidden page's timers (to once a second, then once a minute), and the proof that the
// click sounds must not hang on one. Playwright can't hide a page, so the page's own
// timers are held back here for longer than the tracker's tolerance for a silence.
test('with every timer of the page held back for eight seconds the click still proves it sounds, and all of it counts', async ({
  page,
  user,
}) => {
  await shortSessions(page, 2);
  await page.addInitScript(() => {
    const realSetTimeout = window.setTimeout.bind(window);
    const realClearTimeout = window.clearTimeout.bind(window);
    const realSetInterval = window.setInterval.bind(window);
    const waiting: { id: number; run: () => void }[] = [];
    const cancelled = new Set<number>();
    const state = { holding: false, held: 0 };
    type Callback = (...args: unknown[]) => void;
    window.setTimeout = ((callback: Callback, ms?: number, ...args: unknown[]) => {
      const id = realSetTimeout(() => {
        const run = () => {
          if (!cancelled.has(id)) callback(...args);
        };
        if (!state.holding) return run();
        state.held += 1;
        waiting.push({ id, run });
      }, ms);
      return id;
    }) as typeof window.setTimeout;
    window.clearTimeout = ((id?: number) => {
      if (id !== undefined) cancelled.add(id);
      realClearTimeout(id);
    }) as typeof window.clearTimeout;
    window.setInterval = ((callback: Callback, ms?: number, ...args: unknown[]) =>
      realSetInterval(() => {
        // A tick that falls in the hold is lost, as a throttled interval's are.
        if (state.holding) state.held += 1;
        else callback(...args);
      }, ms)) as typeof window.setInterval;
    (window as unknown as { __timers: unknown }).__timers = {
      hold: () => {
        state.holding = true;
      },
      release: () => {
        state.holding = false;
        for (const { run } of waiting.splice(0)) run();
      },
      held: () => state.held,
    };
  });
  interface Timers {
    hold: () => void;
    release: () => void;
    held: () => number;
  }
  await openFreePractice(page, user);

  await playButton(page).click();
  await expect(playButton(page)).toHaveText('Pause');
  await expect.poll(() => shownBeat(page), { timeout: 10_000 }).not.toBeNull();
  const started = Date.now();
  await page.evaluate(() => {
    const timers = (window as unknown as { __timers: Timers }).__timers;
    // A timer of the test's own, due inside the hold: it must not run until the release.
    (window as unknown as { __probeRan: boolean }).__probeRan = false;
    window.setTimeout(() => {
      (window as unknown as { __probeRan: boolean }).__probeRan = true;
    }, 500);
    timers.hold();
  });
  await recordBeats(page);
  // Longer than the five seconds of silence the tracker takes for a gap.
  await page.waitForTimeout(8_000);
  // The hold held, and the click's beats kept coming up all the same.
  expect(await page.evaluate(() => (window as unknown as { __probeRan: boolean }).__probeRan)).toBe(
    false,
  );
  expect(
    await page.evaluate(() => (window as unknown as { __timers: Timers }).__timers.held()),
  ).toBeGreaterThan(0);
  expect((await recordedBeats(page)).length).toBeGreaterThan(8);
  await page.evaluate(() => (window as unknown as { __timers: Timers }).__timers.release());
  expect(await page.evaluate(() => (window as unknown as { __probeRan: boolean }).__probeRan)).toBe(
    true,
  );

  await playButton(page).click();
  await expect(playButton(page)).toHaveText('Play');
  const playedMs = Date.now() - started;

  await freeSessionCount(user).toBe(1);
  const [session] = await freeSessionsOf(user);
  // All of it: had the proof hung on a timer, the eight held seconds would be missing.
  expect(session!.duration_seconds).toBeGreaterThanOrEqual(8);
  expect(Math.abs(session!.duration_seconds - playedMs / 1000)).toBeLessThanOrEqual(2);
});
