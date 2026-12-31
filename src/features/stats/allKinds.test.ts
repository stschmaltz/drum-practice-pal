/**
 * Units 21, 22 and 23 each added a kind of practice to the list every Stats
 * module reads, and each tested its own kind beside loops. This is all four
 * at once, in one made-up month: a loop's sessions, whole songs', practice
 * added by hand (`outside`) and free practice. Every module is run over the
 * same table, and what they say is checked against sums made here with none
 * of their code, and against each other: the numbers on one page have to
 * agree whichever module drew them.
 */
import { freeStatsSession } from '@/test/freeStatsSession';
import { outsideStatsSession } from '@/test/outsideStatsSession';
import { songStatsSession } from '@/test/songStatsSession';
import { badgeProgress as badgeProgressIn, type BadgeInput as BadgeInputIn } from './badges';
import { dayKeyOf } from './days';
import { heatmapSummary, practiceHeatmap as practiceHeatmapIn } from './heatmap';
import { dailySpeeds, loopProgress } from './loopProgress';
import { neglectedLoops } from './neglected';
import { hasRecords, practiceRecords as practiceRecordsIn } from './records';
import { compareSessions, isLoopPractice, isOutsidePractice, sessionDay } from './sessionDay';
import { barShare, songBarScale, timeBySong, timeRows, type SongTimeLoop } from './songTime';
import {
  currentStreak,
  currentWeekStreak as currentWeekStreakIn,
  longestStreak,
  longestWeekStreak as longestWeekStreakIn,
  practiceDayKeys,
} from './streak';
import {
  addedSecondsOnDay,
  appSecondsOnDay,
  dailyPractice,
  dailySummary,
  hasPracticeHistory,
  latestSessionTimes,
  previousTotals,
  secondsByDay,
  statsTotals,
  STATS_RANGES,
  type LoopStatsSession,
  type StatsLoop,
  type StatsSession,
} from './totals';
import { visitSummaryExtras as visitSummaryExtrasIn } from './visitSummary';

/** Monday weeks, the column's default: what every test here means. */
const MONDAY = 1;
type BadgeInput = Omit<BadgeInputIn, 'weekStartsOn'>;
const badgeProgress = (input: BadgeInput) => badgeProgressIn({ ...input, weekStartsOn: MONDAY });
const practiceHeatmap = (sessions: readonly StatsSession[], now: Date) =>
  practiceHeatmapIn(sessions, now, MONDAY);
const practiceRecords = (sessions: readonly StatsSession[]) => practiceRecordsIn(sessions, MONDAY);
const currentWeekStreak = (sessions: readonly StatsSession[], now: Date) =>
  currentWeekStreakIn(sessions, now, MONDAY);
const longestWeekStreak = (sessions: readonly StatsSession[]) =>
  longestWeekStreakIn(sessions, MONDAY);
const visitSummaryExtras = (
  beganAt: number,
  sessions: readonly StatsSession[],
  loops: Parameters<typeof visitSummaryExtrasIn>[2],
  now: Date,
) => visitSummaryExtrasIn(beganAt, sessions, loops, now, MONDAY);

// Wednesday 16 December 2026, in the evening, local time. Its week began on Monday the 14th.
const NOW = new Date(2026, 11, 16, 21);
/** `daysAgo` days before today, at an hour of the local day. */
const at = (daysAgo: number, hour = 18) => new Date(2026, 11, 16 - daysAgo, hour);
/** The same day as the `date` column holds it. */
const dateOf = (daysAgo: number) => dayKeyOf(at(daysAgo));

let nextLoopSession = 0;
function loopSession(
  loopId: string,
  daysAgo: number,
  seconds: number,
  overrides: Partial<LoopStatsSession> = {},
): LoopStatsSession {
  nextLoopSession += 1;
  return {
    id: `loop-session-${nextLoopSession}`,
    loop_id: loopId,
    started_at: at(daysAgo).toISOString(),
    duration_seconds: seconds,
    speed_ratio: 0.8,
    repeats: 10,
    ...overrides,
  };
}

