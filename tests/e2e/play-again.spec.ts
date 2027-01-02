/// <reference lib="dom" />
import type { Page } from '@playwright/test';
import { createAdminClient } from '../../scripts/supabase-admin.ts';
import { expect, signIn, test, type E2eUser } from './auth';
import { auditScreen, faults, NO_FAULTS } from './designPage';
import { persistedCacheHasQueries } from './deviceCache';
import { openFreePractice, pageOverflow } from './freePracticePage';
import { playButton, uploadFixture, visibleBottom } from './playerPage';
import {
  addFreeSession,
  addLoops,
  freeSessionCount,
  freeSessionsOf,
  navLink,
  playOn,
  sessionsOf,
  shortSessions,
} from './practicePage';

// Playing a routine again, and the days it has been played (Unit 37b). The wording and the
// order are in routineDays.test.ts, what counts in routineDayOfSession.test.tsx, and the
// queue in queuedWrites.test.tsx.

const admin = createAdminClient();
const press = (page: Page, name: string) => page.getByRole('button', { name, exact: true }).click();
const list = (page: Page) => page.getByRole('region', { name: 'Saved routines' });
const top = (page: Page) => list(page).getByRole('heading', { level: 3 });
const current = (page: Page) => page.getByRole('region', { name: 'Current step' });
const row = (page: Page, name: string) => list(page).getByRole('button', { name, exact: true });

async function play(page: Page, ms: number) {
  await playOn(page, ms);
  await playButton(page).click();
  await expect(playButton(page)).toHaveText('Play');
}

const click = { kind: 'click', beats_per_bar: 4, beat_unit: 4, suggested_bpm: 80 };
const roll = { kind: 'drill', drill: 'double-stroke-open-roll' };

interface Made {
  name: string;
  steps?: ({ label: string } & Record<string, unknown>)[];
  /** Days it has been played on, as so many days ago. */
  played?: number[];
}

/** Routines in this order, and the days they were played, as the user's record. */
async function makeRoutines(user: E2eUser, routines: Made[]) {
  const made = routines.map((routine, index) => ({
    ...routine,
    id: crypto.randomUUID(),
    at: new Date(Date.now() - 86_400_000 + index * 1000).toISOString(),
  }));
  const insert = async (write: PromiseLike<{ error: Error | null }>) => {
    const { error } = await write;
    if (error) throw error;
  };
  await insert(
    admin.from('routines').insert(
      made.map(({ id, name, at }) => ({
        id,
        name,
        user_id: user.id,
        write_id: crypto.randomUUID(),
        created_at: at,
      })),
    ),
  );
  await insert(
    admin.from('routine_steps').insert(
      made.flatMap(({ id, steps = [{ label: 'Singles', ...click }] }) =>
        steps.map((step, position) => ({
          kind: 'click',
          beats_per_bar: null,
          beat_unit: null,
          suggested_bpm: null,
          drill: null,
          cue: '',
          minutes: 5,
          ...step,
          id: crypto.randomUUID(),
          user_id: user.id,
          routine_id: id,
          position,
        })),
      ),
    ),
  );
  const days = made.flatMap(({ id, played = [] }) =>
    played.map((ago) => ({ user_id: user.id, routine_id: id, day: dayAgo(ago) })),
  );
  if (days.length > 0) await insert(admin.from('routine_days').insert(days));
  return made.map(({ id }) => id);
}

/** The local day so many days ago, as the page's own clock has it: both run on this machine. */
function dayAgo(days: number) {
  const now = new Date();
  const day = new Date(now.getFullYear(), now.getMonth(), now.getDate() - days);
  const pad = (value: number) => String(value).padStart(2, '0');
  return `${day.getFullYear()}-${pad(day.getMonth() + 1)}-${pad(day.getDate())}`;
}

async function daysOf(user: E2eUser) {
  const { data, error } = await admin
    .from('routine_days')
    .select('routine_id, day')
    .eq('user_id', user.id);
  if (error) throw error;
  return data;
}

async function openRoutines(page: Page) {
  await press(page, 'Routines');
  await expect(list(page)).toBeVisible();
}

