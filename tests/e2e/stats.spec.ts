/// <reference lib="dom" />
import type { Page } from '@playwright/test';
import { createAdminClient, findUserIdsByEmail } from '../../scripts/supabase-admin.ts';
import { appUrl, expect, signIn, signInEmailFor, test, type E2eUser } from './auth';
import { textSpillingOutOf } from './designPage';
import { freeSessionsOf, navLink, sessionsOf } from './practicePage';

// Units 16 and 17: every number on the Stats page is worked out on the device
// from the user's sessions and loops. These work the same numbers out again
// here, from the rows in the database and with none of the app's code, and
// expect the page to agree.

const admin = createAdminClient();
/** The seed user (`scripts/seed.ts`). Only read here, never changed. */
const DEMO_EMAIL = 'demo@drumpal.test';

/**
 * Every session of the user, loops', whole songs' (Unit 21), practice added by
 * hand (Unit 22) and free practice's (Unit 23), read with the service role. A
 * whole song's has no loop and no passes, and names its song; one added by hand
 * has neither, only a day; free practice's has neither a loop nor a song.
 */
async function everySessionOf(user: E2eUser) {
  const loopSessions = (await sessionsOf(user)).map((session) => ({
    ...session,
    song: null as { id: string; title: string } | null,
    outside: false,
    free: false,
  }));
  const freeSessions = (await freeSessionsOf(user)).map((row) => ({
    id: row.id,
    loop_id: null as string | null,
    started_at: row.started_at,
    duration_seconds: row.duration_seconds,
    // No speed: a free session has a BPM, which nothing on the Stats page shows.
    speed_ratio: 1,
    repeats: 0,
    song: null as { id: string; title: string } | null,
    outside: false,
    free: true,
  }));
  const { data, error } = await admin
    .from('song_sessions')
    .select(
      'id, song_id, source, started_at, duration_seconds, speed_ratio, song:songs!song_sessions_song_fkey(title)',
    )
    .eq('user_id', user.id)
    .order('started_at');
  if (error) throw error;
  const songSessions = data.map((row) => ({
    id: row.id,
    loop_id: null as string | null,
    started_at: row.started_at,
    duration_seconds: row.duration_seconds,
    speed_ratio: row.speed_ratio,
    repeats: 0,
    song: { id: row.song_id, title: row.song.title },
    outside: false,
    free: false,
  }));
  return [...loopSessions, ...songSessions, ...freeSessions, ...(await outsideSessionsOf(user))];
}

/**
 * The user's practice added by hand. Here, and only here, its day is made an
 * instant (local noon), so the oracle's day maths below takes it like any
 * session: the browser runs in this machine's zone, so noon is on that day.
 */
async function outsideSessionsOf(user: E2eUser) {
  const { data, error } = await admin
    .from('outside_practice')
    .select('id, practised_on, minutes')
    .eq('user_id', user.id)
    .order('practised_on');
  if (error) throw error;
  return data.map((row) => {
    const [year = 0, month = 1, day = 1] = row.practised_on.split('-').map(Number);
    return {
      id: row.id,
      loop_id: null as string | null,
      started_at: new Date(year, month - 1, day, 12).toISOString(),
      duration_seconds: row.minutes * 60,
      speed_ratio: 0,
      repeats: 0,
      song: null as { id: string; title: string } | null,
      outside: true,
      free: false,
    };
  });
}

type Session = Awaited<ReturnType<typeof everySessionOf>>[number];

/** The user's loops with their song, read with the service role. */
async function loopsWithSongOf(user: E2eUser) {
  const { data, error } = await admin
    .from('loops')
    .select('id, name, status, finished_at, created_at, song_id, song:songs!loops_song_fkey(title)')
    .eq('user_id', user.id);
  if (error) throw error;
  return data;
}
type LoopRow = Awaited<ReturnType<typeof loopsWithSongOf>>[number];

/**
 * Signs in as the seed user. The phone, tablet and desktop projects share that
 * one account, and a magic link made for it replaces the one before, so a
 * link another project has just overtaken is asked for again.
 */
async function signInAsSeedUser(page: Page, user: E2eUser, path: string) {
  for (let attempt = 1; ; attempt += 1) {
    const { link } = await signInEmailFor(user.email, appUrl(path));
    await page.goto(link);
    try {
      await page.waitForURL((url) => url.pathname === path && url.hash === '', { timeout: 10_000 });
      return;
    } catch (error) {
      if (attempt === 4) throw error;
    }
  }
}

/** The Period choice: a radio drawn by its label (SegmentedControl), so the label takes the press. */
async function choosePeriod(page: Page, label: 'Week' | 'Month' | 'All time') {
  await page
    .getByRole('radiogroup', { name: 'Period' })
    .locator('label')
    .filter({ hasText: new RegExp(`^${label}$`) })
    .click();
  await expect(page.getByRole('radio', { name: label })).toBeChecked();
}

// The expected numbers, from the rows -----------------------------------------

/** A whole number as the page writes it, whatever the browser's language: "999", "1,100". */
const countText = (count: number) => count.toLocaleString('en-US');

/** A total of play time as the page writes it: "45 min", "2 h", "1 h 5 min", "1,100 h"; "<1 min" under a minute. */
function minutesText(seconds: number): string {
  if (seconds > 0 && seconds < 60) return '<1 min';
  const minutes = Math.floor(seconds / 60);
  const hours = Math.floor(minutes / 60);
  if (hours === 0) return `${minutes} min`;
  return minutes % 60 === 0 ? `${countText(hours)} h` : `${countText(hours)} h ${minutes % 60} min`;
}

const daysText = (days: number) => (days === 1 ? '1 day' : `${countText(days)} days`);
const weeksText = (weeks: number) => (weeks === 1 ? '1 week' : `${countText(weeks)} weeks`);

/** Local midnight `days` before today (0: today's). */
function midnight(daysBack: number): Date {
  const now = new Date();
  return new Date(now.getFullYear(), now.getMonth(), now.getDate() - daysBack);
}

/** A local day as a number that sorts in date order and steps by one: days since 1970, local. */
function dayNumber(iso: string): number {
  const date = new Date(iso);
  return Math.round(Date.UTC(date.getFullYear(), date.getMonth(), date.getDate()) / 86_400_000);
}

const sum = (values: number[]) => values.reduce((total, value) => total + value, 0);

/** A local day number as a date, at midnight. */
const dateOfDay = (day: number) => {
  const utc = new Date(day * 86_400_000);
  return new Date(utc.getUTCFullYear(), utc.getUTCMonth(), utc.getUTCDate());
};

/**
 * The day the account being checked starts its week on, as `getDay()` numbers
 * it: Monday, the default, unless a test has set another in Settings (it puts
 * Monday back when it ends).
 */
let weekStartsOn = 1;
const WEEK_SPANS: Record<number, string> = { 0: 'Sunday to Saturday', 1: 'Monday to Sunday' };

/** The day number of the day that begins a day's week. */
const weekStartOf = (day: number) => day - ((dateOfDay(day).getDay() - weekStartsOn + 7) % 7);

const today = () => dayNumber(new Date().toISOString());

interface Totals {
  seconds: number;
  days: number;
  mastered: number;
}

/** Totals from `start` up to, not including, `end`. */
function totalsBetween(
  sessions: Session[],
  loops: LoopRow[],
  start: Date | null,
  end: Date | null,
) {
  const inside = (iso: string) => {
    const time = Date.parse(iso);
    return (start === null || time >= start.getTime()) && (end === null || time < end.getTime());
  };
  const counted = sessions.filter((session) => inside(session.started_at));
  return {
    seconds: sum(counted.map((session) => session.duration_seconds)),
    days: new Set(counted.map((session) => dayNumber(session.started_at))).size,
    mastered: loops.filter(
      (loop) => loop.status === 'finished' && loop.finished_at !== null && inside(loop.finished_at),
    ).length,
  };
}

type Period = 'week' | 'month';

/**
 * The lines under the three totals: how each compares with the period before,
 * null for no line. None at all when the period before has no practice in it.
 */
function changeTexts(now: Totals, before: Totals, period: Period) {
  if (before.days === 0) return { time: null, days: null, mastered: null };
  const than = `than the ${period} before`;
  const same = `Same as the ${period} before`;
  const count = (current: number, earlier: number) => {
    if (current === 0 && earlier === 0) return null;
    if (current === earlier) return same;
    const amount = Math.abs(current - earlier).toLocaleString('en');
    return `${amount} ${current > earlier ? 'more' : 'fewer'} ${than}`;
  };
  const time = () => {
    if (now.seconds === 0 && before.seconds === 0) return null;
    // Compared as shown: whole minutes, and "<1 min" against "0 min".
    const minutes = Math.floor(now.seconds / 60) - Math.floor(before.seconds / 60);
    const moved = minutes !== 0 ? minutes : Number(now.seconds > 0) - Number(before.seconds > 0);
    if (moved === 0) return same;
    const amount = minutes !== 0 ? minutesText(Math.abs(minutes) * 60) : '<1 min';
    return `${amount} ${moved > 0 ? 'more' : 'less'} ${than}`;
  };
  return {
    time: time(),
    days: count(now.days, before.days),
    mastered: count(now.mastered, before.mastered),
  };
}

/** The streak running now (ending today or yesterday) and the longest ever, in days. */
function streaks(sessions: Session[]) {
  const days = [...new Set(sessions.map((session) => dayNumber(session.started_at)))].sort(
    (a, b) => a - b,
  );
  let longest = 0;
  let run = 0;
  let previous: number | null = null;
  const runEndingOn = new Map<number, number>();
  for (const day of days) {
    run = previous !== null && day === previous + 1 ? run + 1 : 1;
    runEndingOn.set(day, run);
    longest = Math.max(longest, run);
    previous = day;
  }
  return { current: runEndingOn.get(today()) ?? runEndingOn.get(today() - 1) ?? 0, longest };
}

/**
 * The weekly streak running now (ending this week or last) and the longest
 * ever, in the account's calendar weeks, with a practice day in each.
 */