// Seven songs with a loop each; the session on `l-gone` is of a loop the list no longer has.
const LOOPS: (SongTimeLoop & StatsLoop & { created_at: string })[] = [1, 2, 3, 4, 5, 6, 7].map(
  (n) => ({
    id: `l${n}`,
    song_id: `s${n}`,
    song: { title: `Song ${n}` },
    status: n === 7 ? 'finished' : 'active',
    finished_at: n === 7 ? at(5, 19).toISOString() : null,
    created_at: at(60).toISOString(),
  }),
);

const LOOP_SESSIONS: LoopStatsSession[] = [
  loopSession('l1', 0, 600),
  loopSession('l2', 5, 100),
  loopSession('l3', 5, 200),
  loopSession('l4', 5, 300),
  loopSession('l5', 5, 400),
  loopSession('l6', 5, 500),
  loopSession('l7', 5, 650, { speed_ratio: 1 }),
  loopSession('l-gone', 5, 250),
  loopSession('l1', 6, 700, { speed_ratio: 0.7 }),
  // Five weeks back: the oldest week of the weekly streak.
  loopSession('l1', 35, 600, { speed_ratio: 0.6 }),
];
const SONG_SESSIONS = [
  songStatsSession(at(4), { song_id: 's2', song: { title: 'Song 2' }, duration_seconds: 900 }),
];
const FREE_SESSIONS = [
  freeStatsSession(at(0, 8), { duration_seconds: 300 }),
  // Yesterday: free practice on a drill (Unit 26) and nothing else.
  freeStatsSession(at(1), { duration_seconds: 1200, drill: 'single-paradiddle' }),
  // Sunday the 13th: free practice and practice added by hand, nothing else.
  freeStatsSession(at(3), { duration_seconds: 400 }),
  // Wednesday 2 December: the only practice of its week.
  freeStatsSession(at(14), { duration_seconds: 500 }),
  // The week of 16 November has free practice on one day and an entry on another.
  freeStatsSession(at(28), { duration_seconds: 300 }),
];
const OUTSIDE_SESSIONS = [
  // Monday the 14th: an entry and nothing else.
  outsideStatsSession(dateOf(2), 30),
  outsideStatsSession(dateOf(3), 20),
  // Wednesday 25 November: the only practice of its week.
  outsideStatsSession(dateOf(21), 15),
  outsideStatsSession(dateOf(30), 10),
];

/** The list as `useAllSessions()` gives it: every kind, oldest first. */
const ALL: StatsSession[] = [
  ...LOOP_SESSIONS,
  ...SONG_SESSIONS,
  ...FREE_SESSIONS,
  ...OUTSIDE_SESSIONS,
].sort(compareSessions);

const sum = (seconds: readonly number[]) => seconds.reduce((total, each) => total + each, 0);
const secondsOf = (sessions: readonly StatsSession[]) =>
  sum(sessions.map((session) => session.duration_seconds));
/** Days ago of a session's day, worked out here from the calendar alone. */
const daysAgoOf = (session: StatsSession) => {
  const [year, month, day] = sessionDay(session).split('-').map(Number);
  return Math.round(
    (new Date(2026, 11, 16).getTime() - new Date(year!, month! - 1, day).getTime()) / 86_400_000,
  );
};
const inLast = (days: number) => (session: StatsSession) => daysAgoOf(session) < days;
const without = (...gone: readonly StatsSession[]) =>
  ALL.filter((session) => !gone.includes(session));

