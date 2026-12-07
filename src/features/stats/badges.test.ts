import { describe, expect, it } from 'vitest';
import { freeStatsSession } from '@/test/freeStatsSession';
import { songStatsSession } from '@/test/songStatsSession';
import { inTimeZone } from '@/test/timeZone';
import {
  BADGES,
  badgeProgress as badgeProgressIn,
  newlyEarned as newlyEarnedIn,
  nextUpBadges,
  type BadgeInput as BadgeInputIn,
} from './badges';

/** Monday weeks, the column's default: what every test means unless it names another day. */
const MONDAY = 1;
const SUNDAY = 0;
/** What a badge is worked out from, less the week's first day: Monday here unless a test says. */
type BadgeInput = Omit<BadgeInputIn, 'weekStartsOn'>;
const badgeProgress = (input: BadgeInput) => badgeProgressIn({ ...input, weekStartsOn: MONDAY });
const newlyEarned = (before: BadgeInput, after: BadgeInput) =>
  newlyEarnedIn({ ...before, weekStartsOn: MONDAY }, { ...after, weekStartsOn: MONDAY });

const day = (n: number) => new Date(2026, 10, n, 12).toISOString();
const session = (started: string, duration_seconds = 60, repeats = 1) => ({
  started_at: started,
  duration_seconds,
  repeats,
});

const byId = (input: BadgeInput) =>
  Object.fromEntries(badgeProgress(input).map((badge) => [badge.id, badge]));

describe('badgeProgress', () => {
  it('lists every badge in a fixed order, none earned at the start', () => {
    const badges = badgeProgress({ sessions: [], loops: [] });
    expect(badges.map((badge) => badge.id)).toEqual(BADGES.map((badge) => badge.id));
    expect(badges.every((badge) => !badge.earned && badge.current === 0)).toBe(true);
    expect(badges.map((badge) => badge.label)).toEqual([
      '3-day streak',
      '7-day streak',
      '30-day streak',
      '4-week streak',
      '12-week streak',
      '52-week streak',
      '1 hour practised',
      '10 hours practised',
      '50 hours practised',
      '100 passes',
      '1,000 passes',
      'First loop mastered',
      '5 loops mastered',
      'Song mastered',
    ]);
  });

  it('earns streaks from the longest run, which a day off does not take back', () => {
    const badges = byId({
      sessions: [session(day(1)), session(day(2)), session(day(3)), session(day(10))],
      loops: [],
    });
    expect(badges['streak-3']).toMatchObject({ earned: true, current: 3 });
    expect(badges['streak-7']).toMatchObject({
      earned: false,
      current: 3,
      progressLabel: '3 of 7 days in a row',
    });
  });

  it('earns weekly streaks from the longest run of weeks, which a week off does not take back', () => {
    // Four Wednesdays running, a week with none, then one more.
    const wednesdays = [4, 11, 18, 25].map((n) => session(day(n)));
    const badges = byId({
      sessions: [...wednesdays, session(new Date(2026, 11, 9, 12).toISOString())],
      loops: [],
    });
    expect(badges['week-streak-4']).toMatchObject({ earned: true, current: 4 });
    expect(badges['week-streak-12']).toMatchObject({
      earned: false,
      current: 4,
      progressLabel: '4 of 12 weeks in a row',
    });
    // Not a day streak of any length: a day a week is one day running.
    expect(badges['streak-3']).toMatchObject({ earned: false, current: 1 });
    expect(byId({ sessions: wednesdays.slice(1), loops: [] })['week-streak-4']).toMatchObject({
      earned: false,
      progressLabel: '3 of 4 weeks in a row',
    });
  });

  it('week-streak-52 takes a year of weeks, across the year’s end', () => {
    const weeks = (count: number) =>
      Array.from({ length: count }, (_, i) =>
        session(new Date(2026, 5, 3 + i * 7, 12).toISOString()),
      );
    expect(byId({ sessions: weeks(52), loops: [] })['week-streak-52']).toMatchObject({
      earned: true,
      current: 52,
    });
    expect(byId({ sessions: weeks(51), loops: [] })['week-streak-52']).toMatchObject({
      earned: false,
      progressLabel: '51 of 52 weeks in a row',
    });
  });

  it('counts hours and passes, with progress that stops at the target', () => {
    const badges = byId({
      sessions: [session(day(1), 2400, 60), session(day(2), 2400, 60)],
      loops: [],
    });
    expect(badges['hours-1']).toMatchObject({
      earned: true,
      current: 1,
      progressLabel: '60 of 60 min',
    });
    expect(badges['hours-10']).toMatchObject({ earned: false, progressLabel: '1 of 10 hours' });
    expect(badges['passes-100']).toMatchObject({ earned: true, current: 100 });
    expect(badges['passes-1000']).toMatchObject({
      earned: false,
      progressLabel: '120 of 1,000 passes',
    });
  });

  it('shows the first hour in minutes', () => {
    expect(byId({ sessions: [session(day(1), 36 * 60 + 59)], loops: [] })['hours-1']).toMatchObject(
      {
        earned: false,
        progressLabel: '36 of 60 min',
      },
    );
  });

  it('counts mastered loops, and a song only once every one of its loops is', () => {
    const half = byId({
      sessions: [],
      loops: [
        { song_id: 'a', status: 'finished' },
        { song_id: 'a', status: 'active' },
        { song_id: 'b', status: 'finished' },
      ],
    });
    expect(half['mastered-1']?.earned).toBe(true);
    expect(half['mastered-5']).toMatchObject({ earned: false, current: 2 });
    // Song b has one loop, and it's finished.
    expect(half['song-mastered']?.earned).toBe(true);

    const none = byId({ sessions: [], loops: [{ song_id: 'a', status: 'active' }] });
    expect(none['song-mastered']?.earned).toBe(false);
  });
});