function weekStreaks(sessions: Session[]) {
  const mondays = [
    ...new Set(sessions.map((session) => weekStartOf(dayNumber(session.started_at)))),
  ].sort((a, b) => a - b);
  let longest = 0;
  let run = 0;
  let previous: number | null = null;
  const runEndingOn = new Map<number, number>();
  for (const monday of mondays) {
    run = previous !== null && monday === previous + 7 ? run + 1 : 1;
    runEndingOn.set(monday, run);
    longest = Math.max(longest, run);
    previous = monday;
  }
  const thisMonday = weekStartOf(today());
  return {
    current: runEndingOn.get(thisMonday) ?? runEndingOn.get(thisMonday - 7) ?? 0,
    longest,
  };
}

/** The Songs header's flame: the days running, and the weeks from two. */
function headerStreakText(sessions: Session[]): string {
  const days = streaks(sessions).current;
  const weeks = weekStreaks(sessions).current;
  const parts = [days > 0 ? daysText(days) : null, weeks >= 2 ? weeksText(weeks) : null];
  return `Practice streak: ${parts.filter((part) => part !== null).join(', ')}`;
}

/** One loop's working speed per practice day, oldest first: the percent with the most play time, the slower on a tie. */
function workingSpeeds(sessions: Session[], loopId: string) {
  const byDay = new Map<number, Map<number, number>>();
  for (const session of sessions.filter((each) => each.loop_id === loopId)) {
    const day = dayNumber(session.started_at);
    const percents = byDay.get(day) ?? new Map<number, number>();
    const percent = Math.round(session.speed_ratio * 100);
    percents.set(percent, (percents.get(percent) ?? 0) + session.duration_seconds);
    byDay.set(day, percents);
  }
  return [...byDay]
    .sort(([a], [b]) => a - b)
    .map(([, percents]) => {
      let best = { percent: 0, seconds: -1 };
      for (const [percent, seconds] of percents) {
        if (seconds > best.seconds || (seconds === best.seconds && percent < best.percent)) {
          best = { percent, seconds };
        }
      }
      return best.percent;
    });
}

/** A progress row's speed line: "70% → 85%, up 15", or the one speed after one day. */
function speedText(percents: number[]): string {
  const first = percents[0] ?? 0;
  const last = percents[percents.length - 1] ?? 0;
  if (percents.length < 2) return `${last}%`;
  const moved =
    last === first ? 'no change' : `${last > first ? 'up' : 'down'} ${Math.abs(last - first)}`;
  return `${first}% → ${last}%, ${moved}`;
}

// What the page shows ---------------------------------------------------------

const TOTAL_NAMES = ['time', 'days', 'mastered'] as const;

async function expectTotals(page: Page, expected: Totals) {
  await expect(page.getByTestId('total-time')).toHaveText(minutesText(expected.seconds));
  await expect(page.getByTestId('total-days')).toHaveText(countText(expected.days));
  await expect(page.getByTestId('total-mastered')).toHaveText(String(expected.mastered));
  // Three totals: "Loop passes" went in QA fix round 1.
  await expect(page.getByTestId('stats-totals').locator('dt')).toHaveCount(3);
}

/** Each total's change line, or that it has none. */
async function expectChanges(
  page: Page,
  expected: Record<(typeof TOTAL_NAMES)[number], string | null>,
) {
  for (const total of TOTAL_NAMES) {
    const line = page.getByTestId(`total-${total}-change`);
    const text = expected[total];
    if (text === null) await expect(line).toHaveCount(0);
    else await expect(line).toHaveText(text);
  }
}

const NO_CHANGES = { time: null, days: null, mastered: null };

/** Every loop that has a session, with what its progress row should say. */
async function expectLoopProgress(page: Page, sessions: Session[], loops: LoopRow[]) {
  const practised = loops.filter((loop) => sessions.some((each) => each.loop_id === loop.id));
  // Not vacuous: there are rows to check.
  expect(practised.length).toBeGreaterThan(0);
  const rows = page.getByTestId('loop-progress');
  await expect(rows).toHaveCount(Math.min(practised.length, 6));
  for (const loop of practised.slice(0, 6)) {
    const own = sessions.filter((each) => each.loop_id === loop.id);
    const percents = workingSpeeds(sessions, loop.id);
    const row = page.locator(`[data-testid="loop-progress"][data-loop="${loop.id}"]`);
    await expect(row.getByTestId('loop-progress-speed')).toHaveText(speedText(percents));
    await expect(row.getByTestId('loop-progress-time')).toHaveText(
      `· ${minutesText(sum(own.map((each) => each.duration_seconds)))} · ${daysText(percents.length)}`,
    );
    await expect(row.getByRole('link', { name: loop.name })).toHaveAttribute(
      'href',
      `/songs/${loop.song_id}/loops/${loop.id}`,
    );
  }
}

/**
 * "Where the time went" for a period that starts at `start`: each song's
 * minutes, most first, and free practice's (Unit 23) in a row of its own among
 * them, after any song with as much time.
 */
async function expectSongTimes(
  page: Page,
  sessions: Session[],
  loops: LoopRow[],
  start: Date | null,
) {
  const bySong = new Map<string, { title: string; seconds: number }>();
  let outsideSeconds = 0;
  let freeSeconds = 0;
  for (const session of sessions) {
    if (start !== null && Date.parse(session.started_at) < start.getTime()) continue;
    // Practice added by hand is a row of its own, after the songs (Unit 22).
    if (session.outside) {
      outsideSeconds += session.duration_seconds;
      continue;
    }
    // Free practice is a row of its own too, ranked among the songs (Unit 23).
    if (session.free) {
      freeSeconds += session.duration_seconds;
      continue;
    }
    // A whole song's session names its song; a loop's goes to its loop's.
    const loop = loops.find((each) => each.id === session.loop_id);
    const of = session.song ?? (loop ? { id: loop.song_id, title: loop.song.title } : null);
    if (!of) throw new Error(`session ${session.id} has no song`);
    const song = bySong.get(of.id) ?? { title: of.title, seconds: 0 };
    song.seconds += session.duration_seconds;
    bySong.set(of.id, song);
  }
  const songs = [...bySong.values()].sort(
    (a, b) => b.seconds - a.seconds || a.title.localeCompare(b.title),
  );
  const expected = songs.map((song) => `${song.title}${minutesText(song.seconds)}`);
  // The seed and the fixture below have five songs or fewer: no "Other" row.
  expect(expected.length).toBeLessThanOrEqual(5);
  if (outsideSeconds > 0) expected.push(`Outside the app${minutesText(outsideSeconds)}`);
  await expect(page.getByTestId('song-time')).toHaveText(expected);

  const list = page.getByRole('list', { name: 'Practice time by song' });
  if (freeSeconds === 0) {
    await expect(page.getByTestId('free-time')).toHaveCount(0);
    return;
  }
  // Every row in order: the songs and free practice by their time, then practice added by
  // hand (already last in `expected`), and nothing else.
  const rows = [...expected];
  const after = songs.findIndex((song) => song.seconds < freeSeconds);
  rows.splice(after === -1 ? songs.length : after, 0, `Free practice${minutesText(freeSeconds)}`);
  await expect(list.getByRole('listitem')).toHaveText(rows);
  await expect(page.getByTestId('free-time').getByRole('link')).toHaveAttribute(
    'href',
    '/practice',
  );
}

/** Play time per local day. */
function secondsPerDay(sessions: Session[]): Map<number, number> {
  const byDay = new Map<number, number>();
  for (const session of sessions) {
    const day = dayNumber(session.started_at);
    byDay.set(day, (byDay.get(day) ?? 0) + session.duration_seconds);
  }
  return byDay;
}

/** The records, or that there are none yet: they wait for a second practice day. */
async function expectRecords(page: Page, sessions: Session[]) {
  const byDay = secondsPerDay(sessions);
  if (byDay.size < 2) {
    await expect(page.getByRole('heading', { name: /^Records/ })).toHaveCount(0);
    for (const record of ['record-streak', 'record-week-streak', 'record-day', 'record-session']) {
      await expect(page.getByTestId(record)).toHaveCount(0);
    }
    return;
  }
  await expect(page.getByRole('heading', { name: 'Records All time' })).toBeVisible();
  await expect(page.getByTestId('record-streak')).toHaveText(daysText(streaks(sessions).longest));
  // The weekly record waits for a run of two weeks: one would only restate the week.
  const longestWeeks = weekStreaks(sessions).longest;
  if (longestWeeks < 2) await expect(page.getByTestId('record-week-streak')).toHaveCount(0);
  else await expect(page.getByTestId('record-week-streak')).toHaveText(weeksText(longestWeeks));
  await expect(page.getByTestId('record-day')).toHaveText(minutesText(Math.max(...byDay.values())));
  await expect(page.getByTestId('record-session')).toHaveText(
    minutesText(Math.max(...sessions.map((session) => session.duration_seconds))),
  );
}

/**
 * A date as the page writes it in Playwright's browser (en-US): "Nov 23", with
 * its year when that isn't this one (or when told).
 */
function dateText(date: Date, withYear = date.getFullYear() !== new Date().getFullYear()): string {
  return new Intl.DateTimeFormat('en-US', {
    day: 'numeric',
    month: 'short',
    ...(withYear ? { year: 'numeric' } : {}),
  }).format(date);
}

/**
 * The weeks the practice-days map spans, oldest first, each with its Monday,
 * days practised and play time: from the week of the first session to this
 * one, never more than 26.
 */
function heatmapWeeks(sessions: Session[]) {
  const byDay = secondsPerDay(sessions);
  const thisMonday = weekStartOf(today());
  const firstDay = Math.min(...byDay.keys(), today());
  const spanned = (thisMonday - weekStartOf(firstDay)) / 7 + 1;
  const count = Math.min(spanned, 26);
  return Array.from({ length: count }, (_, index) => {
    const monday = thisMonday - (count - 1 - index) * 7;
    const practised = [0, 1, 2, 3, 4, 5, 6]
      .map((weekday) => byDay.get(monday + weekday) ?? 0)
      .filter((seconds) => seconds > 0);
    return { monday, days: practised.length, seconds: sum(practised) };
  });
}