describe('the table', () => {
  it('has every kind, and they are told apart by the two predicates every reader asks', () => {
    expect(ALL).toHaveLength(20);
    expect(ALL.filter(isLoopPractice)).toHaveLength(LOOP_SESSIONS.length);
    expect(ALL.filter(isOutsidePractice)).toHaveLength(OUTSIDE_SESSIONS.length);
    expect(ALL.filter((session) => session.kind === 'song')).toHaveLength(1);
    expect(ALL.filter((session) => session.kind === 'free')).toHaveLength(5);
    // 4,300 s of loops, 900 of a whole song, 2,700 of free practice, 4,500 added by hand.
    expect(secondsOf(LOOP_SESSIONS)).toBe(4300);
    expect(secondsOf(FREE_SESSIONS)).toBe(2700);
    expect(secondsOf(OUTSIDE_SESSIONS)).toBe(4500);
    expect(secondsOf(ALL)).toBe(12_400);
  });

  it('is in the order the page reads it: by day, an entry added by hand first in its day', () => {
    const days = ALL.map(sessionDay);
    expect(days).toEqual([...days].sort());
    const sunday = ALL.filter((session) => sessionDay(session) === dateOf(3));
    expect(sunday.map((session) => session.kind)).toEqual(['outside', 'free']);
  });
});

describe('the totals, with all four kinds', () => {
  it.each(STATS_RANGES)(
    '%s: the time is every kind’s, and the days are days of any kind',
    (range) => {
      const span = { week: 7, month: 30, all: Infinity }[range];
      const counted = ALL.filter(inLast(span));

      const totals = statsTotals(ALL, LOOPS, range, NOW);

      expect(totals.seconds).toBe(secondsOf(counted));
      expect(totals.days).toBe(new Set(counted.map(sessionDay)).size);
    },
  );

  it('the week is 7 days of 7, three of them with no loop and no song at all', () => {
    expect(statsTotals(ALL, LOOPS, 'week', NOW)).toEqual({
      // 600 + 300 today, 1,200, 1,800, 400 + 1,200, 900, 2,400, 700.
      seconds: 9500,
      days: 7,
      mastered: 1,
    });
  });

  it('the period before is counted the same way: the fortnight is the week and the week before it', () => {
    const week = statsTotals(ALL, LOOPS, 'week', NOW);
    const before = previousTotals(ALL, LOOPS, 'week', NOW)!;

    expect(before.seconds).toBe(
      secondsOf(ALL.filter((s) => daysAgoOf(s) >= 7 && daysAgoOf(s) < 14)),
    );
    expect(week.seconds + before.seconds).toBe(secondsOf(ALL.filter(inLast(14))));
    // The month before today's thirty days holds the entry of 16 November and the loop of the 11th.
    expect(previousTotals(ALL, LOOPS, 'month', NOW)).toMatchObject({ seconds: 600 + 600, days: 2 });
  });

  it('by day: every day’s time is the app’s own plus what was added by hand, and free practice is the app’s', () => {
    const byDay = secondsByDay(ALL);

    expect(sum([...byDay.values()])).toBe(12_400);
    for (const [day, seconds] of byDay) {
      expect(appSecondsOnDay(ALL, day) + addedSecondsOnDay(ALL, day), day).toBe(seconds);
    }
    // Sunday the 13th: 400 s of free practice in the app, 20 minutes added by hand.
    expect(appSecondsOnDay(ALL, dateOf(3))).toBe(400);
    expect(addedSecondsOnDay(ALL, dateOf(3))).toBe(1200);
    // Yesterday was free practice alone: all of it is "In the app that day".
    expect(appSecondsOnDay(ALL, dateOf(1))).toBe(1200);
    expect(addedSecondsOnDay(ALL, dateOf(1))).toBe(0);
    // Today: the loop's ten minutes and five of free practice.
    expect(appSecondsOnDay(ALL, dateOf(0))).toBe(900);
  });

  it('the last two weeks’ bars add up to the same seconds the totals count for those days', () => {
    const days = dailyPractice(ALL, NOW);

    expect(dailySummary(days)).toEqual({
      seconds: secondsOf(ALL.filter(inLast(14))),
      practised: new Set(ALL.filter(inLast(14)).map(sessionDay)).size,
    });
    expect(dailySummary(dailyPractice(ALL, NOW, 7)).seconds).toBe(
      statsTotals(ALL, LOOPS, 'week', NOW).seconds,
    );
    // The three days with no loop and no song are bars like any other.
    const bar = (daysAgo: number) => days.find((day) => day.key === dateOf(daysAgo))!.seconds;
    expect([bar(1), bar(2), bar(3)]).toEqual([1200, 1800, 1600]);
  });

  it('any one kind alone is practice history: the page is never the empty state for it', () => {
    for (const one of [LOOP_SESSIONS, SONG_SESSIONS, FREE_SESSIONS, OUTSIDE_SESSIONS]) {
      expect(hasPracticeHistory(one, [])).toBe(true);
    }
    expect(hasPracticeHistory([], [])).toBe(false);
  });
});