describe('newlyEarned', () => {
  it('names only what the new session earned', () => {
    const before: BadgeInput = {
      sessions: [session(day(1), 3000, 95), session(day(2), 100, 1)],
      loops: [],
    };
    const after: BadgeInput = {
      ...before,
      sessions: [...before.sessions, session(day(3), 700, 10)],
    };
    expect(newlyEarned(before, after).map((badge) => badge.id)).toEqual([
      'streak-3',
      'hours-1',
      'passes-100',
    ]);
    expect(newlyEarned(after, after)).toEqual([]);
  });
});

describe('at each threshold', () => {
  it.each([
    ['hours-1', 3599, false],
    ['hours-1', 3600, true],
    ['hours-10', 36_000 - 1, false],
    ['hours-10', 36_000, true],
    ['hours-50', 180_000, true],
  ] as const)('%s with %i s of play is earned: %s', (id, seconds, earned) => {
    // Split over two sessions on one day: the sum counts, not any one session.
    const half = Math.floor(seconds / 2);
    const sessions = [session(day(1), half), session(day(1), seconds - half)];
    expect(byId({ sessions, loops: [] })[id]?.earned).toBe(earned);
  });

  it.each([
    ['passes-100', 99, false],
    ['passes-100', 100, true],
    ['passes-1000', 999, false],
    ['passes-1000', 1000, true],
  ] as const)('%s with %i passes is earned: %s', (id, passes, earned) => {
    const sessions = [session(day(1), 60, passes - 1), session(day(2), 60, 1)];
    expect(byId({ sessions, loops: [] })[id]?.earned).toBe(earned);
  });

  it.each([
    [2, false],
    [3, true],
  ])('streak-3 with %i days in a row is earned: %s', (days, earned) => {
    const sessions = Array.from({ length: days }, (_, i) => session(day(10 + i)));
    expect(byId({ sessions, loops: [] })['streak-3']?.earned).toBe(earned);
  });

  it.each([
    [6, false],
    [7, true],
  ])('streak-7 with %i days in a row is earned: %s', (days, earned) => {
    const sessions = Array.from({ length: days }, (_, i) => session(day(1 + i)));
    expect(byId({ sessions, loops: [] })['streak-7']?.earned).toBe(earned);
  });

  it('streak-30 runs across the end of a month', () => {
    const sessions = Array.from({ length: 30 }, (_, i) =>
      session(new Date(2026, 9, 20 + i, 12).toISOString()),
    );
    expect(byId({ sessions, loops: [] })['streak-30']).toMatchObject({ earned: true, current: 30 });
    expect(byId({ sessions: sessions.slice(1), loops: [] })['streak-30']).toMatchObject({
      earned: false,
      progressLabel: '29 of 30 days in a row',
    });
  });

  it.each([
    [4, false],
    [5, true],
  ])('mastered-5 with %i finished loops is earned: %s', (finished, earned) => {
    const loops = Array.from({ length: finished }, (_, i) => ({
      song_id: `s${i}`,
      status: 'finished' as const,
    }));
    expect(byId({ sessions: [], loops })['mastered-5']?.earned).toBe(earned);
  });

  it('a song with no loops is never mastered', () => {
    expect(
      byId({ sessions: [], loops: [{ song_id: 'a', status: 'active' }] })['song-mastered'],
    ).toMatchObject({ earned: false });
  });
});