/** How many squares the map draws: each day from the first practised, or from its first Monday, to today. */
function heatmapSquares(sessions: Session[]) {
  const firstDay = Math.min(...secondsPerDay(sessions).keys(), today());
  return today() - Math.max(firstDay, heatmapWeeks(sessions)[0]!.monday) + 1;
}

/**
 * The two-week chart's caption, and everything the practice-days map says:
 * the weeks it spans beside its heading, the days practised in them, the best
 * calendar week (from the second practised day on) and the table of weeks
 * behind the picture.
 */
async function expectDayCounts(page: Page, sessions: Session[]) {
  const twoWeeks = totalsBetween(sessions, [], midnight(13), null);
  await expect(page.getByTestId('daily-summary')).toHaveText(
    `${minutesText(twoWeeks.seconds)} over ${twoWeeks.days} of the last 14 days.`,
  );

  const weeks = heatmapWeeks(sessions);
  await expect(
    page.getByRole('heading', {
      name: `Practice days ${weeks.length === 1 ? 'This week' : `Last ${weeks.length} weeks`}`,
    }),
  ).toBeVisible();
  // No square for a day before the first practised.
  await expect(page.getByTestId('practice-heatmap').locator('title')).toHaveCount(
    heatmapSquares(sessions),
  );
  const practised = sum(weeks.map((week) => week.days));
  await expect(page.getByTestId('heatmap-days')).toHaveText(
    `Practised on ${practised} ${practised === 1 ? 'day' : 'days'} ${weeks.length === 1 ? 'this week' : `in the last ${weeks.length} weeks`}.`,
  );

  const bestWeek = page.getByTestId('heatmap-best-week');
  if (practised < 2 || weeks.length === 1) {
    // The best week of one day would be that day again, and of one week that week.
    await expect(bestWeek).toHaveCount(0);
  } else {
    // The earlier of two equal weeks.
    const best = weeks.reduce((top, week) => (week.seconds > top.seconds ? week : top));
    await expect(bestWeek).toHaveText(
      `Best calendar week: ${minutesText(best.seconds)} over ${daysText(best.days)}, the week of ${dateText(dateOfDay(best.monday))}.`,
    );
  }

  // The picture's numbers for a screen reader: a row a week.
  const rows = page.getByRole('table', { name: 'Practice days by week' }).locator('tbody tr');
  await expect(rows.locator('th')).toHaveText(
    weeks.map((week) => dateText(dateOfDay(week.monday))),
  );
  await expect(rows.locator('td:nth-of-type(1)')).toHaveText(weeks.map((week) => `${week.days}`));
  await expect(rows.locator('td:nth-of-type(2)')).toHaveText(
    weeks.map((week) => minutesText(week.seconds)),
  );
}

/**
 * "Not practised lately": the active loops whose last session (or, never
 * practised, whose saving) was seven calendar days ago or more: the most
 * recently practised first, then those never practised by the most recently
 * saved, three at most; no block at all when there is none.
 */
async function expectNeglected(page: Page, sessions: Session[], loops: LoopRow[]) {
  const left = loops
    .filter((loop) => loop.status === 'active')
    .map((loop) => {
      const own = sessions.filter((each) => each.loop_id === loop.id);
      const last =
        own.length > 0 ? Math.max(...own.map((each) => Date.parse(each.started_at))) : null;
      // Since when it has been left alone: its latest session, or its saving.
      const since = last ?? Date.parse(loop.created_at);
      return {
        loop,
        practised: last !== null,
        since,
        days: today() - dayNumber(new Date(since).toISOString()),
      };
    })
    .filter((each) => each.days >= 7)
    .sort(
      (a, b) =>
        Number(!a.practised) - Number(!b.practised) ||
        b.since - a.since ||
        a.loop.id.localeCompare(b.loop.id),
    )
    .slice(0, 3);

  const items = page.getByTestId('neglected-loop');
  await expect(items).toHaveCount(left.length);
  const heading = page.getByRole('heading', { name: 'Not practised lately' });
  if (left.length === 0) {
    await expect(heading).toHaveCount(0);
    return;
  }
  await expect(heading).toBeVisible();
  expect(
    await items.evaluateAll((all) => all.map((item) => item.getAttribute('data-loop'))),
  ).toEqual(left.map((each) => each.loop.id));
  for (const { loop, practised, days } of left) {
    const item = page.locator(`[data-testid="neglected-loop"][data-loop="${loop.id}"]`);
    await expect(item.getByTestId('neglected-when')).toHaveText(
      practised
        ? `last practised ${countText(days)} days ago`
        : `not practised yet, saved ${countText(days)} days ago`,
    );
    await expect(item.getByText(loop.song.title, { exact: true })).toBeVisible();
    await expect(item.getByRole('link', { name: loop.name })).toHaveAttribute(
      'href',
      `/songs/${loop.song_id}/loops/${loop.id}`,
    );
  }
}

/** Every badge there is: three day streaks, three weekly, three of hours, two of passes, three of mastery. */
const BADGE_COUNT = 14;

/** The badges that should be earned, by their labels, in the page's order. */
function earnedBadges(sessions: Session[], loops: LoopRow[]): string[] {
  const { longest } = streaks(sessions);
  const { longest: longestWeeks } = weekStreaks(sessions);
  const hours = sum(sessions.map((session) => session.duration_seconds)) / 3600;
  const passes = sum(sessions.map((session) => session.repeats));
  const finished = loops.filter((loop) => loop.status === 'finished').length;
  const songs = new Map<string, boolean>();
  for (const loop of loops) {
    songs.set(loop.song_id, (songs.get(loop.song_id) ?? true) && loop.status === 'finished');
  }
  const songMastered = [...songs.values()].some(Boolean);
  const all: [label: string, earned: boolean][] = [
    ['3-day streak', longest >= 3],
    ['7-day streak', longest >= 7],
    ['30-day streak', longest >= 30],
    ['4-week streak', longestWeeks >= 4],
    ['12-week streak', longestWeeks >= 12],
    ['52-week streak', longestWeeks >= 52],
    ['1 hour practised', hours >= 1],
    ['10 hours practised', hours >= 10],
    ['50 hours practised', hours >= 50],
    ['100 passes', passes >= 100],
    ['1,000 passes', passes >= 1000],
    ['First loop mastered', finished >= 1],
    ['5 loops mastered', finished >= 5],
    ['Song mastered', songMastered],
  ];
  return all.filter(([, earned]) => earned).map(([label]) => label);
}

