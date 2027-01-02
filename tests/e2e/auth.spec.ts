import type { BrowserContext, Page } from '@playwright/test';
import {
  appUrl,
  createE2eUser,
  deleteE2eUser,
  expect,
  signIn,
  signInEmailFor,
  test,
  type E2eUser,
} from './auth';
import { commit, loopPercentField, openLoopPanel, playLoopButton, saveNewLoop } from './loopsPage';
import { openFixture } from './playerPage';
import {
  loopsOf,
  navLink,
  openLoopHistory,
  playFor,
  sessionsOf,
  shortSessions,
} from './practicePage';
import {
  dropLoopWrites,
  outboxRows,
  recordAnsweredLoopWrites,
  serverEndsTheSession,
  songFileCount,
} from './unsentPage';

// Unit 03: auth guard, magic-link and code sign-in, sign-out, responsive nav.

test('a guarded deep link returns to itself after the magic link', async ({ user, page }) => {
  await page.goto('/stats');
  await expect(page).toHaveURL(/\/login\?next=%2Fstats$/);
  await signIn(page, user, '/stats');
  await expect(page.getByRole('heading', { name: 'Stats' })).toBeVisible();

  // The library of earlier builds is the songs list now, its search and sort kept.
  await page.goto('/library?sort=added');
  await expect(page).toHaveURL(/\/\?sort=added$/);
  await expect(page.getByRole('heading', { name: 'Songs' })).toBeVisible();
});

test('signs in with the emailed code @one-size', async ({ user, page }) => {
  await page.goto('/login?next=/settings');
  await page.getByLabel('Email').fill(user.email);
  await page.getByRole('button', { name: 'Email me a sign-in link' }).click();
  await expect(page.getByRole('status')).toContainText(user.email);

  // Issue a fresh code the way the email would; it replaces the one just sent.
  const { code } = await signInEmailFor(user.email, page.url());
  await page.getByLabel('Code').fill(code);
  await page.getByRole('button', { name: 'Sign in with code' }).click();
  await expect(page).toHaveURL(/\/settings$/);
  await expect(page.getByRole('heading', { name: 'Settings' })).toBeVisible();
});

test('a wrong code shows an error and stays signed out @one-size', async ({ user, page }) => {
  await page.goto('/login');
  await page.getByLabel('Email').fill(user.email);
  await page.getByRole('button', { name: 'Email me a sign-in link' }).click();
  await page.getByLabel('Code').fill('000000');
  await page.getByRole('button', { name: 'Sign in with code' }).click();
  await expect(page.getByRole('alert')).toContainText("That code didn't work");
  await expect(page).toHaveURL(/\/login$/);
});

test('nav is bottom tabs on phone and a sidebar from 768 px', async ({ user, page, viewport }) => {
  await signIn(page, user, '/');
  const nav = page.getByRole('navigation', { name: 'Main' });
  await expect(nav).toHaveCount(1);
  const box = await nav.boundingBox();
  const size = viewport ?? { width: 0, height: 0 };
  if (size.width < 768) {
    expect(box?.y).toBeGreaterThan(size.height / 2);
    expect(box?.width).toBe(size.width);
  } else {
    expect(box?.x).toBeLessThan(size.width / 4);
  }

  await nav.getByRole('link', { name: 'Stats' }).click();
  await expect(page).toHaveURL(/\/stats$/);
  await expect(nav.getByRole('link', { name: 'Stats' })).toHaveAttribute('aria-current', 'page');
  await nav.getByRole('link', { name: 'Settings' }).click();
  await expect(page.getByRole('heading', { name: 'Settings' })).toBeVisible();
  await nav.getByRole('link', { name: 'Songs' }).click();
  await expect(page.getByRole('heading', { name: 'Songs' })).toBeVisible();
});

