/// <reference lib="dom" />
import type { BrowserContext, Page } from '@playwright/test';
import { expect, signIn, test } from './auth';
import {
  chooseLoopAction,
  commit,
  playLoopButton,
  loopItem,
  loopPanel,
  loopPercentField,
  newLoopButton,
  openLoopPanel,
  saveLoopButton,
  saveNewLoop,
} from './loopsPage';
import { persistedCacheHolds } from './deviceCache';
import { backing, DRILLS_PATH, drillReady, drillRows, PARADIDDLE } from './drillsPage';
import { chooseSongAction } from './libraryPage';
import {
  bpm,
  chooseMeter,
  FREE_CONTROLS,
  FREE_PRACTICE_PATH,
  only,
  openFreePractice,
  pageOverflow,
  placedParts,
  recordBeats,
  recordedBeats,
  tempoStep,
  todayLine,
  todayLineFor,
} from './freePracticePage';
import { openFixture, openSongOverview, playButton, visibleBottom } from './playerPage';
import {
  backTo,
  freeSessionCount,
  freeSessionsOf,
  loopsOf,
  navLink,
  openPractice,
  overviewItem,
  playFor,
  sessionCount,
  sessionsOf,
  shortSessions,
  songSessionCount,
  songSessionsOf,
} from './practicePage';

// Unit 11: PWA and offline. The service worker is blocked for every other spec
// (playwright.config.ts); these need it.
test.use({ serviceWorkers: 'allow' });

/** Waits until the service worker has installed (precached the app) and is active. */
async function serviceWorkerReady(page: Page): Promise<void> {
  await page.evaluate(async () => {
    await navigator.serviceWorker.ready;
  });
}

/** Entries in the device's outbox: writes not yet confirmed by the server. */
function outboxCount(page: Page): Promise<number> {
  return page.evaluate(
    () =>
      new Promise<number>((resolve) => {
        const open = indexedDB.open('drum-practice-pal');
        open.onsuccess = () => {
          const count = open.result.transaction('outbox').objectStore('outbox').count();
          count.onsuccess = () => resolve(count.result);
        };
      }),
  );
}

const banner = (page: Page) => page.getByTestId('app-banner');

/** How many rows the app's IndexedDB stores hold, and the text of the cache kept for offline. */
function deviceData(page: Page) {
  return page.evaluate(
    () =>
      new Promise<{ songFiles: number; outbox: number; queryCache: string }>((resolve, reject) => {
        const open = indexedDB.open('drum-practice-pal');
        open.onerror = () => reject(new Error('IndexedDB would not open'));
        open.onsuccess = () => {
          const tx = open.result.transaction(['songFiles', 'outbox', 'queryCache']);
          const result = { songFiles: -1, outbox: -1, queryCache: '' };
          const songFiles = tx.objectStore('songFiles').count();
          songFiles.onsuccess = () => (result.songFiles = songFiles.result);
          const outbox = tx.objectStore('outbox').count();
          outbox.onsuccess = () => (result.outbox = outbox.result);
          const cache = tx.objectStore('queryCache').get('query-cache');
          cache.onsuccess = () =>
            (result.queryCache = (cache.result as { value?: string } | undefined)?.value ?? '');
          tx.oncomplete = () => resolve(result);
          tx.onerror = () => reject(new Error('IndexedDB read failed'));
        };
      }),
  );
}

/**
 * Every loop write the browser is asked to send while the context is offline, from the
 * page or its service worker. Offline, the app must not even try: a queued edit waits for
 * the connection. Switch the connection with `goingOffline` / `goingOnline`, not
 * `context.setOffline`, so the record knows which requests were sent offline.
 */
function recordLoopWritesWhileOffline(context: BrowserContext) {
  return recordWritesWhileOffline(context, 'PATCH', '/rest/v1/loops');
}

/** The same for free practice's sessions (Unit 23): an insert, by supabase-js or with keepalive. */
function recordFreeSessionWritesWhileOffline(context: BrowserContext) {
  return recordWritesWhileOffline(context, 'POST', '/rest/v1/free_sessions');
}

