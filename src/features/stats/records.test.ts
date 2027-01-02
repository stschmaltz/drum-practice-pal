import { describe, expect, it } from 'vitest';
import { freeStatsSession } from '@/test/freeStatsSession';
import { outsideStatsSession } from '@/test/outsideStatsSession';
import { songStatsSession } from '@/test/songStatsSession';
import { inTimeZone } from '@/test/timeZone';
import { hasRecords, practiceRecords as practiceRecordsIn } from './records';
import type { StatsSession } from './totals';

/** Monday weeks, the column's default: what every test means unless it names another day. */
const MONDAY = 1;
const SUNDAY = 0;
const practiceRecords = (sessions: readonly StatsSession[]) => practiceRecordsIn(sessions, MONDAY);

const at = (year: number, month: number, day: number, hour = 12, minute = 0) =>
  new Date(year, month - 1, day, hour, minute);

let nextId = 0;
function session(date: Date, duration_seconds = 60, loop_id = 'a'): StatsSession {
  nextId += 1;
  return {
    id: `s${String(nextId).padStart(4, '0')}`,
    loop_id,
    started_at: date.toISOString(),
    duration_seconds,
    speed_ratio: 0.8,
    repeats: 1,
  };
}

// 17 QA issue 7: on day one every record is that one session, said three times.
describe('hasRecords', () => {
  it('is false with no sessions, and with any number of sessions on one day', () => {
    expect(hasRecords([])).toBe(false);
    expect(hasRecords([session(at(2026, 11, 3, 8))])).toBe(false);
    expect(hasRecords([session(at(2026, 11, 3, 8)), session(at(2026, 11, 3, 23, 59))])).toBe(false);
  });

  it('is true from the second practice day, a minute past midnight included', () => {
    expect(hasRecords([session(at(2026, 11, 3, 23, 59)), session(at(2026, 11, 4, 0, 1))])).toBe(
      true,
    );
    expect(hasRecords([session(at(2026, 11, 3)), session(at(2026, 6, 1))])).toBe(true);
  });
});