/** Everything on the page that doesn't follow the Period choice. */
async function expectWholePage(page: Page, sessions: Session[], loops: LoopRow[]) {
  const { current, longest } = streaks(sessions);
  await expect(page.getByTestId('streak-line')).toHaveText(
    `${current > 0 ? `On a ${countText(current)}-day streak.` : 'No streak running.'} ${
      current === longest ? 'Your longest yet.' : `Your longest is ${daysText(longest)}.`
    }`,
  );
  // The same in calendar weeks under it, once a weekly streak has reached two weeks.
  const weekly = weekStreaks(sessions);
  if (weekly.longest < 2) {
    await expect(page.getByTestId('week-streak-line')).toHaveCount(0);
  } else {
    await expect(page.getByTestId('week-streak-line')).toHaveText(
      `${
        weekly.current > 0
          ? `On a ${countText(weekly.current)}-week streak.`
          : 'No weekly streak running.'
      } ${
        weekly.current === weekly.longest
          ? 'Your longest yet.'
          : `Your longest is ${weeksText(weekly.longest)}.`
      }`,
    );
    await expect(page.getByTestId('week-streak-note')).toHaveText(
      `A week counts with one practice day in it, ${WEEK_SPANS[weekStartsOn]}.`,
    );
  }
  await expectDayCounts(page, sessions);
  // Sections the Period choice doesn't move say what they cover.
  await expect(page.getByRole('heading', { name: 'Loop progress All time' })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Badges All time' })).toBeVisible();
  await expectLoopProgress(page, sessions, loops);
  await expectNeglected(page, sessions, loops);
  await expectRecords(page, sessions);
  const earned = earnedBadges(sessions, loops);
  await expect(page.locator('[data-testid="badge"][data-earned="true"]')).toHaveText(earned);
  // Three more are "Next up"; the rest wait behind the disclosure.
  await expect(page.getByTestId('badge')).toHaveCount(Math.min(earned.length + 3, BADGE_COUNT));
  const showAll = page.getByRole('button', { name: 'Show all badges' });
  if (earned.length + 3 >= BADGE_COUNT) {
    // Nothing is left to wait behind it.
    await expect(showAll).toHaveCount(0);
    return;
  }
  await showAll.click();
  await expect(page.getByTestId('badge')).toHaveCount(BADGE_COUNT);
  await page.getByRole('button', { name: 'Show fewer badges' }).click();
}

test('every number on the seed user’s page is what their sessions in the database add up to @one-size', async ({
  page,
}) => {
  const [id] = await findUserIdsByEmail(admin, DEMO_EMAIL);
  if (!id) throw new Error(`${DEMO_EMAIL} is missing: run npm run db:seed`);
  const demo = { id, email: DEMO_EMAIL };
  const sessions = await everySessionOf(demo);
  // The seed logs sessions of every kind; a test on none would pass on zeros.
  expect(sessions.filter((session) => session.loop_id !== null).length).toBeGreaterThan(0);
  expect(sessions.filter((session) => session.song !== null).length).toBeGreaterThan(0);
  // ...and practice added by hand (Unit 22).
  expect(sessions.filter((session) => session.outside).length).toBeGreaterThan(0);
  expect(
    sessions.filter((session) => session.free).length,
    'The seed user has no free practice sessions (Unit 23): run npm run db:seed',
  ).toBeGreaterThan(0);
  const loops = await loopsWithSongOf(demo);

  await signInAsSeedUser(page, demo, '/stats');
  for (const [label, days] of [
    ['All time', null],
    ['Month', 30],
    ['Week', 7],
  ] as const) {
    await choosePeriod(page, label);
    const start = days === null ? null : midnight(days - 1);
    const totals = totalsBetween(sessions, loops, start, null);
    await expectTotals(page, totals);
    await expectSongTimes(page, sessions, loops, start);
    if (days === null || start === null) {
      await expectChanges(page, NO_CHANGES);
      continue;
    }
    // The period before: as many days, ending where this one starts.
    const before = totalsBetween(sessions, loops, midnight(2 * days - 1), start);
    // The seed practises in both periods before, so the lines are there to check.
    expect(before.days).toBeGreaterThan(0);
    await expectChanges(page, changeTexts(totals, before, days === 7 ? 'week' : 'month'));
  }
  await expectWholePage(page, sessions, loops);
  // The seed's longest session is Multi Track played through on the tab (Unit 21), named
  // by its song and source.
  const longest = sessions.reduce((top, each) =>
    each.duration_seconds > top.duration_seconds ? each : top,
  );
  expect(longest.song?.title).toBe('Multi Track');
  await expect(page.getByTestId('record-session-when')).toHaveText(
    /^Multi Track · Played through, /,
  );
  // The seed leaves "Single bar" alone for 19 days, so the page names it.
  // (`expectNeglected` has checked its days against the rows.)
  await expect(
    page.getByTestId('neglected-loop').getByRole('link', { name: 'Single bar' }),
  ).toBeVisible();
});

/** The longest text the database takes for a loop's name and a song's title, with no space to break at. */
const LONG_LOOP_NAME = 'Paradiddlediddle'.repeat(7).slice(0, 100);
const LONG_SONG_TITLE = 'Supercalifragilistic'.repeat(15);

/**
 * Two songs by the service role. "Verse" has a week of work with, yesterday,
 * ten minutes at 80% and then a minute's try at 100%; a finished loop; and a
 * loop and a song with names as long as they come.
 */
async function seedPractice(user: E2eUser) {
  const song = async (title: string) => {
    const songId = crypto.randomUUID();
    const inserted = await admin.from('songs').insert({
      id: songId,
      user_id: user.id,
      title,
      artist: 'Fixture',
      file_path: `${user.id}/${songId}.gp`,
      file_hash: crypto.randomUUID().replaceAll('-', '').padEnd(64, '0'),
      original_tempo: 120,
      bar_count: 16,
    });
    if (inserted.error) throw inserted.error;
    return songId;
  };
  const [statsSong, longSong] = [await song('Stats Song'), await song(LONG_SONG_TITLE)];
  const [verse, done, long] = [crypto.randomUUID(), crypto.randomUUID(), crypto.randomUUID()];
  const loops = await admin.from('loops').insert([
    { id: verse, user_id: user.id, song_id: statsSong, name: 'Verse', start_bar: 1, end_bar: 2 },
    { id: done, user_id: user.id, song_id: statsSong, name: 'Done', start_bar: 3, end_bar: 4 },
    {
      id: long,
      user_id: user.id,
      song_id: longSong,
      name: LONG_LOOP_NAME,
      start_bar: 1,
      end_bar: 2,
    },
  ]);
  if (loops.error) throw loops.error;
  const finished = await admin.from('loops').update({ status: 'finished' }).eq('id', done);
  if (finished.error) throw finished.error;

  // Local noon, so no session sits near a midnight whatever time the test runs.
  const noon = (daysBack: number, minutes = 0) => {
    const day = midnight(daysBack);
    return new Date(day.getFullYear(), day.getMonth(), day.getDate(), 12, minutes).toISOString();
  };
  const row = (
    loop_id: string,
    started_at: string,
    duration_seconds: number,
    speed_ratio: number,
    repeats: number,
  ) => ({
    id: crypto.randomUUID(),
    user_id: user.id,
    loop_id,
    started_at,
    duration_seconds,
    speed_ratio,
    repeats,
  });
  const sessions = await admin.from('practice_sessions').insert([
    row(verse, noon(9), 420, 0.6, 12),
    row(verse, noon(2), 300, 0.7, 10),
    row(verse, noon(1), 600, 0.8, 20),
    row(verse, noon(1, 15), 60, 1, 2),
    row(done, noon(40), 540, 0.95, 14),
    row(done, noon(1, 30), 360, 1, 11),
    // Today, as long as the clock allows: not after now, or the server would refuse it as ahead.
    row(long, midnight(0).toISOString(), 240, 0.65, 8),
  ]);
  if (sessions.error) throw sessions.error;
  return { verse };
}

// Unit 23: free practice (the metronome with no song) counts in everything about time,
// and has a row of its own where the time went; nothing about loops moves.
test('free practice counts in the time, the days and the streak, in a row of its own @one-size', async ({
  page,
  user,
}) => {
  await seedPractice(user);
  const noon = (daysBack: number) => {
    const day = midnight(daysBack);
    return new Date(day.getFullYear(), day.getMonth(), day.getDate(), 12).toISOString();
  };
  // Three days with nothing but free practice, joining the songs' days into one run; the
  // longest of them is the user's longest session, and the most time of any row.
  const free = await admin.from('free_sessions').insert(
    [
      { daysBack: 3, seconds: 2400, bpm: 104 },
      { daysBack: 4, seconds: 480, bpm: 92 },
      { daysBack: 5, seconds: 45, bpm: 80 },
    ].map(({ daysBack, seconds, bpm }) => ({
      user_id: user.id,
      started_at: noon(daysBack),
      duration_seconds: seconds,
      bpm,
      beats_per_bar: 6,
      beat_unit: 8,
    })),
  );
  if (free.error) throw free.error;

  await signIn(page, user, '/');
  // Today back to five days ago: the three free days carry the streak through. And the weeks
  // (weekly streaks, merged with Unit 22): those six days with the session nine days ago are
  // two calendar weeks running or three, by the weekday this runs on.
  const header = headerStreakText(await everySessionOf(user));
  expect(header).toMatch(/^Practice streak: 6 days, [23] weeks$/);
  await expect(page.getByTestId('streak')).toHaveText(header);

  await navLink(page, 'Stats').click();
  await choosePeriod(page, 'All time');
  const sessions = await everySessionOf(user);
  expect(sessions.filter((session) => session.free)).toHaveLength(3);
  const loops = await loopsWithSongOf(user);
  await expectTotals(page, totalsBetween(sessions, loops, null, null));
  await expectSongTimes(page, sessions, loops, null);
  await expectWholePage(page, sessions, loops);
  // 40 minutes to the click: the longest session, named for what it was, and the first row.
  await expect(page.getByTestId('record-session')).toHaveText('40 min');
  await expect(page.getByTestId('record-session-when')).toHaveText(/^Free practice, /);
  await expect(
    page.getByRole('list', { name: 'Practice time by song' }).getByRole('listitem').first(),
  ).toHaveText('Free practice48 min');

  await choosePeriod(page, 'Week');
  const weekStart = midnight(6);
  await expectTotals(page, totalsBetween(sessions, loops, weekStart, null));
  await expectSongTimes(page, sessions, loops, weekStart);
});

// The latest Sunday and the Saturday before it are one Monday week and two Sunday weeks,
// whatever day this runs on: so the weekly streak is there only once the week starts on Sunday.
test('with the week set to start on Sunday, every weekly number is counted in Sunday weeks, on every device @one-size', async ({
  page,
  user,
  browser,
}) => {
  const sinceSunday = new Date().getDay();
  const loop = await addLoop(user, await addSong(user, 'Weekender'), 'Fill');
  // Today's at the day's first instant: never ahead of the clock.
  await addSession(user, loop, sinceSunday === 0 ? midnight(0) : noonOf(sinceSunday), 600, 0.7, 5);
  await addSession(user, loop, noonOf(sinceSunday + 1), 600, 0.7, 5);
  const sessions = await everySessionOf(user);
  const loops = await loopsWithSongOf(user);

  await signIn(page, user, '/stats');
  await expectWholePage(page, sessions, loops);
  await expect(page.getByTestId('week-streak-line')).toHaveCount(0);
  const mondayLetter = page.getByTestId('heatmap-weekday').first();
  await expect(mondayLetter).toHaveText('M');
  const mondayRow = Number(await mondayLetter.getAttribute('y'));

  await navLink(page, 'Settings').click();
  const week = page.getByRole('radiogroup', { name: 'Week starts on' });
  await expect(week.getByRole('radio', { name: 'Monday' })).toBeChecked();
  await week.getByRole('radio', { name: 'Sunday' }).check();
  await page.getByRole('button', { name: 'Save settings' }).click();
  await expect(page.getByRole('status').filter({ hasText: 'Saved' })).toBeVisible();
  const saved = await admin
    .from('user_settings')
    .select('week_starts_on')
    .eq('user_id', user.id)
    .single();
  if (saved.error) throw saved.error;
  expect(saved.data.week_starts_on).toBe(0);

  weekStartsOn = 0;
  const phoneContext = await browser.newContext();
  try {
    await navLink(page, 'Stats').click();
    await expect(page.getByTestId('week-streak-line')).toHaveText(
      'On a 2-week streak. Your longest yet.',
    );
    await expectWholePage(page, sessions, loops);
    // Sunday has the map's top row now: Monday's letter is one row (13 units) down.
    await expect(mondayLetter).toHaveText('M');
    expect(Number(await mondayLetter.getAttribute('y'))).toBe(mondayRow + 13);
    await navLink(page, 'Songs').click();
    await expect(page.getByTestId('streak')).toHaveText(headerStreakText(sessions));
    // After the days it begins with a comma only a screen reader gets.
    await expect(page.getByTestId('streak-weeks')).toContainText('2 weeks');

    // A second device, which has never read the setting: Sunday weeks from its first drawing.
    const phone = await phoneContext.newPage();
    await signIn(phone, user, '/stats');
    await expectWholePage(phone, sessions, loops);
    await navLink(phone, 'Settings').click();
    await expect(
      phone
        .getByRole('radiogroup', { name: 'Week starts on' })
        .getByRole('radio', { name: 'Sunday' }),
    ).toBeChecked();
  } finally {
    weekStartsOn = 1;
    await phoneContext.close();
  }
});

test('a try at full speed is not a day at full speed, and nothing overflows', async ({
  page,
  user,
}) => {
  const { verse } = await seedPractice(user);
  await signIn(page, user, '/');
  // Today, yesterday and the day before, in the Songs header; and the weeks they make with the
  // session nine days ago, which depends on the weekday this runs on.
  const header = headerStreakText(await everySessionOf(user));
  expect(header).toMatch(/^Practice streak: 3 days, [23] weeks$/);
  await expect(page.getByTestId('streak')).toHaveText(header);

  await navLink(page, 'Stats').click();
  await choosePeriod(page, 'All time');
  await expect(page).toHaveURL(/\/stats\?range=all$/);
  const sessions = await everySessionOf(user);
  const loops = await loopsWithSongOf(user);
  await expectTotals(page, totalsBetween(sessions, loops, null, null));
  await expectSongTimes(page, sessions, loops, null);
  await expectWholePage(page, sessions, loops);

  // Every loop here is finished or was practised this week: nothing is named as left.
  await expect(page.getByTestId('neglected-loop')).toHaveCount(0);
  // Three practice days, so the records are listed: the streak's two ends, the session's loop.
  await expect(page.getByTestId('record-streak-when')).toContainText('–');
  await expect(page.getByTestId('record-session-when')).toHaveText(/^Verse, /);

  // The week leaves out the sessions 9 and 40 days ago: 26 minutes on three
  // days, against the 7 minutes of nine days ago in the week before.
  await choosePeriod(page, 'Week');
  await expect(page.getByTestId('total-time')).toHaveText('26 min');
  await expectChanges(page, {
    time: '19 min more than the week before',
    days: '2 more than the week before',
    mastered: '1 more than the week before',
  });
  // The month before has only the session 40 days ago.
  await choosePeriod(page, 'Month');
  const month = totalsBetween(sessions, loops, midnight(29), null);
  const monthBefore = totalsBetween(sessions, loops, midnight(59), midnight(29));
  await expectTotals(page, month);
  await expectChanges(page, changeTexts(month, monthBefore, 'month'));
  await expect(page.getByTestId('total-time-change')).toHaveText(
    '24 min more than the month before',
  );

  // Unit 17's acceptance. Yesterday on "Verse": ten minutes at 80%, one at 100%.
  const row = page.locator(`[data-testid="loop-progress"][data-loop="${verse}"]`);
  await expect(row.getByTestId('loop-progress-speed')).toHaveText('60% → 80%, up 20');
  await expect(row.getByTestId('loop-progress-time')).toHaveText('· 23 min · 3 days');
  await expect(page.getByTestId('speed-chart')).toHaveCount(0);
  await row.getByRole('button', { name: 'Chart of Verse' }).click();
  const chart = page.getByRole('img', {
    name: /^Speed of Verse over 3 practice days: from 60% on .+ to 80% on .+\.$/,
  });
  await expect(chart).toBeVisible();
  await expect(page.getByTestId('speed-point')).toHaveCount(3);
  expect(
    await page
      .getByTestId('speed-point')
      .evaluateAll((points) => points.map((point) => point.getAttribute('data-percent'))),
  ).toEqual(['60', '70', '80']);
  // The numbers are on the picture, not only behind it: each point's percent and the days' dates.
  await expect(chart.locator('text', { hasText: /^80%$/ })).toHaveCount(1);
  await expect(chart.locator('text', { hasText: /^60%$/ })).toHaveCount(1);

  // Names as long as the database takes neither widen the page nor run out of their rows.
  await expect(page.getByRole('link', { name: LONG_LOOP_NAME })).toBeVisible();
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
    ),
    'sideways page scroll',
  ).toBeLessThanOrEqual(0);
  expect(await textSpillingOutOf(page.getByRole('main'))).toEqual([]);

  // A row's name goes to the loop's practice screen.
  await row.getByRole('link', { name: 'Verse' }).click();
  await expect(page).toHaveURL(new RegExp(`/loops/${verse}$`));
});