function recordWritesWhileOffline(context: BrowserContext, method: string, path: string) {
  let offline = false;
  const sent: string[] = [];
  context.on('request', (request) => {
    if (offline && request.method() === method && request.url().includes(path)) {
      sent.push(request.url());
    }
  });
  return {
    sent,
    goingOffline: async () => {
      await context.setOffline(true);
      offline = true;
    },
    goingOnline: async () => {
      offline = false;
      await context.setOffline(false);
    },
  };
}

/** The Sign out button in the page's main content (the sidebar has its own). */
const settingsSignOut = (page: Page) =>
  page.getByRole('main').getByRole('button', { name: 'Sign out', exact: true });

test('offline, a song opened before plays its loops, and the practice syncs once with no duplicates @one-size', async ({
  page,
  context,
  user,
}) => {
  test.setTimeout(120_000);
  await shortSessions(page, 2);
  await openFixture(page, user, 'groove-120', 'Groove 120');
  await saveNewLoop(page, { name: 'Verse', firstBar: 5, lastBar: 6 });
  await serviceWorkerReady(page);
  await persistedCacheHolds(page, 'Verse');

  await context.setOffline(true);
  await page.reload();
  await expect(page.getByRole('heading', { level: 1, name: 'Groove 120' })).toBeVisible();
  await expect(banner(page)).toContainText("You're offline.");
  // Score, alphaTab's worker and the soundfont all came from the device.
  await expect(playButton(page)).toBeEnabled({ timeout: 20_000 });

  // Practise the loop and save a speed, all offline.
  await openLoopPanel(page);
  await playLoopButton(page, 'Verse').click();
  await playFor(page, 3_000);
  await expect(page.getByTestId('session-waiting')).toContainText('saved on this device');
  await openLoopPanel(page);
  await commit(loopPercentField(page), '80');
  await expect(loopPanel(page).getByTestId('loop-speed-queued')).toBeVisible();
  await expect.poll(() => outboxCount(page)).toBe(2);
  await sessionCount(user).toBe(0);

  // Closed and opened again before the connection is back: the device kept both.
  await page.reload();
  await expect(page.getByRole('heading', { level: 1, name: 'Groove 120' })).toBeVisible();
  await expect.poll(() => outboxCount(page)).toBe(2);

  await context.setOffline(false);
  await sessionCount(user).toBe(1);
  await expect.poll(async () => (await loopsOf(user))[0]?.speed_ratio).toBe(0.8);
  await expect.poll(() => outboxCount(page)).toBe(0);
  // Its words go; on a screen with a score its box stays, empty, so the score doesn't move
  // (20 batch 3, 20.7a).
  await expect(banner(page)).not.toContainText("You're offline.");
  await expect(banner(page).getByRole('status')).toHaveCount(0);

  // Opened again online: nothing is sent twice.
  await page.reload();
  await expect(playButton(page)).toBeEnabled({ timeout: 20_000 });
  await page.waitForTimeout(2_000);
  const sessions = await sessionsOf(user);
  expect(sessions).toHaveLength(1);
  expect(sessions[0]).toMatchObject({ speed_ratio: 1 });
});