describe('nextUpBadges', () => {
  const ids = (badges: { id: string }[]) => badges.map((badge) => badge.id);

  it('names the three unearned badges closest to done, closest first', () => {
    // 2 days running (2/3, 2/7, 2/30), 48 min (0.8 of the hour), 90 passes (0.9 of 100).
    const badges = badgeProgress({
      sessions: [session(day(1), 1440, 45), session(day(2), 1440, 45)],
      loops: [],
    });
    const { nextUp, rest } = nextUpBadges(badges);
    expect(ids(nextUp)).toEqual(['passes-100', 'hours-1', 'streak-3']);
    // The rest keep the list's order.
    expect(ids(rest)).toEqual([
      'streak-7',
      'streak-30',
      'week-streak-4',
      'week-streak-12',
      'week-streak-52',
      'hours-10',
      'hours-50',
      'passes-1000',
      'mastered-1',
      'mastered-5',
      'song-mastered',
    ]);
  });

  it('leaves out earned badges, and moves on to the next of a kind', () => {
    const sessions = [session(day(1)), session(day(2)), session(day(3))];
    const { nextUp } = nextUpBadges(badgeProgress({ sessions, loops: [] }));
    expect(ids(nextUp)).not.toContain('streak-3');
    // 1 November 2026 is a Sunday, so the three days are in two weeks: 2 of 4 weeks leads
    // 3 of 7 days, then 2 of 12 weeks, ahead of 3 of 30 days.
    expect(ids(nextUp)).toEqual(['week-streak-4', 'streak-7', 'week-streak-12']);
  });

  it('breaks a tie in the list’s order: at the start, the smallest streak, then the next', () => {
    const { nextUp, rest } = nextUpBadges(badgeProgress({ sessions: [], loops: [] }));
    expect(ids(nextUp)).toEqual(['streak-3', 'streak-7', 'streak-30']);
    expect(rest).toHaveLength(BADGES.length - 3);
  });

  it('is short when fewer are left, and empty when every badge is earned', () => {
    const badges = badgeProgress({ sessions: [], loops: [] });
    const allButTwo = badges.map((badge, index) => ({ ...badge, earned: index >= 2 }));
    expect(nextUpBadges(allButTwo)).toEqual({ nextUp: allButTwo.slice(0, 2), rest: [] });
    expect(nextUpBadges(badges.map((badge) => ({ ...badge, earned: true })))).toEqual({
      nextUp: [],
      rest: [],
    });
  });
});