test('sign-out returns to login and guards the app again @one-size', async ({ user, page }) => {
  await signIn(page, user, '/settings');
  // Settings has a sign-out button at every size; the sidebar adds one from 768 px.
  await page.getByRole('main').getByRole('button', { name: 'Sign out', exact: true }).click();
  await expect(page).toHaveURL(/\/login/);
  await page.goto('/settings');
  await expect(page).toHaveURL(/\/login\?next=%2Fsettings$/);
});

test('the session survives a reload, and /login sends a signed-in user on @one-size', async ({
  user,
  page,
}) => {
  await signIn(page, user, '/stats');
  await page.reload();
  await expect(page.getByRole('heading', { name: 'Stats' })).toBeVisible();
  await page.goto('/login?next=%2Fsettings');
  await expect(page).toHaveURL(/\/settings$/);
  await expect(page.getByRole('heading', { name: 'Settings' })).toBeVisible();
});

test('a used magic link explains itself on the login page @one-size', async ({
  user,
  browser,
  page,
}) => {
  const { link } = await signInEmailFor(user.email, appUrl('/library'));
  await page.goto(link);
  await page.waitForURL((url) => url.pathname === '/library' && url.hash === '');

  // Opening the same link again, on a device with no session.
  const other = await browser.newContext();
  try {
    const second = await other.newPage();
    await second.goto(link);
    await expect(second).toHaveURL(/\/login\?next=%2Flibrary$/);
    await expect(second.getByRole('alert')).toContainText('Send yourself a new one.');
    await expect(second.getByLabel('Email')).toBeVisible();
  } finally {
    await other.close();
  }
});

test('signing out on one device leaves the other signed in @one-size', async ({
  user,
  browser,
  page,
}) => {
  const other = await browser.newContext();
  try {
    const phone = await other.newPage();
    await signIn(page, user, '/settings');
    await signIn(phone, user, '/settings');

    await page.getByRole('main').getByRole('button', { name: 'Sign out', exact: true }).click();
    await expect(page).toHaveURL(/\/login/);

    await phone.reload();
    await expect(phone.getByRole('heading', { name: 'Settings' })).toBeVisible();
    await phone.getByRole('link', { name: 'Stats' }).first().click();
    await expect(phone.getByRole('heading', { name: 'Stats' })).toBeVisible();
  } finally {
    await other.close();
  }
});

test('an unknown address shows not found inside the shell', async ({ user, page }) => {
  await signIn(page, user, '/');
  await page.goto('/no-such-page');
  await expect(page.getByRole('heading', { name: 'Page not found' })).toBeVisible();
  await page.getByRole('link', { name: 'Go to Songs' }).click();
  await expect(page.getByRole('heading', { name: 'Songs' })).toBeVisible();
});

// 12 UX pass, Test: straight to the one field with a mouse or trackpad; on a touch screen
// focus would bring the keyboard up over a page not yet read.
test('the email field takes focus on load on a laptop, and not on a phone or tablet', async ({
  page,
}, testInfo) => {
  await page.goto('/login');
  const email = page.getByLabel('Email');
  await expect(email).toBeVisible();
  await expect(email).toHaveAttribute('placeholder', 'you@example.com');
  if (testInfo.project.name === 'desktop') {
    await expect(email).toBeFocused();
  } else {
    await expect(email).not.toBeFocused();
  }
});