test('offline, the tab’s whole song is kept on the device and reaches the server once, also after the page was closed offline @one-size', async ({
  page,
  context,
  user,
}) => {
  test.setTimeout(120_000);
  await shortSessions(page, 2);
  await openFixture(page, user, 'groove-120', 'Groove 120');
  await serviceWorkerReady(page);
  await persistedCacheHolds(page, 'Groove 120');

  await context.setOffline(true);
  await page.reload();
  await expect(page.getByRole('heading', { level: 1, name: 'Groove 120' })).toBeVisible();
  await expect(banner(page)).toContainText("You're offline.");
  await expect(playButton(page)).toBeEnabled({ timeout: 20_000 });

  // Played through with no loop set: a whole song's session, saved on the device.
  await playButton(page).click();
  const playedMs = await playFor(page, 3_000);
  await expect(page.getByTestId('session-waiting')).toContainText('saved on this device');
  await expect.poll(() => outboxCount(page)).toBe(1);
  expect(await songSessionsOf(user)).toEqual([]);

  // Closed and opened again before the connection is back: the device kept it.
  await page.reload();
  await expect(page.getByRole('heading', { level: 1, name: 'Groove 120' })).toBeVisible();
  await expect.poll(() => outboxCount(page)).toBe(1);

  await context.setOffline(false);
  await songSessionCount(user).toBe(1);
  await expect.poll(() => outboxCount(page)).toBe(0);

  // Opened again online: nothing is sent twice, and it was never a loop's.
  await page.reload();
  await expect(playButton(page)).toBeEnabled({ timeout: 20_000 });
  await page.waitForTimeout(2_000);
  const sessions = await songSessionsOf(user);
  expect(sessions).toHaveLength(1);
  expect(sessions[0]).toMatchObject({ source: 'tab', speed_ratio: 1 });
  expect(Math.abs(sessions[0]!.duration_seconds - playedMs / 1000)).toBeLessThanOrEqual(1.5);
  expect(await sessionsOf(user)).toEqual([]);
});

test('offline, free practice opens and plays with no request, and its session reaches the server once, also after the page was closed offline', async ({
  page,
  context,
  user,
}) => {
  test.setTimeout(120_000);
  await shortSessions(page, 2);
  await openFreePractice(page, user);
  await serviceWorkerReady(page);
  // The user's settings (the metronome's volume and sounds) are on the device.
  await persistedCacheHolds(page, 'metronome_sound');

  // Offline from the start: the page, the click's score and the sounds all come from the device.
  const offline = recordFreeSessionWritesWhileOffline(context);
  await offline.goingOffline();
  await page.reload();
  await expect(page.getByRole('heading', { level: 1, name: 'Free practice' })).toBeVisible();
  await expect(banner(page)).toContainText("You're offline.");
  await expect(playButton(page)).toBeEnabled({ timeout: 20_000 });

  await tempoStep(page, 'Slower by 5 BPM').click();
  await expect(bpm(page)).toHaveText('115');
  await chooseMeter(page, '3/4');
  await recordBeats(page);
  await playButton(page).click();
  await expect(playButton(page)).toHaveText('Pause');
  const startedPlaying = Date.now();
  // It really plays: the beats of the bar come up from the player's own position.
  await expect.poll(() => recordedBeats(page), { timeout: 10_000 }).toContain('3');
  await page.waitForTimeout(3_000);
  await playButton(page).click();
  const playedMs = Date.now() - startedPlaying;
  await expect(playButton(page)).toHaveText('Play');

  await expect(page.getByTestId('session-waiting')).toContainText('saved on this device');
  await expect.poll(() => outboxCount(page)).toBe(1);
  expect(await freeSessionsOf(user)).toEqual([]);
  // Offline is where the page is used (a jam space): it is still one window at every size,
  // banner and all, and the line that says the practice is safe is in it (23 Test, bug 4).
  expect(await pageOverflow(page)).toEqual({ down: 0, across: 0 });
  const play = (await playButton(page).boundingBox())!;
  expect(play.y + play.height).toBeLessThanOrEqual(await visibleBottom(page));
  const kept = (await page.getByTestId('session-waiting').boundingBox())!;
  expect(kept.y).toBeGreaterThanOrEqual(0);
  expect(kept.y + kept.height).toBeLessThanOrEqual(await visibleBottom(page));

  // The page is closed, not reloaded, and the app opened again, still offline: the device kept it.
  // Unload while Chromium still has the offline override. Closing the target directly
  // can release that override while the old page still has a paused mutation.
  await page.goto('about:blank');
  await page.close();
  expect(await freeSessionsOf(user)).toEqual([]);
  const reopened = await context.newPage();
  await reopened.goto(FREE_PRACTICE_PATH);
  await expect(reopened.getByRole('heading', { level: 1, name: 'Free practice' })).toBeVisible();
  await expect(playButton(reopened)).toBeEnabled({ timeout: 20_000 });
  await expect.poll(() => outboxCount(reopened)).toBe(1);
  expect(await freeSessionsOf(user)).toEqual([]);
  // Offline, the app never even tried to send it.
  expect(offline.sent).toEqual([]);

  await offline.goingOnline();
  await freeSessionCount(user).toBe(1);
  await expect.poll(() => outboxCount(reopened)).toBe(0);
  const [session] = await freeSessionsOf(user);
  expect(session).toMatchObject({ bpm: 115, beats_per_bar: 3, beat_unit: 4 });
  expect(Math.abs(session!.duration_seconds - playedMs / 1000)).toBeLessThanOrEqual(1.5);
  // Once it is in, the page counts it and opens where the session was played.
  await expect(todayLine(reopened)).toHaveText(
    await todayLineFor(reopened, session!.started_at, 'Today: <1 min of free practice'),
  );

  // Opened again online: nothing is sent twice, and it was never a loop's or a song's.
  await reopened.reload();
  await expect(playButton(reopened)).toBeEnabled({ timeout: 20_000 });
  await expect(bpm(reopened)).toHaveText('115');
  await reopened.waitForTimeout(2_000);
  expect(await freeSessionsOf(user)).toHaveLength(1);
  expect(await sessionsOf(user)).toEqual([]);
  expect(await songSessionsOf(user)).toEqual([]);
  await expect.poll(() => outboxCount(reopened)).toBe(0);
});