describe('practiceRecords', () => {
  it('has no records with no sessions', () => {
    expect(practiceRecords([])).toEqual({
      longestStreak: null,
      longestWeekStreak: null,
      bestDay: null,
      longestSession: null,
    });
  });

  it('gives one session every record', () => {
    expect(practiceRecords([session(at(2026, 11, 3, 18, 30), 400, 'verse')])).toEqual({
      longestStreak: { days: 1, start: new Date(2026, 10, 3), end: new Date(2026, 10, 3) },
      // One week only restates the week.
      longestWeekStreak: null,
      bestDay: { date: new Date(2026, 10, 3), seconds: 400 },
      longestSession: {
        day: new Date(2026, 10, 3),
        seconds: 400,
        of: { kind: 'loop', loopId: 'verse' },
      },
    });
  });

  it('finds the longest streak with its first and last day, across a month and a year end', () => {
    const records = practiceRecords([
      session(at(2026, 12, 30)),
      session(at(2026, 12, 31)),
      session(at(2027, 1, 1)),
      session(at(2027, 1, 2)),
      // A day off, then a shorter run.
      session(at(2027, 1, 4)),
      session(at(2027, 1, 5)),
    ]);
    expect(records.longestStreak).toEqual({
      days: 4,
      start: new Date(2026, 11, 30),
      end: new Date(2027, 0, 2),
    });
  });

  it('finds the longest weekly streak from two weeks, with its first and last practice day', () => {
    // 23 to 29 November 2026 is a week: one day in it is no weekly streak.
    expect(
      practiceRecords([session(at(2026, 11, 24)), session(at(2026, 11, 26))]).longestWeekStreak,
    ).toBeNull();
    const records = practiceRecords([
      session(at(2026, 12, 23)),
      session(at(2026, 12, 30)),
      session(at(2027, 1, 2)),
      session(at(2027, 1, 7)),
      // A week with none, then a shorter run.
      session(at(2027, 1, 20)),
      session(at(2027, 1, 26)),
    ]);
    expect(records.longestWeekStreak).toEqual({
      weeks: 3,
      start: new Date(2026, 11, 23),
      end: new Date(2027, 0, 7),
    });
    // Its days were never two running.
    expect(records.longestStreak).toMatchObject({ days: 1 });
  });

  it('keeps the earlier of two weekly streaks as long', () => {
    const records = practiceRecords([
      session(at(2026, 10, 6)),
      session(at(2026, 10, 13)),
      session(at(2026, 11, 3)),
      session(at(2026, 11, 10)),
    ]);
    expect(records.longestWeekStreak).toEqual({
      weeks: 2,
      start: new Date(2026, 9, 6),
      end: new Date(2026, 9, 13),
    });
  });

  it('keeps the earlier of two streaks as long', () => {
    const records = practiceRecords([
      session(at(2026, 11, 1)),
      session(at(2026, 11, 2)),
      session(at(2026, 11, 10)),
      session(at(2026, 11, 11)),
    ]);
    expect(records.longestStreak).toMatchObject({ days: 2, start: new Date(2026, 10, 1) });
  });

  it('sums a day’s sessions for the best day, by local day', () => {
    const records = practiceRecords([
      session(at(2026, 11, 3, 9), 500),
      session(at(2026, 11, 3, 23, 50), 300),
      // Ten minutes later is the next day.
      session(at(2026, 11, 4, 0, 0), 700),
      session(at(2026, 11, 5), 750),
    ]);
    expect(records.bestDay).toEqual({ date: new Date(2026, 10, 3), seconds: 800 });
    expect(records.longestSession).toMatchObject({ seconds: 750 });
  });

  it('keeps the earlier of two equal best days and of two equal longest sessions', () => {
    const records = practiceRecords([
      session(at(2026, 11, 9), 600, 'later'),
      session(at(2026, 11, 2), 600, 'earlier'),
    ]);
    expect(records.bestDay).toEqual({ date: new Date(2026, 10, 2), seconds: 600 });
    expect(records.longestSession).toMatchObject({
      of: { kind: 'loop', loopId: 'earlier' },
      seconds: 600,
    });
  });

  it('takes the longest single session, not the day with the most', () => {
    const records = practiceRecords([
      session(at(2026, 11, 2, 9), 400, 'a'),
      session(at(2026, 11, 2, 10), 400, 'a'),
      session(at(2026, 11, 7), 700, 'b'),
    ]);
    expect(records.bestDay).toEqual({ date: new Date(2026, 10, 2), seconds: 800 });
    expect(records.longestSession).toEqual({
      day: new Date(2026, 10, 7),
      seconds: 700,
      of: { kind: 'loop', loopId: 'b' },
    });
  });
});

// Unit 17 Test: ties and edges.
describe('practiceRecords, ties and edges', () => {
  const withId = (id: string, date: Date, seconds: number, loop_id: string): StatsSession => ({
    ...session(date, seconds, loop_id),
    id,
  });

  it('keeps the earliest of three equal days and sessions, whatever order they come in', () => {
    const three = [
      session(at(2026, 11, 9), 600, 'third'),
      session(at(2026, 11, 2), 600, 'first'),
      session(at(2026, 11, 5), 600, 'second'),
    ];
    for (const sessions of [three, [...three].reverse()]) {
      const records = practiceRecords(sessions);
      expect(records.bestDay).toEqual({ date: new Date(2026, 10, 2), seconds: 600 });
      expect(records.longestSession).toMatchObject({ of: { kind: 'loop', loopId: 'first' } });
    }
  });

  it('gives two equal sessions begun at the same instant the same answer in either order', () => {
    const pair = [
      withId('b', at(2026, 11, 2), 600, 'loop-b'),
      withId('a', at(2026, 11, 2), 600, 'loop-a'),
    ];
    expect(practiceRecords(pair).longestSession).toMatchObject({
      of: { kind: 'loop', loopId: 'loop-a' },
    });
    expect(practiceRecords([...pair].reverse()).longestSession).toMatchObject({
      of: { kind: 'loop', loopId: 'loop-a' },
    });
  });

  it('is beaten by one second more, on a later day', () => {
    const records = practiceRecords([session(at(2026, 11, 2), 600), session(at(2026, 11, 9), 601)]);
    expect(records.bestDay).toEqual({ date: new Date(2026, 10, 9), seconds: 601 });
    expect(records.longestSession).toMatchObject({ seconds: 601 });
  });

  it('splits a day at midnight: 23:59 and 00:01 are two days of a streak, not one best day', () => {
    const records = practiceRecords([
      session(at(2026, 11, 3, 23, 59), 500),
      session(at(2026, 11, 4, 0, 1), 500),
      session(at(2026, 11, 6, 9), 450),
      session(at(2026, 11, 6, 15), 450),
    ]);
    expect(records.bestDay).toEqual({ date: new Date(2026, 10, 6), seconds: 900 });
    expect(records.longestSession).toMatchObject({
      seconds: 500,
      day: new Date(2026, 10, 3),
    });
    // 3 and 4 November run on; the 6th stands alone.
    expect(records.longestStreak).toEqual({
      days: 2,
      start: new Date(2026, 10, 3),
      end: new Date(2026, 10, 4),
    });
  });

  it('one session ever, on the last minute of a year: a streak of one day that starts and ends on it', () => {
    const { longestStreak } = practiceRecords([session(at(2026, 12, 31, 23, 59), 45)]);
    expect(longestStreak).toEqual({
      days: 1,
      start: new Date(2026, 11, 31),
      end: new Date(2026, 11, 31),
    });
  });
});