test('a routine played past the minimum is on top with its day, here and on another device, and plays again from its first step', async ({
  page,
  browser,
  user,
}) => {
  test.setTimeout(120_000);
  await shortSessions(page, 2);
  const [, evening] = await makeRoutines(user, [
    { name: 'Morning' },
    {
      name: 'Evening',
      steps: [
        { label: 'Singles', ...click },
        { label: 'Roll', ...roll },
      ],
    },
    { name: 'Long one' },
  ]);
  await openFreePractice(page, user);
  await openRoutines(page);
  await expect(top(page)).toHaveCount(0);
  await expect(list(page).getByText(/Played/)).toHaveCount(0);
  await row(page, 'Evening').click();
  await expect(playButton(page)).toBeEnabled({ timeout: 20_000 });
  await play(page, 3_000);
  await press(page, 'Next');
  await expect(current(page)).toContainText('Roll');
  await expect(playButton(page)).toBeEnabled({ timeout: 20_000 });
  await play(page, 3_000);
  await freeSessionCount(user).toBe(2);
  // Left at its second step, by the nav.
  await navLink(page, 'Free practice').click();
  await expect(playButton(page)).toBeEnabled({ timeout: 20_000 });
  await openRoutines(page);

  await expect(top(page)).toHaveText('Evening');
  await expect(list(page).getByText('Played on 1 day · today', { exact: true })).toBeVisible();
  // One card to go on from, and the others as they were.
  await expect(page.getByRole('button', { name: 'Resume', exact: true })).toHaveCount(1);
  await expect(list(page).getByText('Step 2 of 2 · Roll', { exact: true })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Start over' })).toHaveCount(0);
  await expect(list(page).getByRole('listitem')).toHaveText([/^Morning/, /^Long one/]);
  expect(await daysOf(user)).toEqual([{ routine_id: evening, day: dayAgo(0) }]);

  const second = await browser.newContext();
  try {
    const other = await second.newPage();
    await openFreePractice(other, user);
    await openRoutines(other);
    await expect(top(other)).toHaveText('Evening');
    await expect(list(other).getByText('Played on 1 day · today', { exact: true })).toBeVisible();
    // Where the run was left is the first device's own.
    await expect(other.getByRole('button', { name: 'Resume', exact: true })).toHaveCount(0);
  } finally {
    await second.close();
  }

  await press(page, 'Play again');
  await expect(current(page)).toContainText('Singles');
  await expect(playButton(page)).toHaveText('Play');
});

test('opening a routine, skipping through it or playing too little counts no day, and neither does a draft or the riff @one-size', async ({
  page,
  user,
}) => {
  test.setTimeout(120_000);
  await shortSessions(page, 3);
  await makeRoutines(user, [
    {
      name: 'Morning',
      steps: [
        { label: 'Singles', ...click },
        { label: 'Roll', ...roll },
      ],
    },
  ]);
  await openFreePractice(page, user);
  const ready = () => expect(playButton(page)).toBeEnabled({ timeout: 20_000 });

  await openRoutines(page);
  await row(page, 'Morning').click();
  await ready();
  await play(page, 1_000);
  await press(page, 'Next');
  await expect(current(page)).toContainText('Roll');
  await ready();
  await press(page, 'End');
  await ready();

  await openRoutines(page);
  await press(page, 'New routine');
  await press(page, 'Add current');
  await press(page, 'Start');
  await ready();
  await play(page, 4_000);
  await press(page, 'End');
  await ready();
  await openRoutines(page);
  await press(page, 'Try it: One riff, three feels');
  await ready();
  await play(page, 4_000);
  await press(page, 'End');
  // Both of those were practice, and no saved routine's.
  await freeSessionCount(user).toBe(2);

  await openRoutines(page);
  await expect(row(page, 'Morning')).toBeEnabled();
  await expect(list(page).getByText(/Played/)).toHaveCount(0);
  await expect(top(page)).toHaveCount(0);
  expect(await daysOf(user)).toEqual([]);
});

test('a day practised offline shows at once, through a reload, and reaches the server once @one-size', async ({
  page,
  context,
  user,
}) => {
  test.setTimeout(120_000);
  await shortSessions(page, 2);
  const [, evening] = await makeRoutines(user, [
    { name: 'Morning', played: [1] },
    { name: 'Evening', played: [2, 4] },
  ]);
  await openFreePractice(page, user);
  await openRoutines(page);
  await expect(top(page)).toHaveText('Morning');
  await persistedCacheHasQueries(page, [
    ['routines', user.id],
    ['routine-days', user.id],
  ]);
  const sent: string[] = [];
  page.on('request', (request) => {
    if (request.method() === 'POST' && request.url().includes('/routine_days'))
      sent.push(request.postData() ?? '');
  });

  // The page's own requests only: with no service worker here, a reload needs the server.
  const api = '**/{rest,auth}/v1/**';
  await context.setOffline(true);
  await row(page, 'Evening').click();
  await expect(playButton(page)).toBeEnabled({ timeout: 20_000 });
  for (let go = 0; go < 2; go++) await play(page, 3_000);
  await press(page, 'End');
  await openRoutines(page);
  const counted = list(page).getByText('Played on 3 days · last today', { exact: true });
  await expect(top(page)).toHaveText('Evening');
  await expect(counted).toBeVisible();
  expect(sent).toEqual([]);

  await context.route(api, (route) => route.abort('internetdisconnected'));
  await context.setOffline(false);
  await page.reload();
  await expect(playButton(page)).toBeEnabled({ timeout: 20_000 });
  await openRoutines(page);
  await expect(top(page)).toHaveText('Evening', { timeout: 15_000 });
  await expect(counted).toBeVisible();
  expect(await daysOf(user)).toHaveLength(3);

  sent.length = 0;
  await context.unroute(api);
  await expect.poll(() => daysOf(user), { timeout: 45_000 }).toHaveLength(4);
  await freeSessionCount(user).toBe(2);
  await expect(counted).toBeVisible();
  expect((await daysOf(user)).filter((each) => each.routine_id === evening)).toHaveLength(3);
  expect(sent.filter((body) => body.includes(evening!))).toHaveLength(1);
});

test('a day practised on a page closed or reloaded mid-play arrives once when the app is next opened @one-size', async ({
  page,
  context,
  user,
}) => {
  test.setTimeout(240_000);
  await shortSessions(page, 2);
  await openFreePractice(page, user);
  await navLink(page, 'Songs').click();
  await uploadFixture(page, 'multi-track', 'Multi Track');
  await addLoops(user, [{ name: 'Verse', firstBar: 1, lastBar: 4 }]);
  const loops = await admin.from('loops').select('id, song_id').eq('user_id', user.id).single();
  if (loops.error) throw loops.error;
  const verse = { kind: 'loop', song_id: loops.data.song_id, loop_id: loops.data.id };
  const names = ['Click', 'Drill', 'Loop'];
  const steps = [click, roll, verse];
  const ids = await makeRoutines(
    user,
    names.map((name, index) => ({ name, steps: [{ label: name, ...steps[index] }] })),
  );
  const WRITES = '**/rest/v1/{routine_days,free_sessions,practice_sessions}*';
  let gone = 0;
  let open = page;
  for (const [index, name] of names.entries()) {
    for (const leave of ['reload', 'close'] as const) {
      const routine = ids[index]!;
      const { error } = await admin.from('routine_days').delete().eq('routine_id', routine);
      if (error) throw error;
      // Whatever it knew of the days goes with the page.
      await open.goto('/practice');
      await expect(playButton(open)).toBeEnabled({ timeout: 20_000 });
      await openRoutines(open);
      await list(open)
        .getByRole('button', { name: `Steps in ${name}`, exact: true })
        .click();
      await list(open)
        .getByRole('button', { name: `Start at step 1 · ${name} · ${name}`, exact: true })
        .click();
      await expect(playButton(open)).toBeEnabled({ timeout: 20_000 });
      // Nothing sent as the page goes gets through, so only the device has any of it.
      await context.route(WRITES, (route) =>
        route.request().method() === 'POST' ? route.abort() : route.continue(),
      );
      await playOn(open, 3_500);
      if (leave === 'reload') await open.reload();
      else {
        const next = await context.newPage();
        await shortSessions(next, 2);
        await open.close({ runBeforeUnload: true });
        await open.waitForEvent('close', { timeout: 5_000 }).catch(() => {});
        open = next;
      }
      await context.unroute(WRITES);
      if (leave === 'close') await open.goto('/practice');
      await expect
        .poll(async () => (await daysOf(user)).filter((row) => row.routine_id === routine).length, {
          message: `${name}, ${leave}`,
          timeout: 20_000,
        })
        .toBe(1);
      // The practice itself was only on the device too.
      gone += 1;
      await expect
        .poll(async () => (await freeSessionsOf(user)).length + (await sessionsOf(user)).length, {
          message: `${name}, ${leave}: sessions`,
          timeout: 20_000,
        })
        .toBe(gone);
    }
  }
});

test('before the migration the routines are as they were, and the practice is saved @one-size', async ({
  page,
  user,
}) => {
  await shortSessions(page, 2);
  await makeRoutines(user, [{ name: 'Morning' }]);
  await page.route('**/rest/v1/routine_days*', (route) =>
    route.fulfill({
      status: 404,
      contentType: 'application/json',
      body: JSON.stringify({ code: 'PGRST205', message: 'Could not find the table' }),
    }),
  );
  await openFreePractice(page, user);
  await openRoutines(page);
  await row(page, 'Morning').click();
  await expect(playButton(page)).toBeEnabled({ timeout: 20_000 });
  await play(page, 3_000);
  await press(page, 'End');
  await freeSessionCount(user).toBe(1);
  await openRoutines(page);
  await expect(row(page, 'Morning')).toBeEnabled();
  await expect(list(page).getByText(/Played/)).toHaveCount(0);
  await expect(page.getByRole('alert')).toHaveCount(0);
  // Nothing is left waiting that would hold up a sign-out.
  await navLink(page, 'Settings').click();
  await expect(
    page.getByRole('main').getByRole('button', { name: 'Sign out', exact: true }),
  ).toBeEnabled();
});

const WINDOWS = [
  [390, 844],
  [375, 667],
  [844, 390],
  [820, 1180],
  [1440, 900],
] as const;

test('with 23 routines the one played last is in reach at every size, left part way or not @one-size', async ({
  page,
  user,
}) => {
  test.setTimeout(120_000);
  const many = Array.from({ length: 22 }, (_, index) => ({
    name: `Week ${index + 1} · ${index % 2 ? 'Hands' : 'Time and the left foot, slowly'}`,
    played: index % 4 === 0 ? [index + 2, index + 9] : [],
  }));
  await makeRoutines(user, [
    ...many,
    {
      name: 'Doubles, accents and a shuffle to finish',
      steps: [
        { label: 'Double stroke open roll', ...roll },
        { label: 'Accents', ...click },
      ],
      played: [1, 3, 4],
    },
  ]);
  for (const [days, bpm] of [
    [4, 70],
    [1, 110],
  ] as const) {
    const startedAt = new Date(Date.now() - days * 86_400_000);
    await addFreeSession(user, { startedAt, seconds: 300, bpm, drill: roll.drill });
  }
  await signIn(page, user, '/practice');
  await expect(playButton(page)).toBeEnabled({ timeout: 20_000 });
  await openRoutines(page);
  await expect(top(page)).toHaveText(/^Doubles/);
  await expect(list(page).getByText(/^Played on 3 days · last yesterday$/)).toBeVisible();
  await expect(list(page).getByRole('listitem')).toHaveCount(22);

  async function everySize(shot: string, buttons: string[]) {
    for (const [width, height] of WINDOWS) {
      const size = `${shot} at ${width}x${height}`;
      await page.setViewportSize({ width, height });
      await page.evaluate(() => window.scrollTo(0, 0));
      const bottom = await visibleBottom(page);
      for (const name of buttons) {
        const box = await page.getByRole('button', { name, exact: true }).first().boundingBox();
        expect(box!.y + box!.height, `${name}, ${size}`).toBeLessThanOrEqual(bottom);
        expect(box!.height, `${name}, ${size}`).toBeGreaterThanOrEqual(44);
      }
      expect((await pageOverflow(page)).across, size).toBeLessThanOrEqual(0);
      expect(faults(await auditScreen(page)), size).toEqual(NO_FAULTS);
      if (process.env.SHOTS)
        await page.screenshot({ path: `${process.env.SHOTS}/${shot}-${width}x${height}.png` });
    }
  }
  await everySize('played', ['Play again']);
  // The weeks that have been played come before those that haven't, the latest first.
  const weeks = [1, 5, 9, 13, 17, 21, 2, 3];
  await expect(
    list(page)
      .getByRole('listitem')
      .nth(weeks.length - 1),
  ).toHaveText(/^Week 3/);
  expect(
    (await list(page).getByRole('listitem').allInnerTexts())
      .slice(0, weeks.length)
      .map((text) => Number(/^Week (\d+)/.exec(text)?.[1])),
  ).toEqual(weeks);

  // Deleting the one on top, in the smallest window: the question's buttons are in view.
  await page.setViewportSize({ width: 375, height: 667 });
  await press(page, 'More actions for Doubles, accents and a shuffle to finish');
  await page.getByRole('menuitem', { name: 'Delete' }).click();
  await expect(page.getByRole('button', { name: 'Cancel', exact: true })).toBeFocused();
  for (const name of ['Delete routine', 'Cancel']) {
    const box = await page.getByRole('button', { name, exact: true }).boundingBox();
    expect(box!.y, name).toBeGreaterThanOrEqual(0);
    expect(box!.y + box!.height, name).toBeLessThanOrEqual(await visibleBottom(page));
  }
  if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/delete-375x667.png` });
  await press(page, 'Cancel');

  // Its steps say where the drill began and is now.
  await page.getByRole('button', { name: /^Steps in Doubles/ }).click();
  await expect(list(page).getByText('70 → 110 BPM')).toBeVisible();
  await everySize('steps', ['Play again']);
  await page.getByRole('button', { name: /^Steps in Doubles/ }).click();

  // Another one left part way, then this one.
  for (const [name, shot] of [
    [many[2]!.name, 'another-left'],
    [/^Doubles/, 'left'],
  ] as const) {
    await page.setViewportSize({ width: 390, height: 844 });
    if (typeof name === 'string') await row(page, name).click();
    else {
      await press(page, 'Play again');
    }
    await expect(current(page)).toBeVisible();
    await expect(playButton(page)).toBeEnabled({ timeout: 20_000 });
    await page.goBack();
    await expect(top(page)).toHaveText(/^Doubles/);
    await everySize(shot, ['Play again', 'Resume']);
  }
});