test('a new user sees the one empty state', async ({ page, user }) => {
  await signIn(page, user, '/stats');
  await expect(page.getByText(/^No practice yet/)).toBeVisible();
  await expect(page.getByRole('link', { name: 'Go to Songs' })).toBeVisible();
  await expect(page.getByTestId('stats-totals')).toHaveCount(0);
  await expect(page.getByRole('img')).toHaveCount(0);
});

// Unit 17 Test: fixtures put in by the service role, for the states the two above don't reach.

async function addSong(user: E2eUser, title: string): Promise<string> {
  const songId = crypto.randomUUID();
  const inserted = await admin.from('songs').insert({
    id: songId,
    user_id: user.id,
    title,
    artist: 'Fixture',
    file_path: `${user.id}/${songId}.gp`,
    file_hash: crypto.randomUUID().replaceAll('-', '').padEnd(64, '0'),
    original_tempo: 120,
    bar_count: 16,
  });
  if (inserted.error) throw inserted.error;
  return songId;
}

async function addLoop(user: E2eUser, songId: string, name: string): Promise<string> {
  const id = crypto.randomUUID();
  const inserted = await admin
    .from('loops')
    .insert({ id, user_id: user.id, song_id: songId, name, start_bar: 1, end_bar: 2 });
  if (inserted.error) throw inserted.error;
  return id;
}

async function addSession(
  user: E2eUser,
  loopId: string,
  startedAt: Date,
  seconds: number,
  speedRatio: number,
  repeats: number,
) {
  const inserted = await admin.from('practice_sessions').insert({
    id: crypto.randomUUID(),
    user_id: user.id,
    loop_id: loopId,
    started_at: startedAt.toISOString(),
    duration_seconds: seconds,
    speed_ratio: speedRatio,
    repeats,
  });
  if (inserted.error) throw inserted.error;
}

/** Local noon `daysBack` days ago: clear of midnight whenever the test runs. */
function noonOf(daysBack: number): Date {
  const day = midnight(daysBack);
  return new Date(day.getFullYear(), day.getMonth(), day.getDate(), 12);
}

const sidewaysScroll = (page: Page) =>
  page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);

/**
 * Whatever is hidden from the eye but takes room in the page all the same: each `sr-only` element
 * in `main` wider than its 1 px box. A `<table>` is: it grows to its cells whatever width it is
 * given, and with `sr-only`'s `nowrap` that is every heading in a line, which only stays inside
 * a 320 px window while the machine's font is narrow (20 batch 9, Copilot review: 29 px of
 * sideways scroll on CI's Linux fonts, none on Windows'). A width, so no font decides it.
 */
const hiddenTextTakingRoom = (page: Page) =>
  page.evaluate(() =>
    Array.from(document.querySelectorAll('main .sr-only'))
      .filter((element) => element.getBoundingClientRect().width > 1.5)
      .map(
        (element) =>
          `${element.tagName.toLowerCase()} "${(element.textContent ?? '').slice(0, 30)}": ${Math.round(element.getBoundingClientRect().width)} px`,
      ),
  );

// Plan, QA focus "one session ever": day one must not read as a failure.
test('after one session ever, every section speaks from that session', async ({ page, user }) => {
  const loop = await addLoop(user, await addSong(user, 'First Song'), 'First Loop');
  // Today's first instant: never after now, which the server would refuse.
  await addSession(user, loop, midnight(0), 300, 0.8, 12);
  const sessions = await everySessionOf(user);
  expect(sessions).toHaveLength(1);
  const loops = await loopsWithSongOf(user);

  await signIn(page, user, '/stats');
  await expectTotals(page, { seconds: 300, days: 1, mastered: 0 });
  // Nothing before this week to compare with: no "5 min more than the week before".
  await expectChanges(page, NO_CHANGES);
  await expectSongTimes(page, sessions, loops, midnight(6));
  await expectWholePage(page, sessions, loops);
  await expect(page.getByTestId('streak-line')).toHaveText('On a 1-day streak. Your longest yet.');
  // The map is that one day, and neither a best week nor records restate the one day.
  await expect(page.getByTestId('heatmap-days')).toHaveText('Practised on 1 day this week.');
  await expect(page.getByTestId('heatmap-best-week')).toHaveCount(0);
  await expect(page.getByRole('heading', { name: /^Records/ })).toHaveCount(0);
  await expect(page.getByTestId('neglected-loop')).toHaveCount(0);

  // One practice day: the speed alone, no arrow; no list to open.
  await expect(page.getByTestId('loop-progress-speed')).toHaveText('80%');
  await expect(page.getByTestId('loop-progress-time')).toHaveText('· 5 min · 1 day');
  await expect(page.getByRole('button', { name: /^Show all \d+ loops$/ })).toHaveCount(0);
  await page.getByRole('button', { name: 'Chart of First Loop' }).click();
  await expect(
    page.getByRole('img', { name: /^Speed of First Loop: 80% on .+, its one practice day\.$/ }),
  ).toBeVisible();
  await expect(page.getByTestId('speed-point')).toHaveCount(1);

  await expect(page.getByText(/^None earned yet/)).toBeVisible();
  await expect(page.getByRole('list', { name: 'Next up' }).getByRole('listitem')).toHaveCount(3);

  expect(await sidewaysScroll(page), 'sideways page scroll').toBeLessThanOrEqual(0);
  expect(await textSpillingOutOf(page.getByRole('main'))).toEqual([]);
});