describe('the practice-day map, with all four kinds', () => {
  it('colours a day for any kind, and its seconds are the totals’ seconds', () => {
    const weeks = practiceHeatmap(ALL, NOW);
    const days = weeks.flat();

    expect(sum(days.map((day) => day.seconds))).toBe(12_400);
    expect(heatmapSummary(weeks).daysPractised).toBe(practiceDayKeys(ALL).size);
    expect(heatmapSummary(weeks).daysPractised).toBe(statsTotals(ALL, LOOPS, 'all', NOW).days);
    // The best calendar week is this one's Monday to today plus nothing else: 600+300+1,200+1,800.
    // Last week (7 to 13 December) had 700 + 2,400 + 900 + 1,600 = 5,600, and wins.
    expect(heatmapSummary(weeks).bestWeek).toMatchObject({ seconds: 5600 });
    for (const daysAgo of [1, 2, 3, 14, 21, 28, 30]) {
      const day = days.find((each) => each.key === dateOf(daysAgo))!;
      expect(day.level, `the day ${daysAgo} days ago has no loop and no song`).toBeGreaterThan(0);
    }
  });
});

describe('the streaks, kept by days and weeks with no loop and no song', () => {
  const freeOnlyDay = FREE_SESSIONS[1]!;
  const outsideOnlyDay = OUTSIDE_SESSIONS[0]!;
  const sundayFree = FREE_SESSIONS[2]!;
  const sundayOutside = OUTSIDE_SESSIONS[1]!;
  const freeOnlyWeek = FREE_SESSIONS[3]!;
  const outsideOnlyWeek = OUTSIDE_SESSIONS[2]!;
  const bothWeekFree = FREE_SESSIONS[4]!;
  const bothWeekOutside = OUTSIDE_SESSIONS[3]!;

  it('the daily streak runs seven days, through a day of only free practice, a day of only an entry, and a day of both', () => {
    expect(currentStreak(ALL, NOW)).toBe(7);
    expect(longestStreak(ALL)).toBe(7);
  });

  it.each([
    ['the day of only free practice', [freeOnlyDay], 1],
    ['the day of only practice added by hand', [outsideOnlyDay], 2],
    ['both kinds of the day that had only those two', [sundayFree, sundayOutside], 3],
  ])('without %s the run ends there', (_name, gone, daysLeft) => {
    expect(currentStreak(without(...gone), NOW)).toBe(daysLeft);
  });

  it('a day with both free practice and an entry is kept by either alone, and counted once with both', () => {
    expect(currentStreak(without(sundayFree), NOW)).toBe(7);
    expect(currentStreak(without(sundayOutside), NOW)).toBe(7);
    expect(statsTotals(ALL, LOOPS, 'week', NOW).days).toBe(7);
  });

  it('the weekly streak runs six weeks: one kept by free practice alone, one by an entry alone, one by both', () => {
    expect(currentWeekStreak(ALL, NOW)).toBe(6);
    expect(longestWeekStreak(ALL)).toBe(6);
  });

  it.each([
    ['the week of only free practice', [freeOnlyWeek], 2],
    ['the week of only practice added by hand', [outsideOnlyWeek], 3],
    ['both kinds of the week that had only those two', [bothWeekFree, bothWeekOutside], 4],
  ])('without %s the weeks end there', (_name, gone, weeksLeft) => {
    expect(currentWeekStreak(without(...gone), NOW)).toBe(weeksLeft);
  });

  it('a week with both is kept by either alone', () => {
    expect(currentWeekStreak(without(bothWeekFree), NOW)).toBe(6);
    expect(currentWeekStreak(without(bothWeekOutside), NOW)).toBe(6);
  });

  it('with the loops and songs taken away, free practice and entries alone still hold both streaks', () => {
    const noSongs = [...FREE_SESSIONS, ...OUTSIDE_SESSIONS].sort(compareSessions);

    // Today (free), yesterday (free), Monday (an entry), Sunday (both): four days.
    expect(currentStreak(noSongs, NOW)).toBe(4);
    // This week, last week (Sunday), 30 November, 23 November, 16 November: five weeks.
    expect(currentWeekStreak(noSongs, NOW)).toBe(5);
  });

  it('the summary a song’s overview shows after a sitting counts them the same', () => {
    const extras = visitSummaryExtras(at(0, 20).getTime(), ALL, LOOPS, NOW);

    expect(extras).toMatchObject({ streakDays: 7, streakWeeks: 6 });
  });
});