// Unit 20 batch 6 (13.01): a read refused for its access token. supabase-js refreshes
// only a token whose stored expiry is near, so the app does it: once, then reads again.
test.describe('a read the server refuses for its token', () => {
  const TOKEN_REFUSED = {
    status: 401,
    contentType: 'application/json',
    body: JSON.stringify({ code: 'PGRST303', message: 'JWT expired', details: null, hint: null }),
  };

  test('recovers by itself: one refresh, then the screen reads again @one-size', async ({
    user,
    page,
  }) => {
    await signIn(page, user, '/');
    await expect(page.getByText('No songs yet.', { exact: false })).toBeVisible();

    let refusing = true;
    let refreshes = 0;
    let refused = 0;
    await page.route('**/auth/v1/token?grant_type=refresh_token', async (route) => {
      refreshes += 1;
      // The server takes the refresh; from here on it takes the new token too.
      refusing = false;
      await route.continue();
    });
    await page.route('**/rest/v1/**', async (route) => {
      if (!refusing || route.request().method() !== 'GET') return route.continue();
      refused += 1;
      await route.fulfill(TOKEN_REFUSED);
    });

    await page.reload();
    await expect(page.getByText('No songs yet.', { exact: false })).toBeVisible();
    // Not vacuous: reads were refused, and it took exactly one refresh to get past them.
    // Polled (20 batch 6 Test): the list can show from the cache kept for offline before the
    // refused read and its refresh have happened, and this used to read 0 one run in twenty.
    await expect.poll(() => refused).toBeGreaterThan(0);
    await expect.poll(() => refreshes).toBe(1);
    await page.waitForTimeout(1_000);
    expect(refreshes).toBe(1);
    // Still signed in, where it was (the magic link leaves a bare "#" on the address).
    expect(new URL(page.url()).pathname).toBe('/');
    await expect(page.getByRole('alert')).toHaveCount(0);
  });

  test('sends the user to sign in, and back, when the server will not refresh the session @one-size', async ({
    user,
    page,
  }) => {
    await signIn(page, user, '/stats');
    await expect(page.getByRole('heading', { name: 'Stats' })).toBeVisible();

    let refreshes = 0;
    await page.route('**/auth/v1/token?grant_type=refresh_token', async (route) => {
      refreshes += 1;
      await route.fulfill({
        status: 400,
        contentType: 'application/json',
        body: JSON.stringify({
          code: 400,
          error_code: 'refresh_token_not_found',
          msg: 'Invalid Refresh Token: Refresh Token Not Found',
        }),
      });
    });
    await page.route('**/rest/v1/**', async (route) => {
      if (route.request().method() !== 'GET') return route.continue();
      await route.fulfill(TOKEN_REFUSED);
    });

    await page.reload();
    await expect(page).toHaveURL(/\/login\?next=%2Fstats$/);
    expect(refreshes).toBe(1);
    // Signed out of this device for real: a reload stays on the sign-in page.
    await page.unrouteAll({ behavior: 'wait' });
    await page.reload();
    await expect(page).toHaveURL(/\/login\?next=%2Fstats$/);
    await signIn(page, user, '/stats');
    await expect(page.getByRole('heading', { name: 'Stats' })).toBeVisible();
  });
});