test('seven songs and loops: five songs then Other (a lone sixth by name), six loops then "Show all", one chart at a time', async ({
  page,
  user,
}) => {
  // Song A was practised yesterday and longest, Song G seven days ago and least.
  const letters = ['A', 'B', 'C', 'D', 'E', 'F', 'G'];
  const loopIds: string[] = [];
  const songIds: string[] = [];
  for (const [index, letter] of letters.entries()) {
    const song = await addSong(user, `Song ${letter}`);
    const loop = await addLoop(user, song, `Loop ${letter}`);
    songIds.push(song);
    await addSession(user, loop, noonOf(index + 1), (7 - index) * 120, 0.6 + index * 0.05, 3);
    loopIds.push(loop);
  }
  expect(await sessionsOf(user)).toHaveLength(7);

  await signIn(page, user, '/stats');
  await choosePeriod(page, 'All time');
  await expect(page.getByTestId('total-time')).toHaveText('56 min');
  // 14, 12, 10, 8 and 6 minutes, then Songs F and G together.
  await expect(page.getByTestId('song-time')).toHaveText([
    'Song A14 min',
    'Song B12 min',
    'Song C10 min',
    'Song D8 min',
    'Song E6 min',
    'Other (2 songs)6 min',
  ]);
  // The bars are measured against the longest named song, and "Other" with them: never the scale.
  expect(
    await page
      .getByTestId('song-bar')
      .evaluateAll((bars) => bars.map((bar) => (bar as HTMLElement).style.width)),
  ).toEqual(['100%', '85.71%', '71.43%', '57.14%', '42.86%', '42.86%']);
  // The week is today and the six days before: Song G, seven days ago, has no time in it.
  await choosePeriod(page, 'Week');
  await expect(page.getByTestId('total-time')).toHaveText('54 min');
  await expect(page.getByTestId('song-time')).toHaveText([
    'Song A14 min',
    'Song B12 min',
    'Song C10 min',
    'Song D8 min',
    'Song E6 min',
    // One song past the fifth is named: "Other (1 song)" was a row that hid one name (20, batch 9).
    'Song F4 min',
  ]);
  await expect(page.getByRole('link', { name: 'Song F' })).toHaveAttribute(
    'href',
    `/songs/${songIds[5]}`,
  );
  await expect(page.getByTestId('song-time').filter({ hasText: /^Other/ })).toHaveCount(0);

  // Loop G was last practised seven days ago: named as left, with its song and a way to it.
  const left = page.getByTestId('neglected-loop');
  await expect(left).toHaveCount(1);
  await expect(left.getByTestId('neglected-when')).toHaveText('last practised 7 days ago');
  await expect(left.getByText('Song G', { exact: true })).toBeVisible();
  await expect(left.getByRole('link', { name: 'Loop G' })).toHaveAttribute(
    'href',
    `/songs/${songIds[6]}/loops/${loopIds[6]}`,
  );

  // Six loops, last practised first; the seventh behind one button that keeps focus.
  const rows = page.getByTestId('loop-progress');
  const names = () => rows.getByRole('link').allTextContents();
  await expect(rows).toHaveCount(6);
  expect(await names()).toEqual(['Loop A', 'Loop B', 'Loop C', 'Loop D', 'Loop E', 'Loop F']);
  const showAll = page.getByRole('button', { name: 'Show all 7 loops' });
  await showAll.focus();
  await page.keyboard.press('Enter');
  await expect(rows).toHaveCount(7);
  expect((await names())[6]).toBe('Loop G');
  const showFewer = page.getByRole('button', { name: 'Show fewer', exact: true });
  await expect(showFewer).toBeFocused();
  await expect(showFewer).toHaveAttribute('aria-expanded', 'true');

  // One chart at a time, and the period leaves it open.
  await page.getByRole('button', { name: 'Chart of Loop A' }).click();
  await expect(page.getByRole('img', { name: /^Speed of Loop A: 60% on / })).toBeVisible();
  const chartOfG = page.getByRole('button', { name: 'Chart of Loop G' });
  await chartOfG.click();
  await expect(page.getByTestId('speed-chart')).toHaveCount(1);
  await expect(page.getByRole('img', { name: /^Speed of Loop G: 90% on / })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Chart of Loop A' })).toHaveAttribute(
    'aria-expanded',
    'false',
  );
  await choosePeriod(page, 'Month');
  await expect(chartOfG).toHaveAttribute('aria-expanded', 'true');
  await expect(rows).toHaveCount(7);

  // The numbers behind each graphic are there for a screen reader: a row a day, a row a point.
  await expect(
    page.getByRole('table', { name: 'Minutes practised per day' }).locator('tbody tr'),
  ).toHaveCount(14);
  await expect(
    page.getByRole('table', { name: 'Speed of Loop G on each practice day' }).locator('tbody tr'),
  ).toHaveText([/90%\s*2 min$/]);

  // With everything open nothing widens the page or leaves its box, at this size.
  await page.getByRole('button', { name: 'Show all badges' }).click();
  await expect(page.getByTestId('badge')).toHaveCount(BADGE_COUNT);
  expect(await sidewaysScroll(page), 'sideways page scroll').toBeLessThanOrEqual(0);
  expect(await textSpillingOutOf(page.getByRole('main'))).toEqual([]);

  // "Show fewer" takes the seventh row and its chart away again.
  await showFewer.click();
  await expect(rows).toHaveCount(6);
  await expect(page.getByTestId('speed-chart')).toHaveCount(0);

  // A song's bar goes to the song.
  await page.getByRole('link', { name: 'Song A' }).click();
  await expect(page).toHaveURL(/\/songs\/[0-9a-f-]{36}$/);
});

// 17 QA (after fix round 1), issue 1: longest left first, loops dropped months
// ago held "Not practised lately" for good and one left last week never showed.
test('the loop that slipped last week is named before ones dropped months ago, three at most @one-size', async ({
  page,
  user,
}) => {
  const song = await addSong(user, 'Left Song');
  // In the order they were saved, which is not the order they are named in.
  const left: [name: string, daysBack: number][] = [
    ['Dropped in winter', 300],
    ['Slipped last week', 9],
    ['Dropped in spring', 200],
    ['Dropped in summer', 100],
    ['Still going', 1],
  ];
  for (const [name, daysBack] of left) {
    await addSession(user, await addLoop(user, song, name), noonOf(daysBack), 300, 0.7, 5);
  }
  const sessions = await everySessionOf(user);
  expect(sessions).toHaveLength(left.length);

  await signIn(page, user, '/stats');
  const items = page.getByTestId('neglected-loop');
  await expect(items.getByRole('link')).toHaveText([
    'Slipped last week',
    'Dropped in summer',
    'Dropped in spring',
  ]);
  await expect(items.getByTestId('neglected-when')).toHaveText([
    'last practised 9 days ago',
    'last practised 100 days ago',
    'last practised 200 days ago',
  ]);
  // And by the rows, worked out here.
  await expectNeglected(page, sessions, await loopsWithSongOf(user));
});

interface DrawnText {
  text: string;
  left: number;
  right: number;
  top: number;
  bottom: number;
}

/** The text drawn in the charts matched by `selector`: each one's words and box on screen. */
const chartTexts = (page: Page, selector: string): Promise<DrawnText[]> =>
  page.locator(`${selector} text`).evaluateAll((texts) =>
    texts.map((text) => {
      const box = text.getBoundingClientRect();
      return {
        text: text.textContent ?? '',
        left: box.left,
        right: box.right,
        top: box.top,
        bottom: box.bottom,
      };
    }),
  );

/** Pairs of texts whose boxes share any area (touching edges don't count), as "a / b". */
function overlapping(texts: DrawnText[]): string[] {
  const pairs: string[] = [];
  texts.forEach((a, index) => {
    for (const b of texts.slice(index + 1)) {
      if (a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom) {
        pairs.push(`${a.text} / ${b.text}`);
      }
    }
  });
  return pairs;
}

// 17 QA issue 1: a loop practised on hundreds of days drew a band of dots with
// its percents over it and one date under another.
test('a year of practice days on one loop draws a line with three days marked and two dates, readable at 390 px', async ({
  page,
  user,
}) => {
  const DAYS = 365;
  const loop = await addLoop(user, await addSong(user, 'Year Song'), 'Year Loop');
  // Oldest first, yesterday last: 50% up to 100% on the 300th day, then 95%.
  const percentOn = (index: number) => (index <= 300 ? 50 + Math.round(index / 6) : 95);
  const inserted = await admin.from('practice_sessions').insert(
    Array.from({ length: DAYS }, (_, index) => ({
      id: crypto.randomUUID(),
      user_id: user.id,
      loop_id: loop,
      started_at: noonOf(DAYS - index).toISOString(),
      duration_seconds: 600,
      speed_ratio: percentOn(index) / 100,
      repeats: 20,
    })),
  );
  if (inserted.error) throw inserted.error;
  const sessions = await everySessionOf(user);
  expect(sessions).toHaveLength(DAYS);
  const loops = await loopsWithSongOf(user);

  await signIn(page, user, '/stats');
  await choosePeriod(page, 'All time');
  await expectTotals(page, totalsBetween(sessions, loops, null, null));
  await expectWholePage(page, sessions, loops);
  const row = page.locator(`[data-testid="loop-progress"][data-loop="${loop}"]`);
  await expect(row.getByTestId('loop-progress-speed')).toHaveText('50% → 95%, up 45');

  await row.getByRole('button', { name: 'Chart of Year Loop' }).click();
  const chart = page.getByRole('img', {
    name: /^Speed of Year Loop over 365 practice days: from 50% on .+ to 95% on .+\.$/,
  });
  const first = noonOf(DAYS);
  const last = noonOf(1);
  const withYear = first.getFullYear() !== last.getFullYear();

  const expectReadableChart = async (size: string) => {
    await expect(chart, size).toBeVisible();
    // The line, and a dot only on the first day, the best and the last: no band of 365.
    await expect(chart.locator('path'), size).toHaveCount(1);
    expect(
      await page
        .getByTestId('speed-point')
        .evaluateAll((points) => points.map((point) => point.getAttribute('data-percent'))),
      size,
    ).toEqual(['50', '100', '95']);
    await expect(page.getByTestId('speed-label'), size).toHaveText(['50%', '100%', '95%']);
    // Both ends dated, each with its year only when the two differ in year.
    await expect(page.getByTestId('speed-date'), size).toHaveText([
      dateText(first, withYear),
      dateText(last, withYear),
    ]);
    const texts = await chartTexts(page, '[data-testid="speed-chart"]');
    // Not vacuous: two axis percents, three points' percents, two dates.
    expect(texts, size).toHaveLength(7);
    expect(overlapping(texts), `${size}: chart texts drawn over one another`).toEqual([]);
    // Every chart on the page, at this width: no text under 10 px tall.
    const all = await chartTexts(page, 'main svg[role="img"]');
    expect(all.length, size).toBeGreaterThan(texts.length);
    expect(
      all
        .filter((each) => each.bottom - each.top < 10)
        .map((each) => `${each.text}: ${each.bottom - each.top}`),
      `${size}: chart text under 10 px`,
    ).toEqual([]);
    expect(await sidewaysScroll(page), `${size}: sideways page scroll`).toBeLessThanOrEqual(0);
  };

  await expectReadableChart('this size');
  // The table behind the picture still has every day.
  await expect(
    page
      .getByRole('table', { name: 'Speed of Year Loop on each practice day' })
      .locator('tbody tr'),
  ).toHaveCount(DAYS);
  // And at a phone's width, whatever the project's: the chart is smallest there.
  await page.setViewportSize({ width: 390, height: 844 });
  await expectReadableChart('390 px');
});