// 23 Test, bug 4 (fixed in QA fix round 1): the banner takes its room from the page's spare
// height, so the page is one window offline too and Play is where it was.
// Unit 33: every drill is in the app's own files, one never opened included.
test('offline, a drill never opened before opens and plays, and its session reaches the server once @one-size', async ({
  page,
  context,
  user,
}) => {
  test.setTimeout(90_000);
  await shortSessions(page, 2);
  await signIn(page, user, DRILLS_PATH);
  await expect(drillRows(page, PARADIDDLE.name)).toBeVisible();
  await serviceWorkerReady(page);

  const offline = recordFreeSessionWritesWhileOffline(context);
  await offline.goingOffline();
  await page.reload();
  await expect(banner(page)).toContainText("You're offline.");
  await drillRows(page, PARADIDDLE.name).click();
  await drillReady(page);
  // With a band: the bands are in the app's own files too, and none of them is in the row.
  await backing(page).selectOption('funk');
  await playButton(page).click();
  await expect(playButton(page)).toHaveText('Pause');
  await page.waitForTimeout(4_000);
  await playButton(page).click();

  await expect(page.getByTestId('session-waiting')).toContainText('saved on this device');
  await expect.poll(() => outboxCount(page)).toBe(1);
  expect(offline.sent).toEqual([]);

  await offline.goingOnline();
  await freeSessionCount(user).toBe(1);
  await expect.poll(() => outboxCount(page)).toBe(0);
  // Opened again: nothing is sent twice.
  await page.reload();
  await drillReady(page);
  await page.waitForTimeout(1_000);
  const sessions = await freeSessionsOf(user);
  expect(sessions).toHaveLength(1);
  expect(sessions[0]).toMatchObject({ drill: PARADIDDLE.key, bpm: 70, groove: null });
});