describe.each([
  ['Europe/London', [2026, 10, 25], [2026, 3, 29]],
  ['America/New_York', [2026, 11, 1], [2026, 3, 8]],
  ['Australia/Sydney', [2026, 4, 5], [2026, 10, 4]],
] as const)('practiceRecords in %s', (zone, fallBack, springForward) => {
  inTimeZone(zone);

  it.each([
    ['the clocks go back', fallBack],
    ['the clocks go forward', springForward],
  ] as const)('sums the day %s as one day, in a streak of three', (_, [y, m, d]) => {
    const records = practiceRecords([
      session(new Date(y, m - 1, d - 1, 23, 59), 700),
      session(new Date(y, m - 1, d, 0, 30), 400),
      session(new Date(y, m - 1, d, 23, 30), 400),
      session(new Date(y, m - 1, d + 1, 0, 1), 700),
    ]);
    expect(records.bestDay).toEqual({ date: new Date(y, m - 1, d), seconds: 800 });
    expect(records.longestStreak).toEqual({
      days: 3,
      start: new Date(y, m - 1, d - 1),
      end: new Date(y, m - 1, d + 1),
    });
  });
});

describe('practiceRecords, whole-song sessions (Unit 21)', () => {
  it('names a whole song’s longest session by its song and source', () => {
    const { longestSession } = practiceRecords([
      session(at(2026, 11, 3), 600),
      songStatsSession(at(2026, 11, 4), {
        duration_seconds: 900,
        song_id: 'song-1',
        source: 'original',
        song: { title: 'Back in Black' },
      }),
    ]);
    expect(longestSession).toEqual({
      day: new Date(2026, 10, 4),
      seconds: 900,
      of: { kind: 'song', songId: 'song-1', source: 'original', title: 'Back in Black' },
    });
  });

  it('adds both kinds into the best day', () => {
    const { bestDay } = practiceRecords([
      session(at(2026, 11, 3), 600),
      session(at(2026, 11, 4), 300),
      songStatsSession(at(2026, 11, 4, 18), { duration_seconds: 400 }),
    ]);
    expect(bestDay?.seconds).toBe(700);
  });
});

describe('practiceRecords, practice added by hand (Unit 22)', () => {
  it('names the longest session "outside" with its note and its day', () => {
    const { longestSession, bestDay } = practiceRecords([
      session(at(2026, 11, 3), 600),
      outsideStatsSession('2026-11-04', 40, { note: 'Drumeo' }),
    ]);
    expect(longestSession).toEqual({
      day: new Date(2026, 10, 4),
      seconds: 2400,
      of: { kind: 'outside', note: 'Drumeo' },
    });
    expect(bestDay).toEqual({ date: new Date(2026, 10, 4), seconds: 2400 });
  });

  it('keeps the earlier of two equal sessions, by day', () => {
    const { longestSession } = practiceRecords([
      session(at(2026, 11, 5), 1800),
      outsideStatsSession('2026-11-04', 30),
    ]);
    expect(longestSession).toMatchObject({ of: { kind: 'outside', note: null } });
  });

  it('adds into the best day with the app’s own time, and makes a second day for hasRecords', () => {
    const sessions = [session(at(2026, 11, 3), 600), outsideStatsSession('2026-11-03', 5)];
    expect(practiceRecords(sessions).bestDay?.seconds).toBe(900);
    expect(hasRecords(sessions)).toBe(false);
    expect(hasRecords([...sessions, outsideStatsSession('2026-11-02', 5)])).toBe(true);
  });
});