describe('where the time went, with free practice, "Other" and "Outside the app" together', () => {
  const all = timeBySong(ALL, LOOPS, 'all', NOW);

  it('the rows add up to the period’s total, which is the totals’ own', () => {
    const rows = timeRows(all);

    expect(sum(rows.map((row) => row.seconds))).toBe(12_400);
    expect(all.totalSeconds).toBe(statsTotals(ALL, LOOPS, 'all', NOW).seconds);
    for (const range of STATS_RANGES) {
      const period = timeBySong(ALL, LOOPS, range, NOW);
      expect(sum(timeRows(period).map((row) => row.seconds)), range).toBe(
        statsTotals(ALL, LOOPS, range, NOW).seconds,
      );
    }
  });

  it('free practice is ranked among the songs by its time; "Other" and then "Outside the app" are last, whatever theirs', () => {
    expect(
      timeRows(all).map((row) => [row.kind, 'title' in row ? row.title : null, row.seconds]),
    ).toEqual([
      ['free', null, 2700],
      // Song 1's three loop sessions; Song 2's loop and its whole-song session together.
      ['song', 'Song 1', 1900],
      ['song', 'Song 2', 1000],
      ['song', 'Song 7', 650],
      ['song', 'Song 6', 500],
      ['song', 'Song 5', 400],
      // Songs 4 and 3, and the session whose loop is gone.
      ['other', null, 750],
      // The most time of all, and still last: it is the drummer's word, not the app's.
      ['outside', null, 4500],
    ]);
    expect(all.other).toEqual({ songs: 2, seconds: 750 });
  });

  it('the bars scale to the longest named row, free practice here, and never to the muted rows', () => {
    const scale = songBarScale(all);

    expect(scale).toBe(2700);
    const shares = timeRows(all).map((row) => barShare(row.seconds, scale));
    expect(Math.max(...shares)).toBe(1);
    expect(shares.every((share) => share > 0 && share <= 1)).toBe(true);
    // "Outside the app" has more time than the scale: its bar is capped, never wider than the page.
    expect(shares.at(-1)).toBe(1);
  });

  it('in a period where a song has more time than free practice, the song leads and sets the scale', () => {
    // Song 1 given an hour today.
    const sessions = [...ALL, loopSession('l1', 0, 3600)];
    const week = timeBySong(sessions, LOOPS, 'week', NOW);

    expect(timeRows(week).map((row) => row.kind)).toEqual([
      'song',
      'free',
      'song',
      'song',
      'song',
      'song',
      'other',
      'outside',
    ]);
    expect(songBarScale(week)).toBe(600 + 700 + 3600);
    // Free practice in the week: today's, yesterday's and Sunday's.
    expect(week.free).toEqual({ seconds: 1900 });
    expect(week.outside).toEqual({ seconds: 3000 });
  });

  it('with no song named at all, free practice is still a named row and the scale; without it, the larger muted row is', () => {
    const noLoops = timeBySong(ALL, [], 'all', NOW);
    // The whole-song session names its own song; every loop's session is "Other".
    expect(timeRows(noLoops).map((row) => row.kind)).toEqual(['free', 'song', 'other', 'outside']);
    expect(songBarScale(noLoops)).toBe(2700);

    const muted = timeBySong([...LOOP_SESSIONS, ...OUTSIDE_SESSIONS], [], 'all', NOW);
    expect(timeRows(muted).map((row) => row.kind)).toEqual(['other', 'outside']);
    expect(songBarScale(muted)).toBe(4500);
  });

  it('free practice never joins "Other" and an entry never joins either: taking each kind away takes exactly its own row', () => {
    const noFree = timeBySong(without(...FREE_SESSIONS), LOOPS, 'all', NOW);
    const noOutside = timeBySong(without(...OUTSIDE_SESSIONS), LOOPS, 'all', NOW);

    expect(noFree).toEqual({ ...all, free: null, totalSeconds: 12_400 - 2700 });
    expect(noOutside).toEqual({ ...all, outside: null, totalSeconds: 12_400 - 4500 });
  });
});