test('offline on a phone the Free practice page is still one screen, with the “saved on this device” line in the window', async ({
  page,
  context,
  user,
}, testInfo) => {
  test.skip(
    testInfo.project.name !== 'phone',
    'The phone: the window with the least to spare. design.spec.ts measures all three.',
  );
  await shortSessions(page, 2);
  await openFreePractice(page, user);
  await serviceWorkerReady(page);
  await persistedCacheHolds(page, 'metronome_sound');
  expect(await pageOverflow(page)).toEqual({ down: 0, across: 0 });
  const online = await placedParts(page);

  // The connection drops with the page open: nothing a hand is on moves.
  await context.setOffline(true);
  await expect(banner(page)).toContainText("You're offline.");
  expect(only(await placedParts(page), FREE_CONTROLS)).toEqual(only(online, FREE_CONTROLS));
  expect(await pageOverflow(page)).toEqual({ down: 0, across: 0 });

  // And opened offline from the start, it is laid out the same.
  await page.reload();
  await expect(banner(page)).toContainText("You're offline.");
  await expect(playButton(page)).toBeEnabled({ timeout: 20_000 });
  expect(await pageOverflow(page)).toEqual({ down: 0, across: 0 });
  expect(only(await placedParts(page), FREE_CONTROLS)).toEqual(only(online, FREE_CONTROLS));

  await playButton(page).click();
  await expect(playButton(page)).toHaveText('Pause');
  await page.waitForTimeout(3_000);
  await playButton(page).click();
  const waiting = page.getByTestId('session-waiting');
  await expect(waiting).toContainText('saved on this device');
  // Read without a scroll: above the tab bar, where a drummer who never scrolled sees it.
  const line = (await waiting.boundingBox())!;
  expect(line.y).toBeGreaterThanOrEqual(0);
  expect(line.y + line.height).toBeLessThanOrEqual(await visibleBottom(page));
  expect(await pageOverflow(page)).toEqual({ down: 0, across: 0 });
  expect(only(await placedParts(page), FREE_CONTROLS)).toEqual(only(online, FREE_CONTROLS));
});

test('offline, the library is readable and uploads are off, and the app opens on any route @one-size', async ({
  page,
  context,
  user,
}) => {
  await openFixture(page, user, 'groove-120', 'Groove 120');
  await serviceWorkerReady(page);
  await page.goto('/library');
  await expect(page.getByRole('list').getByRole('link', { name: 'Groove 120' })).toBeVisible();
  await persistedCacheHolds(page, 'Groove 120');

  await context.setOffline(true);
  await page.goto('/library');
  await expect(banner(page)).toContainText("You're offline.");
  await expect(page.getByRole('list').getByRole('link', { name: 'Groove 120' })).toBeVisible();
  await expect(page.getByLabel('Upload a Guitar Pro file')).toBeDisabled();
  await expect(page.getByTestId('offline-note').filter({ hasText: 'uploaded once' })).toBeVisible();

  await context.setOffline(false);
  await expect(page.getByLabel('Upload a Guitar Pro file')).toBeEnabled();
});

test('a start without a connection keeps the user signed in when the access token has expired @one-size', async ({
  page,
  context,
  user,
}) => {
  await signIn(page, user, '/library');
  await serviceWorkerReady(page);
  await expect(page.getByText(/No songs yet/)).toBeVisible();
  await persistedCacheHolds(page, '"songs"');

  await context.setOffline(true);
  // As after a night away: the stored access token has expired, so supabase-js would
  // refresh it at start, and with no connection reports no session.
  await page.evaluate(() => {
    for (const key of Object.keys(localStorage)) {
      if (!key.endsWith('-auth-token')) continue;
      const session = JSON.parse(localStorage.getItem(key) ?? '{}') as { expires_at?: number };
      session.expires_at = Math.floor(Date.now() / 1000) - 60;
      localStorage.setItem(key, JSON.stringify(session));
    }
  });
  await page.reload();
  await expect(page.getByRole('heading', { name: 'Songs' })).toBeVisible();
  await expect(page.getByText(/No songs yet/)).toBeVisible();
  await expect(page).not.toHaveURL(/\/login/);

  // Back online, supabase-js refreshes the token (and the user stays signed in).
  await context.setOffline(false);
  await expect
    .poll(
      () =>
        page.evaluate(() => {
          const key = Object.keys(localStorage).find((k) => k.endsWith('-auth-token'));
          const session = JSON.parse(localStorage.getItem(key ?? '') ?? '{}') as {
            expires_at?: number;
          };
          return (session.expires_at ?? 0) * 1000 > Date.now();
        }),
      { timeout: 45_000 },
    )
    .toBe(true);
  await expect(page).not.toHaveURL(/\/login/);
});