// A streak badge across a change of clocks, in zones that have one (streak.test.ts).
describe.each([
  ['Europe/London', [2026, 10, 25]],
  ['America/New_York', [2026, 11, 1]],
  ['Australia/Sydney', [2026, 4, 5]],
] as const)('in %s', (zone, [y, m, d]) => {
  inTimeZone(zone);

  it('three days running through the 25-hour day earn the 3-day streak, at night and early morning', () => {
    const sessions = [
      session(new Date(y, m - 1, d - 1, 23, 30).toISOString()),
      session(new Date(y, m - 1, d, 23, 30).toISOString()),
      session(new Date(y, m - 1, d + 1, 0, 30).toISOString()),
    ];
    expect(byId({ sessions, loops: [] })['streak-3']?.earned).toBe(true);
  });

  it('two sessions on the 25-hour day, 24 hours apart, are one day', () => {
    const sessions = [
      session(new Date(y, m - 1, d, 0, 30).toISOString()),
      session(new Date(y, m - 1, d, 23, 30).toISOString()),
      session(new Date(y, m - 1, d + 1, 12).toISOString()),
    ];
    expect(byId({ sessions, loops: [] })['streak-3']).toMatchObject({ earned: false, current: 2 });
  });
});

// Unit 17 Test: "Next up" at its edges.
describe('nextUpBadges, edges', () => {
  const ids = (badges: { id: string }[]) => badges.map((badge) => badge.id);
  const fresh = () => badgeProgress({ sessions: [], loops: [] });

  it('with exactly three left names all three and leaves nothing behind "Show all"', () => {
    const badges = fresh().map((badge, index) => ({ ...badge, earned: index >= 3 }));
    const { nextUp, rest } = nextUpBadges(badges);
    expect(ids(nextUp)).toEqual(['streak-3', 'streak-7', 'streak-30']);
    expect(rest).toEqual([]);
  });

  it('with four left keeps the one furthest off for "Show all"', () => {
    const left: Record<string, number> = {
      'streak-30': 15,
      'hours-50': 5,
      'passes-1000': 900,
      'mastered-5': 4,
    };
    const badges = fresh().map((badge) => ({
      ...badge,
      earned: !(badge.id in left),
      current: left[badge.id] ?? badge.target,
    }));
    const { nextUp, rest } = nextUpBadges(badges);
    // 900 of 1,000, 4 of 5, 15 of 30; 5 of 50 hours waits.
    expect(ids(nextUp)).toEqual(['passes-1000', 'mastered-5', 'streak-30']);
    expect(ids(rest)).toEqual(['hours-50']);
  });

  it('orders by the share done, not the amount: 2 of 3 days is ahead of 500 of 1,000 passes', () => {
    const badges = fresh().map((badge) =>
      badge.id === 'streak-3'
        ? { ...badge, current: 2 }
        : badge.id === 'passes-1000'
          ? { ...badge, current: 500 }
          : badge,
    );
    expect(ids(nextUpBadges(badges).nextUp).slice(0, 2)).toEqual(['streak-3', 'passes-1000']);
  });

  it('never names an earned badge, and every unearned one is in exactly one of the two lists', () => {
    const badges = badgeProgress({
      sessions: [session(day(1), 4000, 150), session(day(2), 60, 1), session(day(3), 60, 1)],
      loops: [{ song_id: 'x', status: 'finished' }],
    });
    const { nextUp, rest } = nextUpBadges(badges);
    const unearned = badges.filter((badge) => !badge.earned);
    expect(unearned.length).toBeLessThan(badges.length);
    expect([...nextUp, ...rest].every((badge) => !badge.earned)).toBe(true);
    expect(ids([...nextUp, ...rest]).sort()).toEqual(ids(unearned).sort());
    expect(nextUp).toHaveLength(3);
  });
});