describe('the records, with all four kinds', () => {
  it('there are records from the second practice day, of any kind', () => {
    expect(hasRecords([FREE_SESSIONS[0]!])).toBe(false);
    expect(hasRecords([FREE_SESSIONS[0]!, OUTSIDE_SESSIONS[0]!])).toBe(true);
  });

  it('the best day adds every kind on it, and the streaks are the ones above', () => {
    const records = practiceRecords(ALL);

    // Friday the 11th: seven loops' sessions, 2,400 s.
    expect(records.bestDay).toEqual({ date: new Date(2026, 11, 11), seconds: 2400 });
    expect(records.longestStreak).toMatchObject({ days: 7 });
    expect(records.longestWeekStreak).toMatchObject({ weeks: 6 });
    // With Sunday's free practice doubled, Sunday is free practice plus the entry: 800 + 1,200.
    const sunday = practiceRecords([...ALL, freeStatsSession(at(3, 9), { duration_seconds: 900 })]);
    expect(sunday.bestDay).toEqual({ date: new Date(2026, 11, 13), seconds: 2500 });
  });

  it.each([
    ['a loop’s', loopSession('l3', 8, 6000), { kind: 'loop', loopId: 'l3' }],
    [
      'a whole song’s',
      songStatsSession(at(8), { song_id: 's4', song: { title: 'Song 4' }, duration_seconds: 6000 }),
      { kind: 'song', songId: 's4', source: 'tab', title: 'Song 4' },
    ],
    ['free practice’s', freeStatsSession(at(8), { duration_seconds: 6000 }), { kind: 'free' }],
    [
      'a drill’s',
      freeStatsSession(at(8), { duration_seconds: 6000, drill: 'flam-tap' }),
      { kind: 'free', drill: 'flam-tap' },
    ],
    [
      'one added by hand',
      outsideStatsSession(dateOf(8), 100, { note: 'Rehearsal' }),
      { kind: 'outside', note: 'Rehearsal' },
    ],
  ] as const)('the longest session is named for what it was: %s', (_name, longest, of) => {
    const records = practiceRecords([...ALL, longest]);

    expect(records.longestSession).toEqual({
      day: new Date(2026, 11, 8),
      seconds: 6000,
      of,
    });
  });

  it('in the table as it stands the longest is the half hour added by hand on Monday', () => {
    expect(practiceRecords(ALL).longestSession).toEqual({
      day: new Date(2026, 11, 14),
      seconds: 1800,
      of: { kind: 'outside', note: null },
    });
  });
});