// What a forced sign-out keeps (writes still unsent, for the next sign-in) is auth.spec.ts's.
test("the user's own sign-out, with nothing left unsent, leaves nothing of theirs on the device: no song files, no cache kept for offline, an empty outbox @one-size", async ({
  page,
  context,
  user,
}) => {
  await openFixture(page, user, 'groove-120', 'Groove 120');
  await saveNewLoop(page, { name: 'Verse', firstBar: 5, lastBar: 6 });
  await serviceWorkerReady(page);
  await persistedCacheHolds(page, 'Verse');
  // A write in the outbox, as one not yet answered is.
  await context.setOffline(true);
  await openLoopPanel(page);
  await loopItem(page, 'Verse')
    .getByRole('button', { name: /^Mark finished/ })
    .click();
  await expect.poll(async () => (await deviceData(page)).outbox).toBe(1);
  await expect.poll(async () => (await deviceData(page)).songFiles).toBe(1);
  await context.setOffline(false);
  await expect.poll(async () => (await loopsOf(user))[0]?.status).toBe('finished');

  await page.goto('/settings');
  await expect(settingsSignOut(page)).toBeEnabled();
  expect(await deviceData(page)).toMatchObject({ songFiles: 1 });
  expect((await deviceData(page)).queryCache).toContain('Groove 120');
  await settingsSignOut(page).click();
  await page.waitForURL(/\/login/);
  await expect
    .poll(async () => {
      const data = await deviceData(page);
      return { ...data, queryCache: data.queryCache.includes('Groove 120') };
    })
    .toEqual({ songFiles: 0, outbox: 0, queryCache: false });

  // Nothing of theirs opens offline either: the app goes to the sign-in page.
  await context.setOffline(true);
  await page.goto('/library');
  await page.waitForURL(/\/login/);
  await expect(page.getByText('Groove 120')).toHaveCount(0);
});

test('the service worker never answers a missing file with the app page, and serves what it holds @one-size', async ({
  page,
  context,
  user,
}) => {
  await signIn(page, user, '/library');
  await serviceWorkerReady(page);
  // A page loaded before the worker took over is not its client; the next load is.
  await page.reload();
  await expect
    .poll(() => page.evaluate(() => navigator.serviceWorker.controller !== null))
    .toBe(true);
  await context.setOffline(true);

  const answers = await page.evaluate(async () => {
    const read = async (path: string) => {
      try {
        const response = await fetch(path);
        return `${response.status} ${response.headers.get('content-type') ?? ''}`;
      } catch {
        return 'network error';
      }
    };
    return {
      missingScript: await read('/assets/no-such-chunk.js'),
      missingFont: await read('/font/no-such-font.woff2'),
      missingSoundfont: await read('/soundfont/no-such.sf2'),
      soundfont: await read('/soundfont/sonivox.sf2'),
    };
  });
  for (const missing of [answers.missingScript, answers.missingFont, answers.missingSoundfont]) {
    expect(missing).toBe('network error');
  }
  expect(answers.soundfont).toMatch(/^200 /);
  expect(answers.soundfont).not.toMatch(/text\/html/);

  // A navigation is the one request answered with the page: any route opens offline.
  await page.goto('/settings');
  await expect(page.getByRole('heading', { name: 'Settings' })).toBeVisible();
});