// Unit 20 batch 6 (13.05a): a sign-out the server forces used to empty the device, the
// writes that had never reached it included. They stay now, for their own user only.
test.describe('a sign-out the server forces with a loop speed still unsent', () => {
  // The song, the loop and the count-in each take a few seconds before the test proper.
  test.setTimeout(150_000);

  const speedOnServer = async (user: E2eUser) => (await loopsOf(user))[0]?.speed_ratio;

  /**
   * A loop played at 100%, then set to 80% while the connection drops every loop write:
   * the speed is on the device, in the outbox, and being tried again in the page's memory.
   * Returns what lets loop writes through again.
   */
  async function queueSpeedTheConnectionDrops(page: Page, context: BrowserContext, user: E2eUser) {
    await openFixture(page, user, 'groove-120', 'Groove 120');
    await saveNewLoop(page, { name: 'Verse', firstBar: 5, lastBar: 6 });
    await openLoopPanel(page);
    await playLoopButton(page, 'Verse').click();
    await playFor(page, 500);
    await openLoopPanel(page);
    await expect(loopPercentField(page)).toHaveValue('100');

    const letLoopWritesThrough = await dropLoopWrites(context);
    await commit(loopPercentField(page), '80');
    await expect.poll(async () => (await outboxRows(page)).length).toBe(1);
    expect(await speedOnServer(user)).toBe(1);
    return letLoopWritesThrough;
  }

  /** The next read is refused, the refresh too: the app signs the device out. */
  async function forceSignOut(page: Page, context: BrowserContext) {
    const server = await serverEndsTheSession(context);
    // Still on the same page: a nav link, not a load.
    await navLink(page, 'Stats').click();
    await expect(page.getByRole('heading', { name: 'Stats' })).toBeVisible();
    // What Stats shows was read less than half a minute ago, so nothing is asked of the
    // server yet. The next read comes as for a user coming back to the tab, once it is stale.
    await expect(async () => {
      await page.evaluate(() => window.dispatchEvent(new Event('visibilitychange')));
      expect(page.url()).toMatch(/\/login\?next=%2Fstats$/);
    }).toPass({ timeout: 60_000, intervals: [1_000] });
    expect(server.refreshes()).toBeGreaterThan(0);
    await server.serverIsBack();
  }

  /** Signs in on the login page that is showing, with the emailed code: no page load. */
  async function signInWithCodeHere(page: Page, who: E2eUser) {
    await page.getByLabel('Email').fill(who.email);
    await page.getByRole('button', { name: 'Email me a sign-in link' }).click();
    await expect(page.getByRole('status')).toContainText(who.email);
    const { code } = await signInEmailFor(who.email, page.url());
    await page.getByLabel('Code').fill(code);
    await page.getByRole('button', { name: 'Sign in with code' }).click();
    await page.waitForURL((url) => !url.pathname.startsWith('/login'));
  }

  /** Marks the document, so a later check can say no page load happened in between. */
  const markPage = (page: Page) =>
    page.evaluate(() => {
      (window as unknown as { __sameDocument?: boolean }).__sameDocument = true;
    });
  const isMarkedPage = (page: Page) =>
    page.evaluate(
      () => (window as unknown as { __sameDocument?: boolean }).__sameDocument === true,
    );

  test('stays on the device, and is saved once when the same user signs in again after a page load @one-size', async ({
    user,
    page,
    context,
  }) => {
    const answered = recordAnsweredLoopWrites(context);
    const letLoopWritesThrough = await queueSpeedTheConnectionDrops(page, context, user);
    await forceSignOut(page, context);

    // The device is emptied of the user's files, not of what never reached the server.
    await expect.poll(() => songFileCount(page)).toBe(0);
    expect(await outboxRows(page)).toEqual([
      expect.objectContaining({ kind: 'loopEdit', userId: user.id }),
    ]);
    expect(await speedOnServer(user)).toBe(1);
    expect(answered).toEqual([]);

    await letLoopWritesThrough();
    // The magic link is a page load: the old page, and the send it still had in memory, are gone.
    await signIn(page, user, '/stats');
    await expect.poll(() => speedOnServer(user)).toBe(0.8);
    await expect.poll(async () => (await outboxRows(page)).length).toBe(0);
    await page.waitForTimeout(2_000);
    // Once, as this user.
    expect(answered.map(({ sentAs, body, status }) => ({ sentAs, body, status }))).toEqual([
      { sentAs: user.id, body: { speed_ratio: 0.8 }, status: 200 },
    ]);
  });

  test('is saved when the same user signs in again on the same page, by the replay and at most once more by the send still in memory', async ({
    user,
    page,
    context,
  }, testInfo) => {
    test.skip(testInfo.project.name !== 'desktop', 'nothing here depends on the size');
    const answered = recordAnsweredLoopWrites(context);
    const letLoopWritesThrough = await queueSpeedTheConnectionDrops(page, context, user);
    await markPage(page);
    await forceSignOut(page, context);
    expect(await outboxRows(page)).toHaveLength(1);

    await signInWithCodeHere(page, user);
    expect(await isMarkedPage(page)).toBe(true);
    await letLoopWritesThrough();
    await expect.poll(() => speedOnServer(user), { timeout: 45_000 }).toBe(0.8);
    await expect.poll(async () => (await outboxRows(page)).length, { timeout: 45_000 }).toBe(0);
    // The old send's next try comes within its back-off, 30 s at most (known gap: it may go too).
    await page.waitForTimeout(32_000);
    expect(answered.length).toBeGreaterThanOrEqual(1);
    expect(answered.length).toBeLessThanOrEqual(2);
    for (const write of answered) {
      expect(write).toMatchObject({ sentAs: user.id, body: { speed_ratio: 0.8 }, status: 200 });
    }
    expect(await speedOnServer(user)).toBe(0.8);
    expect(await outboxRows(page)).toEqual([]);
  });

  test('is never saved from another account: someone else signing in on the same page changes nothing, is not held up by it, and it is still there for its own user', async ({
    user,
    page,
    context,
  }, testInfo) => {
    test.skip(testInfo.project.name !== 'desktop', 'nothing here depends on the size');
    test.setTimeout(240_000);
    const other = await createE2eUser('auth-other');
    try {
      const answered = recordAnsweredLoopWrites(context);
      const letLoopWritesThrough = await queueSpeedTheConnectionDrops(page, context, user);
      await markPage(page);
      await forceSignOut(page, context);
      const kept = await outboxRows(page);
      expect(kept).toEqual([expect.objectContaining({ kind: 'loopEdit', userId: user.id })]);

      // Someone else signs in on this page, where the first user's write is still being
      // tried again in memory; from here the server is reachable for every request.
      await signInWithCodeHere(page, other);
      expect(await isMarkedPage(page)).toBe(true);
      await letLoopWritesThrough();

      // That write's next try goes out under the session the page has now. It names its
      // own user's row, so the server changes nothing.
      await expect
        .poll(() => answered.filter((write) => write.sentAs === other.id).length, {
          timeout: 60_000,
        })
        .toBeGreaterThan(0);
      await page.waitForTimeout(2_000);
      for (const write of answered) {
        expect(write.url).toContain(`user_id=eq.${user.id}`);
        expect(write.url).not.toContain(`user_id=eq.${other.id}`);
        expect(write.status).toBeGreaterThanOrEqual(400);
      }
      expect(await speedOnServer(user)).toBe(1);
      expect(await loopsOf(other)).toEqual([]);
      // Kept for its own user, the same row.
      expect(await outboxRows(page)).toEqual(kept);

      // It doesn't hold up the other user's Sign out, and they aren't asked about it.
      await navLink(page, 'Settings').click();
      const account = page.getByRole('main');
      const signOut = account.getByRole('button', { name: 'Sign out', exact: true });
      await expect(signOut).toBeEnabled();
      await expect(page.getByText('still on their way')).toHaveCount(0);
      await expect(page.getByRole('button', { name: 'Sign out anyway' })).toHaveCount(0);
      await expect(page.getByRole('link', { name: /Sign out anyway/ })).toHaveCount(0);
      await signOut.click();
      await expect(page).toHaveURL(/\/login/);
      expect(await outboxRows(page)).toEqual(kept);
      expect(await speedOnServer(user)).toBe(1);

      // The first user is back: now it is saved, as theirs.
      const before = answered.length;
      await signIn(page, user, '/stats');
      await expect.poll(() => speedOnServer(user)).toBe(0.8);
      await expect.poll(async () => (await outboxRows(page)).length).toBe(0);
      expect(answered.slice(before).map(({ sentAs, status }) => ({ sentAs, status }))).toEqual([
        { sentAs: user.id, status: 200 },
      ]);
    } finally {
      await deleteE2eUser(other);
    }
  });

  // 20 batch 6 Test, bug 1, fixed: when the server refuses the token to writes as well, as a
  // real one does, the queued write meets the dead session itself. It signs the device out
  // before it fails (sessionRefresh.ts), so its row is still there for the next sign-in.
  test('is kept when the write itself is the first thing refused for the token @one-size', async ({
    user,
    page,
    context,
  }) => {
    await openFixture(page, user, 'groove-120', 'Groove 120');
    await saveNewLoop(page, { name: 'Verse', firstBar: 5, lastBar: 6 });
    await openLoopPanel(page);
    await playLoopButton(page, 'Verse').click();
    await playFor(page, 500);
    await openLoopPanel(page);

    const server = await serverEndsTheSession(context, { writesToo: true });
    await commit(loopPercentField(page), '80');
    await expect(page).toHaveURL(/\/login\?next=%2F/, { timeout: 30_000 });
    expect(await outboxRows(page)).toHaveLength(1);
    // The sign-in page says nothing of a failed save: there is nothing for the user to retry.
    await expect(page.getByRole('alert')).toHaveCount(0);
    expect(await speedOnServer(user)).toBe(1);

    await server.serverIsBack();
    await signIn(page, user, '/stats');
    await expect.poll(() => speedOnServer(user)).toBe(0.8);
    await expect.poll(async () => (await outboxRows(page)).length).toBe(0);
  });

  // 20 batch 6, QA issue 1: the practice being played when the sign-out is forced. The loop's
  // own speed save meets the dead session, the play screen unmounts after the sign-out, and
  // the session still in the tracker used to go out as nobody and be dropped as refused.
  test('keeps the practice being played, sends it as nobody never, and logs it once when the same user signs in again @one-size', async ({
    user,
    page,
    context,
  }) => {
    await shortSessions(page, 2);
    await openFixture(page, user, 'groove-120', 'Groove 120');
    await saveNewLoop(page, { name: 'Verse', firstBar: 5, lastBar: 6 });
    await openLoopPanel(page);
    await playLoopButton(page, 'Verse').click();
    await expect(page.getByRole('button', { name: 'Pause', exact: true })).toBeVisible();
    await page.waitForTimeout(4_000);
    await openLoopPanel(page);

    // Every session log the browser is asked to send from here on, with whose token.
    const sessionLogs: string[] = [];
    context.on('request', (request) => {
      if (request.method() === 'POST' && request.url().includes('/rest/v1/practice_sessions')) {
        sessionLogs.push(request.headers().authorization ?? 'none');
      }
    });
    const server = await serverEndsTheSession(context, { writesToo: true });
    // Without pausing: the loop is still sounding when its speed save is refused.
    await commit(loopPercentField(page), '80');
    await expect(page).toHaveURL(/\/login\?next=%2Fsongs%2F/, { timeout: 30_000 });
    // The sign-in page says why it is on show, and nothing of an error.
    await expect(
      page.getByText(
        'You were signed out. Practice and speed changes not yet sent are kept on this device, and are sent when you sign in to the same account again.',
      ),
    ).toBeVisible();
    await expect(page.getByRole('alert')).toHaveCount(0);

    // Both are on the device under their user: the speed, and the session that was playing.
    await expect
      .poll(async () => (await outboxRows(page)).map((row) => `${row.kind} ${row.userId}`).sort())
      .toEqual([`loopEdit ${user.id}`, `session ${user.id}`]);
    await page.waitForTimeout(1_000);
    expect(sessionLogs).toEqual([]);
    expect(await sessionsOf(user)).toEqual([]);

    await server.serverIsBack();
    const back = new URL(page.url()).searchParams.get('next')!;
    await signIn(page, user, back);
    await expect.poll(async () => (await sessionsOf(user)).length).toBe(1);
    await expect.poll(() => speedOnServer(user)).toBe(0.8);
    await expect.poll(async () => (await outboxRows(page)).length).toBe(0);
    const [session] = await sessionsOf(user);
    expect(session?.duration_seconds).toBeGreaterThanOrEqual(3);
    // Sent once, by the replay, under the user's own token.
    await page.waitForTimeout(1_500);
    expect(await sessionsOf(user)).toHaveLength(1);
    expect(sessionLogs).toHaveLength(1);
    expect(sessionLogs[0]).toMatch(/^Bearer ey/);

    const history = await openLoopHistory(page, 'Verse');
    await expect(history.getByRole('listitem')).toHaveCount(1);
    await expect(history.getByRole('listitem')).toContainText('Today');
  });
});