describe('practiceRecords, free practice (Unit 23)', () => {
  it('names the longest session as free practice when it was one', () => {
    const { longestSession } = practiceRecords([
      session(at(2026, 11, 3), 600),
      freeStatsSession(at(2026, 11, 4), { duration_seconds: 900 }),
    ]);
    expect(longestSession).toEqual({
      // The day it was on (Unit 22's shape: every kind's longest carries its day, not its start).
      day: new Date(2026, 10, 4),
      seconds: 900,
      of: { kind: 'free' },
    });
  });

  it('says which drill it was on (Unit 33), and nothing for a row that names none', () => {
    const longestOf = (overrides: Parameters<typeof freeStatsSession>[1]) =>
      practiceRecords([freeStatsSession(at(2026, 11, 4), { duration_seconds: 900, ...overrides })])
        .longestSession?.of;
    expect(longestOf({ drill: 'flam-tap' })).toEqual({ kind: 'free', drill: 'flam-tap' });
    expect(longestOf({ drill: null })).toEqual({ kind: 'free' });
  });

  it('adds every kind into the best day, and counts its days in the longest streak', () => {
    const { bestDay, longestStreak } = practiceRecords([
      session(at(2026, 11, 3), 600),
      session(at(2026, 11, 4), 300),
      freeStatsSession(at(2026, 11, 4, 18), { duration_seconds: 400 }),
      freeStatsSession(at(2026, 11, 5), { duration_seconds: 100 }),
    ]);
    expect(bestDay?.seconds).toBe(700);
    expect(longestStreak?.days).toBe(3);
  });

  it('is enough for records on its own from the second day', () => {
    expect(hasRecords([freeStatsSession(at(2026, 11, 4))])).toBe(false);
    expect(hasRecords([freeStatsSession(at(2026, 11, 4)), freeStatsSession(at(2026, 11, 5))])).toBe(
      true,
    );
  });

  it('keeps a calendar week in the longest weekly streak, as a day of any other kind does', () => {
    // Three weeks running (Mondays 2, 9 and 16 November 2026), the middle one free practice alone.
    const { longestWeekStreak } = practiceRecords([
      session(at(2026, 11, 3), 600),
      freeStatsSession(at(2026, 11, 11), { duration_seconds: 300 }),
      session(at(2026, 11, 18), 600),
    ]);
    expect(longestWeekStreak).toMatchObject({ weeks: 3 });
  });

  it('is told from practice added by hand when the two tie: the entry, first in its day, keeps the record', () => {
    const { longestSession } = practiceRecords([
      freeStatsSession(at(2026, 11, 4, 9), { duration_seconds: 1800 }),
      outsideStatsSession('2026-11-04', 30),
    ]);
    expect(longestSession).toMatchObject({ of: { kind: 'outside', note: null } });
  });
});

describe('in weeks that start on another day', () => {
  it('counts the longest weekly streak in the account’s weeks', () => {
    // 14 November 2026 is a Saturday, the 15th a Sunday: one Monday week, two Sunday weeks.
    const sessions = [session(at(2026, 11, 14)), session(at(2026, 11, 15))];
    expect(practiceRecordsIn(sessions, MONDAY).longestWeekStreak).toBeNull();
    expect(practiceRecordsIn(sessions, SUNDAY).longestWeekStreak).toEqual({
      weeks: 2,
      start: new Date(2026, 10, 14),
      end: new Date(2026, 10, 15),
    });
  });

  it('leaves every other record as it was', () => {
    const sessions = [session(at(2026, 11, 14), 600), session(at(2026, 11, 15), 300)];
    const lessTheWeeks = (records: ReturnType<typeof practiceRecordsIn>) => ({
      ...records,
      longestWeekStreak: null,
    });
    expect(practiceRecordsIn(sessions, SUNDAY).longestWeekStreak).not.toBeNull();
    expect(lessTheWeeks(practiceRecordsIn(sessions, SUNDAY))).toEqual(
      lessTheWeeks(practiceRecordsIn(sessions, MONDAY)),
    );
  });
});