describe('the badges, with all four kinds', () => {
  const progress = (sessions: readonly StatsSession[]) =>
    Object.fromEntries(badgeProgress({ sessions, loops: LOOPS }).map((badge) => [badge.id, badge]));

  it('hours and both streaks count every kind; passes are loops’ alone', () => {
    const badges = Object.values(progress(ALL));
    const byLabel = (pattern: RegExp) =>
      badges.filter((badge) => pattern.test(badge.progressLabel));

    // 12,400 s is 3 h 26 min: the first hour is earned, the ten-hour badge stands at 3.
    expect(byLabel(/of 60 min$/)[0]).toMatchObject({ earned: true });
    expect(byLabel(/of 10 hours$/)[0]).toMatchObject({ current: 12_400 / 3600, earned: false });
    expect(byLabel(/of 7 days in a row$/)[0]).toMatchObject({ earned: true });
    // Ten loop sessions of ten passes each; nothing else has passes.
    expect(byLabel(/of 100 passes$/)[0]).toMatchObject({ current: 100, earned: true });
    expect(byLabel(/of 1,000 passes$/)[0]).toMatchObject({ current: 100 });
  });

  it('with only free practice and entries the hours and streaks still move, and the passes stand at none', () => {
    const noSongs = [...FREE_SESSIONS, ...OUTSIDE_SESSIONS].sort(compareSessions);
    const badges = Object.values(progress(noSongs));

    expect(badges.find((badge) => /of 60 min$/.test(badge.progressLabel))).toMatchObject({
      earned: true,
    });
    expect(badges.find((badge) => /of 3 days in a row$/.test(badge.progressLabel))).toMatchObject({
      earned: true,
    });
    expect(badges.find((badge) => /of 100 passes$/.test(badge.progressLabel))).toMatchObject({
      current: 0,
      earned: false,
    });
  });
});

describe('what reads loops alone is the same with the other three kinds there or not', () => {
  const loopsOnly: StatsSession[] = [...LOOP_SESSIONS].sort(compareSessions);

  it('loop progress', () => {
    expect(loopProgress(ALL, LOOPS)).toEqual(loopProgress(loopsOnly, LOOPS));
    // Song 1's loop: 60% five weeks ago, 70%, then 80% today; the whole-song session and
    // the free practice on its days are no part of it.
    expect(loopProgress(ALL, LOOPS).find(({ loop }) => loop.id === 'l1')).toMatchObject({
      startPercent: 60,
      nowPercent: 80,
      seconds: 1900,
    });
    expect(dailySpeeds(ALL, 'l2')).toEqual(dailySpeeds(loopsOnly, 'l2'));
  });

  it('when each loop was last practised, and which have been left alone', () => {
    expect(latestSessionTimes(ALL)).toEqual(latestSessionTimes(loopsOnly));
    // Song 2 was played through four days ago, but its loop was last practised five days ago.
    expect(latestSessionTimes(ALL).get('l2')).toBe(at(5).getTime());

    const later = new Date(2026, 11, 20, 12);
    expect(neglectedLoops(ALL, LOOPS, later)).toEqual(neglectedLoops(loopsOnly, LOOPS, later));
    // Nine days after Friday's loops, with free practice every day since, they are still neglected.
    const freeSince = [8, 7, 6, 5, 4, 3, 2, 1, 0].map((daysAgo) =>
      freeStatsSession(new Date(2026, 11, 20 - daysAgo, 18)),
    );
    expect(neglectedLoops([...ALL, ...freeSince], LOOPS, later).map(({ loop }) => loop.id)).toEqual(
      neglectedLoops(loopsOnly, LOOPS, later).map(({ loop }) => loop.id),
    );
    expect(neglectedLoops(loopsOnly, LOOPS, later).length).toBeGreaterThan(0);
  });
});