test('offline, a loop opens from the home page and every control that needs the network is off with a reason; a finish made offline syncs @one-size', async ({
  page,
  context,
  user,
}) => {
  test.setTimeout(120_000);
  const writes = recordLoopWritesWhileOffline(context);
  await openFixture(page, user, 'groove-120', 'Groove 120');
  await saveNewLoop(page, { name: 'Verse', firstBar: 5, lastBar: 6 });
  await serviceWorkerReady(page);
  // The song's own list, with the new loop, kept before the page is left (the cache is
  // written a second after a change; see Bugs found in the Unit 11 note).
  await persistedCacheHolds(page, 'Verse');
  // Each screen read once online, so the cache kept for offline has it.
  await page.goto('/');
  await openSongOverview(page, 'Groove 120');
  await expect(overviewItem(page, 'on the go', 'Verse')).toBeVisible();
  await page.goto('/settings');
  await expect(page.getByRole('button', { name: 'Save settings' })).toBeVisible();
  await page.goto('/');
  await expect(page.getByRole('list').getByRole('link', { name: 'Groove 120' })).toBeVisible();
  await persistedCacheHolds(page, 'metronome_volume');
  await persistedCacheHolds(page, 'Verse');

  // A cold start offline, on the songs list, then the song and one tap into practice.
  await writes.goingOffline();
  await page.goto('/');
  await expect(banner(page)).toContainText("You're offline.");
  await openSongOverview(page, 'Groove 120');
  await openPractice(page, 'Verse');
  await expect(page.getByTestId('practice-progress')).toContainText('Bars 5 to 6');

  // Back to the whole song, where the loop panel is.
  await backTo(page, 'Groove 120').click();
  await page.getByRole('link', { name: 'Tab', exact: true }).click();
  await expect(playButton(page)).toBeEnabled({ timeout: 20_000 });

  // Loops can't be created or deleted offline.
  await openLoopPanel(page);
  await newLoopButton(page).click();
  await expect(saveLoopButton(page)).toBeDisabled();
  await expect(
    loopPanel(page).getByText("You're offline. Loops can be saved once you're back online."),
  ).toBeVisible();
  await loopPanel(page).getByRole('button', { name: 'Cancel' }).click();
  await chooseLoopAction(page, 'Verse', 'Delete');
  await expect(loopPanel(page).getByRole('button', { name: 'Delete loop' })).toBeDisabled();
  await loopPanel(page).getByRole('button', { name: 'Keep it' }).click();

  // Finishing it queues, and its button waits for the write.
  await loopItem(page, 'Verse')
    .getByRole('button', { name: /^Mark finished/ })
    .click();
  const reopen = loopItem(page, 'Verse').getByRole('button', { name: /^Reopen/ });
  await expect(reopen).toHaveAttribute('aria-disabled', 'true');

  // From here on, screens change by the nav links, not page.goto: Chromium's offline
  // emulation can fire `online` in a document being left (navigator.onLine still false),
  // which sends the queued finish from it, unseen by Playwright (13 QA). A real browser
  // fires `online` only once the connection is back.
  // Settings: a change can be made but not saved; sign-out waits for the connection.
  await navLink(page, 'Settings').click();
  await page.getByRole('radio', { name: '2 bars' }).check();
  await expect(page.getByRole('button', { name: 'Save settings' })).toBeDisabled();
  await expect(settingsSignOut(page)).toBeDisabled();
  await expect(
    page.getByRole('main').getByText("You can sign out once you're back online."),
  ).toBeVisible();
  // The finish is queued, so the way round is offered, and offline it is locked too.
  await expect(
    page.getByRole('main').getByRole('button', { name: 'Sign out anyway' }),
  ).toHaveAttribute('aria-disabled', 'true');

  // The songs list: no edits or deletes.
  await navLink(page, 'Songs').click();
  await chooseSongAction(page, 'Groove 120', 'Edit');
  await expect(page.getByRole('button', { name: 'Save', exact: true })).toBeDisabled();
  await page.getByRole('button', { name: 'Cancel' }).click();
  await chooseSongAction(page, 'Groove 120', 'Delete');
  await expect(page.getByRole('button', { name: 'Delete song' })).toBeDisabled();

  expect(writes.sent).toEqual([]);
  expect((await loopsOf(user))[0]?.status).toBe('active');
  await writes.goingOnline();
  await expect.poll(async () => (await loopsOf(user))[0]?.status).toBe('finished');
  await expect.poll(() => outboxCount(page)).toBe(0);
  await expect(page.getByRole('button', { name: 'Delete song' })).toBeEnabled();
});