// 17 QA round 1 (Unit 20, batch 9): a 26-week map is 351 px at its smallest, which under 358 px
// of page scrolls in its own box, and it opened on its oldest week with today off the edge.
test('on a 320 px phone a 26-week practice-days map opens on its newest week, today on show', async ({
  page,
  user,
}) => {
  const loop = await addLoop(user, await addSong(user, 'Old Song'), 'Old Loop');
  // Practised today and 200 days ago: the map spans its longest, 26 weeks.
  await addSession(user, loop, noonOf(200), 600, 0.6, 5);
  await addSession(user, loop, midnight(0), 600, 0.7, 5);
  await page.setViewportSize({ width: 320, height: 640 });
  await signIn(page, user, '/stats');
  await expect(page.getByRole('heading', { name: 'Practice days Last 26 weeks' })).toBeVisible();

  const map = page.getByTestId('practice-heatmap');
  const box = map.locator('xpath=..');
  const scroll = () =>
    box.evaluate((element) => ({
      left: element.scrollLeft,
      furthest: element.scrollWidth - element.clientWidth,
    }));
  // The map is wider than its box here, or the test would prove nothing.
  expect((await scroll()).furthest).toBeGreaterThan(20);
  expect((await scroll()).left).toBeCloseTo((await scroll()).furthest, 0);

  // Today's ring is inside the box, on screen; the page itself doesn't scroll sideways.
  const boxEdges = (await box.boundingBox())!;
  const todayEdges = (await map.getByTestId('heatmap-today').boundingBox())!;
  expect(todayEdges.x).toBeGreaterThanOrEqual(boxEdges.x);
  expect(todayEdges.x + todayEdges.width).toBeLessThanOrEqual(boxEdges.x + boxEdges.width + 0.5);
  expect(await sidewaysScroll(page)).toBeLessThanOrEqual(0);
  // Nor would it in a wider font: the tables behind the charts take no room.
  await expect(page.getByRole('table')).toHaveCount(2);
  expect(await hiddenTextTakingRoom(page)).toEqual([]);

  // Scrolled back by the reader, it stays there when the page draws again (another period).
  await box.evaluate((element) => {
    element.scrollLeft = 0;
  });
  await choosePeriod(page, 'Month');
  expect((await scroll()).left).toBe(0);
});

// Unit 20, batch 9 Test ---------------------------------------------------------

/** A user whose practice-days map spans its longest, 26 weeks: practised today and 200 days ago. */
async function addLongMap(user: E2eUser) {
  const loop = await addLoop(user, await addSong(user, 'Old Song'), 'Old Loop');
  await addSession(user, loop, noonOf(200), 600, 0.6, 5);
  await addSession(user, loop, midnight(0), 600, 0.7, 5);
}

/** The map, the box it scrolls in, and where that box is scrolled to. */
function practiceMap(page: Page) {
  const map = page.getByTestId('practice-heatmap');
  const box = map.locator('xpath=..');
  return {
    map,
    box,
    scroll: () =>
      box.evaluate((element) => ({
        left: element.scrollLeft,
        furthest: element.scrollWidth - element.clientWidth,
      })),
    /** How far today's ring reaches past the box's right edge, in px: 0 or less when it is inside. */
    todayPastEdge: async () => {
      const boxEdges = (await box.boundingBox())!;
      const todayEdges = (await map.getByTestId('heatmap-today').boundingBox())!;
      return todayEdges.x + todayEdges.width - (boxEdges.x + boxEdges.width);
    },
    /** The first column's first day, from its square's tooltip, with its place in the window. */
    oldestDayEdges: async () => {
      const boxEdges = (await box.boundingBox())!;
      const first = (await map.locator('rect:has(title)').first().boundingBox())!;
      return { left: first.x - boxEdges.x, right: first.x + first.width - boxEdges.x };
    },
  };
}

test('on a 320 px phone the map scrolls back to its oldest week by keyboard and by a swipe, and the page never scrolls sideways', async ({
  page,
  user,
  hasTouch,
}) => {
  await addLongMap(user);
  await page.setViewportSize({ width: 320, height: 640 });
  await signIn(page, user, '/stats');
  await expect(page.getByRole('heading', { name: 'Practice days Last 26 weeks' })).toBeVisible();
  const { box, scroll, todayPastEdge, oldestDayEdges } = practiceMap(page);
  const { furthest } = await scroll();
  expect(furthest).toBeGreaterThan(20);
  expect((await scroll()).left).toBeCloseTo(furthest, 0);
  // The oldest week starts off the box's left edge.
  expect((await oldestDayEdges()).left).toBeLessThan(0);

  // By keyboard: Tab reaches the box (a scroll box with nothing focusable in it takes focus), the arrows scroll it.
  let reached = false;
  for (let presses = 0; presses < 80 && !reached; presses += 1) {
    await page.keyboard.press('Tab');
    reached = await box.evaluate((element) => element === document.activeElement);
  }
  expect(reached, 'Tab reaches the map’s scroll box').toBe(true);
  for (let presses = 0; presses < 6; presses += 1) await page.keyboard.press('ArrowLeft');
  await expect.poll(async () => (await scroll()).left).toBe(0);
  expect((await oldestDayEdges()).left).toBeGreaterThanOrEqual(0);
  // Today is now the part off the edge.
  expect(await todayPastEdge()).toBeGreaterThan(0);
  for (let presses = 0; presses < 6; presses += 1) await page.keyboard.press('ArrowRight');
  await expect.poll(async () => (await scroll()).left).toBeCloseTo(furthest, 0);
  expect(await todayPastEdge()).toBeLessThanOrEqual(0.5);

  // By a finger drawn to the right across the map (a wheel where the project has no touch).
  const edges = (await box.boundingBox())!;
  const start = { x: edges.x + 60, y: edges.y + edges.height / 2 };
  if (hasTouch) {
    const cdp = await page.context().newCDPSession(page);
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [start] });
    for (let step = 1; step <= 10; step += 1) {
      await cdp.send('Input.dispatchTouchEvent', {
        type: 'touchMove',
        touchPoints: [{ x: start.x + step * 15, y: start.y }],
      });
      await page.waitForTimeout(16);
    }
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  } else {
    await page.mouse.move(start.x, start.y);
    await page.mouse.wheel(-300, 0);
  }
  await expect.poll(async () => (await scroll()).left).toBe(0);
  expect((await oldestDayEdges()).left).toBeGreaterThanOrEqual(0);
  expect(await sidewaysScroll(page)).toBeLessThanOrEqual(0);
  expect(await page.evaluate(() => window.scrollX)).toBe(0);
});

// "Under 358 px of page" (17 QA round 1) is the page's column: the window less its two 16 px
// gutters. A 26-week map is 351 px at its smallest, so it fits from a 383 px window on, and a
// 390 px phone has 7 px to spare. On the 360 and 375 px phones it scrolls, by 23 and 8 px, and
// again at 1024 px, where the page turns to two columns and the map's is 344 px.
test('a 26-week map fits its box from a 390 px phone up; on 360 and 375 px phones, and in two columns at 1024 px, it opens on its newest week', async ({
  page,
  user,
}) => {
  await addLongMap(user);
  await signIn(page, user, '/stats');
  const { box, scroll, todayPastEdge, oldestDayEdges } = practiceMap(page);
  /** A fresh page at that width, as a device of that size opens it. */
  const openAt = async (width: number) => {
    await page.setViewportSize({ width, height: 800 });
    await page.reload();
    await expect(page.getByRole('heading', { name: 'Practice days Last 26 weeks' })).toBeVisible();
  };

  for (const width of [384, 390, 767, 768, 1440]) {
    await openAt(width);
    const at = `${width} px`;
    expect((await scroll()).furthest, at).toBeLessThanOrEqual(0);
    expect((await scroll()).left, at).toBe(0);
    expect(await todayPastEdge(), at).toBeLessThanOrEqual(0.5);
    expect((await oldestDayEdges()).left, at).toBeGreaterThanOrEqual(0);
    expect(await sidewaysScroll(page), at).toBeLessThanOrEqual(0);
  }
  await openAt(390);
  expect((await box.boundingBox())!.width).toBe(358);

  for (const width of [382, 375, 360, 1024]) {
    await openAt(width);
    const at = `${width} px`;
    const { left, furthest } = await scroll();
    expect(furthest, at).toBeGreaterThan(0);
    expect(left, at).toBeCloseTo(furthest, 0);
    expect(await todayPastEdge(), at).toBeLessThanOrEqual(0.5);
    expect(await sidewaysScroll(page), at).toBeLessThanOrEqual(0);
  }
});