describe('badgeProgress, whole-song sessions (Unit 21)', () => {
  it('counts their time towards the hours, and no passes', () => {
    const badges = byId({
      sessions: [
        session(day(1), 1800, 50),
        songStatsSession(new Date(day(2)), { duration_seconds: 1800 }),
      ],
      loops: [],
    });
    expect(badges['hours-1']).toMatchObject({ earned: true });
    expect(badges['passes-100']).toMatchObject({ current: 50, earned: false });
  });

  it('counts their days towards a streak', () => {
    const badges = byId({
      sessions: [
        session(day(1)),
        songStatsSession(new Date(day(2))),
        songStatsSession(new Date(day(3))),
      ],
      loops: [],
    });
    expect(badges['streak-3']).toMatchObject({ earned: true });
  });
});

describe('practice added by hand (Unit 22)', () => {
  const entry = (practised_on: string, minutes: number) => ({
    kind: 'outside' as const,
    practised_on,
    duration_seconds: minutes * 60,
  });

  it('counts towards the hours and the streaks, never the passes', () => {
    const badges = byId({
      sessions: [entry('2026-11-24', 30), entry('2026-11-25', 30), session(day(26), 60, 5)],
      loops: [],
    });
    expect(badges['hours-1']?.earned).toBe(true);
    expect(badges['streak-3']?.earned).toBe(true);
    expect(badges['passes-100']?.current).toBe(5);
  });
});

describe('badgeProgress, free practice (Unit 23)', () => {
  it('counts its time towards the hours, and no passes', () => {
    const badges = byId({
      sessions: [
        session(day(1), 1800, 50),
        freeStatsSession(new Date(day(2)), { duration_seconds: 1800 }),
      ],
      loops: [],
    });
    expect(badges['hours-1']).toMatchObject({ earned: true });
    expect(badges['passes-100']).toMatchObject({ current: 50, earned: false });
  });

  it('counts its days towards a streak, with no song or loop at all', () => {
    const badges = byId({
      sessions: [
        freeStatsSession(new Date(day(1))),
        freeStatsSession(new Date(day(2))),
        freeStatsSession(new Date(day(3))),
      ],
      loops: [],
    });
    expect(badges['streak-3']).toMatchObject({ earned: true });
    expect(badges['mastered-1']).toMatchObject({ earned: false });
  });
});

describe('in weeks that start on another day', () => {
  it('counts the week streaks in the account’s weeks, and nothing else differently', () => {
    // 14 November 2026 is a Saturday, the 15th a Sunday: one Monday week, two Sunday weeks.
    const input = { sessions: [session(day(14)), session(day(15))], loops: [] };
    const monday = badgeProgressIn({ ...input, weekStartsOn: MONDAY });
    const sunday = badgeProgressIn({ ...input, weekStartsOn: SUNDAY });
    const weekly = (badges: typeof monday) =>
      badges.filter((badge) => badge.id.startsWith('week-streak-'));
    expect(weekly(monday).map((badge) => badge.current)).toEqual([1, 1, 1]);
    expect(weekly(sunday).map((badge) => badge.current)).toEqual([2, 2, 2]);
    expect(weekly(sunday)[0]?.progressLabel).toBe('2 of 4 weeks in a row');
    const others = (badges: typeof monday) =>
      badges.filter((badge) => !badge.id.startsWith('week-streak-'));
    expect(others(sunday)).toEqual(others(monday));
  });

  it('names a week badge as newly earned only in the weeks it was earned in', () => {
    // Three Sundays running, then the Saturday after the third: a fourth Monday week, and
    // still the third Sunday week.
    const sundays = [1, 8, 15].map((n) => session(day(n)));
    const before = { sessions: sundays, loops: [] };
    const after = { sessions: [...sundays, session(day(21))], loops: [] };
    const earnedIn = (weekStartsOn: 0 | 1) =>
      newlyEarnedIn({ ...before, weekStartsOn }, { ...after, weekStartsOn }).map(
        (badge) => badge.id,
      );
    expect(earnedIn(MONDAY)).toEqual(['week-streak-4']);
    expect(earnedIn(SUNDAY)).toEqual([]);
  });
});