// Unit 20 batch 2 (13.23): online, but the token can't be refreshed (a captive portal, one
// bar of signal). supabase-js then has no session and would sign the write with the
// publishable key, as anon. No service worker here: the spec aborts requests itself.
test.describe('with the access token expired and its refresh failing', () => {
  test.use({ serviceWorkers: 'block' });

  /** The `role` a request's bearer token claims; null when it isn't a user's token at all. */
  function roleOf(authorization: string | undefined): string | null {
    try {
      const payload = (authorization ?? '').replace(/^Bearer /, '').split('.')[1] ?? '';
      const claims = JSON.parse(Buffer.from(payload, 'base64url').toString('utf8')) as {
        role?: string;
      };
      return claims.role ?? null;
    } catch {
      return null;
    }
  }

  test('a loop speed changed meanwhile is never sent as anon, stays on show, and is saved once when the refresh gets through', async ({
    page,
    context,
    user,
  }, testInfo) => {
    // About 100 s, none of it the spec's to shorten: auth-js retries the refresh for 25 s
    // before it reports no session, then answers from that failure for a minute more, and
    // the in-page recovery after that minute is what this proves on the real client.
    // Nothing in it depends on the window's size.
    test.skip(testInfo.project.name !== 'desktop', 'one browser is enough');
    test.setTimeout(240_000);
    await openFixture(page, user, 'groove-120', 'Groove 120');
    await saveNewLoop(page, { name: 'Verse', firstBar: 5, lastBar: 6 });
    await openLoopPanel(page);
    await playLoopButton(page, 'Verse').click();
    await playFor(page, 500);
    await openLoopPanel(page);
    await expect(loopPercentField(page)).toHaveValue('100');

    const loopWrites: (string | null)[] = [];
    context.on('request', (request) => {
      if (request.method() === 'PATCH' && request.url().includes('/rest/v1/loops')) {
        loopWrites.push(roleOf(request.headers().authorization));
      }
    });
    let refreshTries = 0;
    await context.route('**/auth/v1/token**', async (route) => {
      refreshTries += 1;
      await route.abort('connectionfailed');
    });
    await page.evaluate(() => {
      for (const key of Object.keys(localStorage)) {
        if (!key.endsWith('-auth-token')) continue;
        const session = JSON.parse(localStorage.getItem(key) ?? '{}') as { expires_at?: number };
        session.expires_at = Math.floor(Date.now() / 1000) - 60;
        localStorage.setItem(key, JSON.stringify(session));
      }
    });

    await commit(loopPercentField(page), '80');
    // supabase-js tries the refresh eight times over about 25 seconds, then reports no
    // session. A ninth try is a later ask: by then the write has been told there is none.
    await expect.poll(() => refreshTries, { timeout: 90_000 }).toBeGreaterThanOrEqual(9);
    await page.waitForTimeout(1_500);
    expect(loopWrites).toEqual([]);
    await expect(loopPanel(page).getByRole('alert')).toHaveCount(0);
    await expect(loopPercentField(page)).toHaveValue('80');
    await expect(loopItem(page, 'Verse')).toBeVisible();
    expect(await outboxCount(page)).toBe(1);
    expect((await loopsOf(user))[0]?.speed_ratio).toBe(1);
    // Signing out would empty the device of it.
    await expect(page).not.toHaveURL(/\/login/);

    await context.unroute('**/auth/v1/token**');
    await expect
      .poll(async () => (await loopsOf(user))[0]?.speed_ratio, { timeout: 90_000 })
      .toBe(0.8);
    await expect.poll(() => outboxCount(page)).toBe(0);
    await page.waitForTimeout(2_000);
    expect(loopWrites).toEqual(['authenticated']);
    await expect(loopPanel(page).getByRole('alert')).toHaveCount(0);
    await expect(loopPercentField(page)).toHaveValue('80');
  });
});