// Known gap (20 batch 9 Build, logged under Test, bug 1): the map is scrolled to its end on
// mount and when it gains a week, not when the window narrows under it. This pins what
// happens today; when the gap is closed, the last three expectations turn round.
test('a 320 px phone turned from landscape to portrait on the Stats page leaves the map on its oldest week', async ({
  page,
  user,
}) => {
  await addLongMap(user);
  await page.setViewportSize({ width: 640, height: 320 });
  await signIn(page, user, '/stats');
  await expect(page.getByRole('heading', { name: 'Practice days Last 26 weeks' })).toBeVisible();
  const { scroll, todayPastEdge } = practiceMap(page);
  expect((await scroll()).furthest).toBeLessThanOrEqual(0);
  expect(await todayPastEdge()).toBeLessThanOrEqual(0.5);

  await page.setViewportSize({ width: 320, height: 640 });
  await expect.poll(async () => (await scroll()).furthest).toBeGreaterThan(20);
  expect((await scroll()).left).toBe(0);
  expect(await todayPastEdge()).toBeGreaterThan(0);
  // The other way needs nothing: turned back, the map fits again.
  await page.setViewportSize({ width: 640, height: 320 });
  await expect.poll(async () => (await scroll()).furthest).toBeLessThanOrEqual(0);
  expect(await todayPastEdge()).toBeLessThanOrEqual(0.5);
});

/**
 * Three years of practice by the service role: "Groove" for an hour on each
 * of the last 1,100 days (at 60%, then 80% for the last 400), and "Left
 * Behind" once, 1,099 days ago. Returns the rows as written, oldest first:
 * more than one unranged read of the database gives back (`max_rows`).
 */
async function addYearsOfPractice(user: E2eUser): Promise<Session[]> {
  const DAYS = 1100;
  const songId = await addSong(user, 'Long Haul');
  const groove = await addLoop(user, songId, 'Groove');
  const left = await addLoop(user, songId, 'Left Behind');
  const rows: Awaited<ReturnType<typeof sessionsOf>> = Array.from(
    { length: DAYS },
    (_, daysBack) => ({
      id: crypto.randomUUID(),
      loop_id: groove,
      // Today's at the day's first instant: never ahead of the clock.
      started_at: (daysBack === 0 ? midnight(0) : noonOf(daysBack)).toISOString(),
      duration_seconds: 3600,
      speed_ratio: daysBack < 400 ? 0.8 : 0.6,
      repeats: 0,
    }),
  );
  rows.push({
    id: crypto.randomUUID(),
    loop_id: left,
    started_at: noonOf(DAYS - 1).toISOString(),
    duration_seconds: 600,
    speed_ratio: 0.5,
    repeats: 120,
  });
  for (let from = 0; from < rows.length; from += 500) {
    const inserted = await admin
      .from('practice_sessions')
      .insert(rows.slice(from, from + 500).map((row) => ({ ...row, user_id: user.id })));
    if (inserted.error) throw inserted.error;
  }
  return rows
    .map((row): Session => ({ ...row, song: null, outside: false, free: false }))
    .sort((a, b) => Date.parse(a.started_at) - Date.parse(b.started_at));
}

/** Everything the page writes: each piece of text by itself, and each name or tooltip given in an attribute. */
const everythingWritten = (page: Page) =>
  page.evaluate(() => {
    // The page, not the shell round it (whose menu has the user's address).
    const main = document.querySelector('main');
    if (!main) throw new Error('no main');
    const pieces: string[] = [];
    const walker = document.createTreeWalker(main, NodeFilter.SHOW_TEXT);
    while (walker.nextNode()) {
      const text = walker.currentNode.textContent?.trim();
      if (text) pieces.push(text);
    }
    for (const element of Array.from(main.querySelectorAll('[aria-label], [title]'))) {
      for (const name of ['aria-label', 'title']) {
        const value = element.getAttribute(name);
        if (value) pieces.push(value);
      }
    }
    return pieces;
  });

// 17 QA issue 4 and round 1 (Unit 20, batch 9): "…, the week of 8. Juni.." and "1100 h" beside
// "1,100 days". The app's copy is English, so its dates and counts are too, whatever the browser's
// language: German (its own months, a full stop after a day and a short month, "1.100") and
// Egyptian Arabic (its own letters and digits).
for (const { locale, june8, thousand } of [
  { locale: 'de-DE', june8: '8. Juni', thousand: '1.100' },
  { locale: 'ar-EG', june8: '٨ يونيو', thousand: '١٬١٠٠' },
]) {
  test.describe(`in a browser set to ${locale}`, () => {
    test.use({ locale });

    test('every sentence on the Stats page is English with one full stop, and every count from 1,000 is grouped @one-size', async ({
      page,
      user,
    }) => {
      const sessions = await addYearsOfPractice(user);
      const loops = await loopsWithSongOf(user);
      await signIn(page, user, '/stats');
      // The browser really is in that language: left to it, a date and a count come out its way.
      expect(
        await page.evaluate(() => [
          navigator.language,
          new Intl.DateTimeFormat(undefined, { day: 'numeric', month: 'long' }).format(
            new Date(2026, 5, 8),
          ),
          (1100).toLocaleString(),
        ]),
      ).toEqual([locale, june8, thousand]);

      // Every number and date, worked out from the rows as for any other user.
      await choosePeriod(page, 'All time');
      const totals = totalsBetween(sessions, loops, null, null);
      expect(totals).toMatchObject({ seconds: 1100 * 3600 + 600, days: 1100 });
      await expectTotals(page, totals);
      await expect(page.getByTestId('total-time')).toHaveText('1,100 h 10 min');
      await expect(page.getByTestId('total-days')).toHaveText('1,100');
      await expectSongTimes(page, sessions, loops, null);
      await expectWholePage(page, sessions, loops);
      await expect(page.getByTestId('streak-line')).toHaveText(
        'On a 1,100-day streak. Your longest yet.',
      );
      await expect(page.getByTestId('record-streak')).toHaveText('1,100 days');
      // 1,100 days running (157 weeks and a day) always touch 158 calendar weeks.
      await expect(page.getByTestId('week-streak-line')).toHaveText(
        /^On a 158-week streak\. Your longest yet\.$/,
      );
      await expect(page.getByTestId('record-week-streak')).toHaveText(/^158 weeks$/);
      await expect(page.getByTestId('neglected-when')).toHaveText('last practised 1,099 days ago');
      await expect(page.getByText('120 of 1,000 passes')).toBeVisible();

      // The loop's chart: a sentence with two dates, and a table of all 1,100 days (every month's name).
      await page.getByRole('button', { name: 'Chart of Groove' }).click();
      await expect(page.getByRole('img', { name: /^Speed of Groove/ })).toHaveAccessibleName(
        `Speed of Groove over 1,100 practice days: from 60% on ${dateText(noonOf(1099))} to 80% on ${dateText(new Date())}.`,
      );
      const letters = await page
        .getByTestId('daily-bar')
        .evaluateAll((bars) =>
          bars.map((bar) => Array.from(bar.querySelectorAll('text')).at(-2)?.textContent),
        );
      expect(letters).toHaveLength(14);
      expect(letters.join('')).toMatch(/^[MTWFS]{14}$/);

      const written = await everythingWritten(page);
      // Not vacuous: the page, its 1,100-row table and the map's tooltips are all in it.
      expect(written.length).toBeGreaterThan(3000);
      // A June 8 among them, with its year when the run is before June 8 of its own
      // (the rows are counted back from today, and a date in another year carries it).
      expect(written.filter((piece) => /^Jun 8(, \d{4})?$/.test(piece)).length).toBeGreaterThan(0);
      // No letter and no digit that isn't English's.
      const foreign = written.filter((piece) =>
        /[^\p{ASCII}]/u.test(piece.replace(/[–→·…’‘“”]/g, '')),
      );
      expect(foreign).toEqual([]);
      // No month or weekday as German shortens them ("8. Juni", "Sa., 14. Nov."), no day written "8.".
      const german = written.filter((piece) =>
        /\b(Jan|Feb|Apr|Aug|Sept|Okt|Nov|Dez|Mo|Di|Mi|Do|Fr|Sa|So)\.|\b(Mai|Juni|Juli|Okt|Dez)\b|\b\d{1,2}\. /.test(
          piece,
        ),
      );
      expect(german).toEqual([]);
      // One full stop at the end of a sentence, never two: in a piece, or where two pieces meet.
      expect(written.filter((piece) => /\.\s*\./.test(piece))).toEqual([]);
      expect(await page.getByRole('main').textContent()).not.toMatch(/\.\./);
      const sentences = [
        ...(await page
          .getByRole('img')
          .evaluateAll((images) => images.map((image) => image.getAttribute('aria-label') ?? ''))),
        ...(await Promise.all(
          [
            'streak-line',
            'week-streak-line',
            'week-streak-note',
            'daily-summary',
            'heatmap-days',
            'heatmap-best-week',
          ].map(async (id) => ((await page.getByTestId(id).textContent()) ?? '').trim()),
        )),
      ];
      // The two-week chart, the map and the loop's chart, and the six lines.
      expect(sentences).toHaveLength(9);
      for (const sentence of sentences) expect(sentence).toMatch(/[^.]\.$/);
      // Every count from a thousand has its comma: no run of four digits but a year, and no other mark.
      const ungrouped = written.filter((piece) =>
        (piece.match(/\d{4,}/g) ?? []).some((digits) => !/^(19|20)\d\d$/.test(digits)),
      );
      expect(ungrouped).toEqual([]);
      expect(written.filter((piece) => /\d[.\u00A0\u202F']\d{3}(?!\d)/.test(piece))).toEqual([]);

      // The Songs header's streak is the same count, grouped the same way.
      await navLink(page, 'Songs').click();
      const header = headerStreakText(sessions);
      expect(header).toMatch(/^Practice streak: 1,100 days, 158 weeks$/);
      await expect(page.getByTestId('streak')).toHaveText(header);
      await expect(page.getByTestId('streak')).toHaveAccessibleName(header);
    });
  });
}
