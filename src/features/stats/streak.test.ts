import { describe, expect, it } from 'vitest';
import { freeStatsSession } from '@/test/freeStatsSession';
import { songStatsSession } from '@/test/songStatsSession';
import type { WeekStartDay } from '@/lib/schema';
import { addDays, dateOfDayKey, dayKeyOf, daysBetween, nextDayKey, weekStartOf } from './days';
import type { PracticeDated } from './sessionDay';
import {
  currentStreak,
  currentWeekStreak as currentWeekStreakIn,
  isWeekStreak,
  longestStreak,
  longestStreakRun,
  longestWeekStreak as longestWeekStreakIn,
  longestWeekStreakRun as longestWeekStreakRunIn,
  practiceDayKeys,
  practiceWeekKeys as practiceWeekKeysIn,
} from './streak';
import { hoursInLocalDay, inTimeZone } from '@/test/timeZone';

/** Monday weeks, the column's default: what every test means unless it names another day. */
const MONDAY = 1;
const SUNDAY = 0;
const mondayOf = (date: Date) => weekStartOf(date, MONDAY);
const currentWeekStreak = (sessions: readonly PracticeDated[], now: Date) =>
  currentWeekStreakIn(sessions, now, MONDAY);
const longestWeekStreak = (sessions: readonly PracticeDated[]) =>
  longestWeekStreakIn(sessions, MONDAY);
const longestWeekStreakRun = (sessions: readonly PracticeDated[]) =>
  longestWeekStreakRunIn(sessions, MONDAY);
const practiceWeekKeys = (sessions: readonly PracticeDated[]) =>
  practiceWeekKeysIn(sessions, MONDAY);

// Local-time dates throughout, so the tests mean the same in every zone. The
// summer-time cases cross the dates Europe and North America change their
// clocks; in a zone that changes then, a day is 23 or 25 hours long there.
const at = (year: number, month: number, day: number, hour = 12, minute = 0) =>
  new Date(year, month - 1, day, hour, minute);
const session = (date: Date) => ({ started_at: date.toISOString() });

describe('days', () => {
  it('keys a local day, and steps by the calendar', () => {
    expect(dayKeyOf(at(2026, 3, 5))).toBe('2026-03-05');
    expect(nextDayKey('2026-12-31')).toBe('2027-01-01');
    expect(dayKeyOf(addDays(at(2026, 3, 1), -1))).toBe('2026-02-28');
    expect(dateOfDayKey('2026-11-26').getTime()).toBe(new Date(2026, 10, 26).getTime());
  });

  it.each([
    ['spring forward (Europe)', at(2026, 3, 28), '2026-03-29', '2026-03-30'],
    ['fall back (Europe)', at(2026, 10, 24), '2026-10-25', '2026-10-26'],
    ['spring forward (North America)', at(2026, 3, 7), '2026-03-08', '2026-03-09'],
    ['fall back (North America)', at(2026, 10, 31), '2026-11-01', '2026-11-02'],
  ])('steps across %s one day at a time', (_name, from, second, third) => {
    expect(dayKeyOf(addDays(from, 1))).toBe(second);
    expect(dayKeyOf(addDays(from, 2))).toBe(third);
    expect(nextDayKey(second)).toBe(third);
  });
});

describe('longestStreakRun', () => {
  it('is null with no sessions', () => {
    expect(longestStreakRun([])).toBeNull();
  });

  it('gives the run its first and last day, across the end of a year', () => {
    const days = [at(2026, 12, 30), at(2026, 12, 31, 23), at(2027, 1, 1, 1), at(2027, 1, 3)];
    expect(longestStreakRun(days.map(session))).toEqual({
      days: 3,
      start: '2026-12-30',
      end: '2027-01-01',
    });
  });

  it('keeps the earlier of two runs as long, and a later one that is longer', () => {
    const two = [at(2026, 11, 1), at(2026, 11, 2), at(2026, 11, 10), at(2026, 11, 11)];
    expect(longestStreakRun(two.map(session))).toMatchObject({ days: 2, start: '2026-11-01' });
    expect(longestStreakRun([...two, at(2026, 11, 12)].map(session))).toEqual({
      days: 3,
      start: '2026-11-10',
      end: '2026-11-12',
    });
  });
});

describe('currentStreak', () => {
  const now = at(2026, 11, 26, 9);

  it('is 0 with no sessions, or none today or yesterday', () => {
    expect(currentStreak([], now)).toBe(0);
    expect(currentStreak([session(at(2026, 11, 24))], now)).toBe(0);
  });

  it('counts back from today', () => {
    const days = [at(2026, 11, 26, 8), at(2026, 11, 25), at(2026, 11, 24), at(2026, 11, 22)];
    expect(currentStreak(days.map(session), now)).toBe(3);
  });

  it('still runs this morning when the last session was yesterday', () => {
    const days = [at(2026, 11, 25, 22), at(2026, 11, 24)];
    expect(currentStreak(days.map(session), now)).toBe(2);
  });

  it('a gap of one day ends it', () => {
    const days = [at(2026, 11, 26, 8), at(2026, 11, 24), at(2026, 11, 23)];
    expect(currentStreak(days.map(session), now)).toBe(1);
  });

  it('counts several sessions on one day once', () => {
    const days = [at(2026, 11, 26, 7), at(2026, 11, 26, 8), at(2026, 11, 25, 20)];
    expect(currentStreak(days.map(session), now)).toBe(2);
  });

  it('goes by local midnight: 23:59 and 00:01 are two days', () => {
    const days = [at(2026, 11, 25, 23, 59), at(2026, 11, 26, 0, 1)];
    expect(currentStreak(days.map(session), at(2026, 11, 26, 0, 2))).toBe(2);
    expect(practiceDayKeys(days.map(session)).size).toBe(2);
  });

  it.each([
    ['Europe', at(2026, 3, 30, 8), [at(2026, 3, 28, 23), at(2026, 3, 29, 1), at(2026, 3, 30, 7)]],
    [
      'North America',
      at(2026, 11, 2, 8),
      [at(2026, 10, 31, 23), at(2026, 11, 1, 1), at(2026, 11, 2)],
    ],
  ])('runs through a summer-time change (%s)', (_name, today, days) => {
    expect(currentStreak(days.map(session), today)).toBe(3);
  });
});

describe('longestStreak', () => {
  it('finds the longest run anywhere in the history', () => {
    const days = [
      at(2026, 1, 1),
      at(2026, 1, 2),
      at(2026, 1, 3),
      at(2026, 1, 4),
      at(2026, 1, 10),
      at(2026, 1, 11),
    ];
    expect(longestStreak(days.map(session))).toBe(4);
  });

  it('runs across a month and a year end', () => {
    const days = [at(2025, 12, 30), at(2025, 12, 31), at(2026, 1, 1)];
    expect(longestStreak(days.map(session))).toBe(3);
  });

  it('is 0 with nothing, 1 with one day', () => {
    expect(longestStreak([])).toBe(0);
    expect(longestStreak([session(at(2026, 5, 5))])).toBe(1);
  });
});

// 26 November 2026 is a Thursday: its week runs Monday the 23rd to Sunday the
// 29th, the one before it the 16th to the 22nd.
describe('mondayOf', () => {
  it.each([
    ['a Monday', at(2026, 11, 23, 0, 1), '2026-11-23'],
    ['a Thursday', at(2026, 11, 26), '2026-11-23'],
    ['a Sunday night', at(2026, 11, 29, 23, 59), '2026-11-23'],
    ['the Monday after', at(2026, 11, 30), '2026-11-30'],
    ['a week across the end of a year', at(2027, 1, 2), '2026-12-28'],
  ])('is the Monday of the week of %s', (_name, date, monday) => {
    expect(dayKeyOf(mondayOf(date))).toBe(monday);
    expect(mondayOf(date).getHours()).toBe(0);
  });
});

describe('currentWeekStreak', () => {
  const now = at(2026, 11, 26, 9);

  it('is 0 with no sessions, or none this week or last', () => {
    expect(currentWeekStreak([], now)).toBe(0);
    expect(currentWeekStreak([session(at(2026, 11, 15))], now)).toBe(0);
  });

  it('counts back from this week, a practice day a week', () => {
    // This week, last week's Sunday, the Monday of the week before; then a week with none.
    const days = [at(2026, 11, 24), at(2026, 11, 22), at(2026, 11, 9), at(2026, 10, 30)];
    expect(currentWeekStreak(days.map(session), now)).toBe(3);
  });

  it('still runs on Monday morning when the last practice was last week', () => {
    const days = [at(2026, 11, 16), at(2026, 11, 15)];
    expect(currentWeekStreak(days.map(session), at(2026, 11, 23, 8))).toBe(2);
    // And to the end of that Sunday; the Monday after, it is over.
    expect(currentWeekStreak(days.map(session), at(2026, 11, 29, 23, 59))).toBe(2);
    expect(currentWeekStreak(days.map(session), at(2026, 11, 30, 0, 1))).toBe(0);
  });

  it('a week with no practice ends it', () => {
    const days = [at(2026, 11, 24), at(2026, 11, 10), at(2026, 11, 3)];
    expect(currentWeekStreak(days.map(session), now)).toBe(1);
  });

  it('counts a week once however many of its days were practised', () => {
    const days = [at(2026, 11, 23), at(2026, 11, 24), at(2026, 11, 25), at(2026, 11, 26, 8)];
    expect(currentWeekStreak(days.map(session), now)).toBe(1);
    expect(practiceWeekKeys(days.map(session))).toEqual(new Set(['2026-11-23']));
  });

  it('goes by local midnight on Sunday: 23:59 and 00:01 are two weeks', () => {
    const days = [at(2026, 11, 22, 23, 59), at(2026, 11, 23, 0, 1)];
    expect(currentWeekStreak(days.map(session), at(2026, 11, 23, 0, 2))).toBe(2);
    expect(practiceWeekKeys(days.map(session)).size).toBe(2);
  });

  it('two practice days thirteen days apart are two weeks in a row', () => {
    const days = [at(2026, 11, 9), at(2026, 11, 22)];
    expect(currentWeekStreak(days.map(session), at(2026, 11, 22, 20))).toBe(2);
    expect(currentStreak(days.map(session), at(2026, 11, 22, 20))).toBe(1);
  });

  it('runs across the end of a year, in the week both years share', () => {
    // 28 December 2026 to 3 January 2027 is one week.
    const days = [at(2026, 12, 21), at(2026, 12, 30), at(2027, 1, 2), at(2027, 1, 5)];
    expect(currentWeekStreak(days.map(session), at(2027, 1, 6))).toBe(3);
  });

  it('does not count a week after this one (a device whose clock was ahead)', () => {
    const days = [at(2026, 11, 24), at(2026, 12, 1)];
    expect(currentWeekStreak(days.map(session), now)).toBe(1);
  });
});

describe('longestWeekStreakRun', () => {
  it('is null with no sessions', () => {
    expect(longestWeekStreakRun([])).toBeNull();
    expect(longestWeekStreak([])).toBe(0);
    expect(longestWeekStreak([session(at(2026, 5, 5))])).toBe(1);
  });

  it('gives the run its first and last practice day, not a Monday or a Sunday', () => {
    const days = [at(2026, 11, 4), at(2026, 11, 10), at(2026, 11, 14), at(2026, 11, 28)];
    expect(longestWeekStreakRun(days.map(session))).toEqual({
      weeks: 2,
      start: '2026-11-04',
      end: '2026-11-14',
    });
  });

  it('keeps the earlier of two runs as long, and a later one that is longer', () => {
    const two = [at(2026, 10, 6), at(2026, 10, 13), at(2026, 11, 3), at(2026, 11, 10)];
    expect(longestWeekStreakRun(two.map(session))).toEqual({
      weeks: 2,
      start: '2026-10-06',
      end: '2026-10-13',
    });
    expect(longestWeekStreakRun([...two, at(2026, 11, 17)].map(session))).toEqual({
      weeks: 3,
      start: '2026-11-03',
      end: '2026-11-17',
    });
  });

  it('moves the longest run’s last day on while it is still the same number of weeks', () => {
    const days = [at(2026, 11, 3), at(2026, 11, 10), at(2026, 11, 12)];
    expect(longestWeekStreakRun(days.map(session))).toEqual({
      weeks: 2,
      start: '2026-11-03',
      end: '2026-11-12',
    });
  });

  it('a later run as long, still gaining days, never takes the record', () => {
    const days = [
      at(2026, 10, 6),
      at(2026, 10, 13),
      at(2026, 11, 3),
      at(2026, 11, 10),
      at(2026, 11, 12),
    ];
    expect(longestWeekStreakRun(days.map(session))).toMatchObject({
      start: '2026-10-06',
      end: '2026-10-13',
    });
  });

  it('runs across the end of a year', () => {
    const days = [at(2026, 12, 21), at(2026, 12, 30), at(2027, 1, 5)];
    expect(longestWeekStreak(days.map(session))).toBe(3);
  });
});

describe('isWeekStreak', () => {
  it('waits for a second week: one week only says this week was practised', () => {
    expect([0, 1, 2, 3].map(isWeekStreak)).toEqual([false, false, true, true]);
  });
});

// The cases above run in whatever zone the machine is in, which may never
// change its clocks (CI runs in UTC). These pin zones that do, both
// hemispheres. The 25-hour day is the one that catches stepping by 24 hours:
// from 23:30 on the day the clocks go back, 24 hours earlier is still that day.
describe.each([
  ['Europe/London', { fallBack: [2026, 10, 25], springForward: [2026, 3, 29] }],
  ['America/New_York', { fallBack: [2026, 11, 1], springForward: [2026, 3, 8] }],
  ['Australia/Sydney', { fallBack: [2026, 4, 5], springForward: [2026, 10, 4] }],
] as const)('in %s', (zone, { fallBack, springForward }) => {
  inTimeZone(zone);
  const changes = [
    ['the clocks go back', fallBack],
    ['the clocks go forward', springForward],
  ] as const;

  it('has a 25-hour and a 23-hour day where the tests expect them', () => {
    expect(hoursInLocalDay(at(fallBack[0], fallBack[1], fallBack[2]))).toBe(25);
    expect(hoursInLocalDay(at(springForward[0], springForward[1], springForward[2]))).toBe(23);
  });

  it.each(changes)('late on the day %s, counts that day once and the two before', (_, change) => {
    const [y, m, d] = change;
    const days = [at(y, m, d - 2, 21), at(y, m, d - 1, 0, 30), at(y, m, d, 1, 30)];
    expect(currentStreak(days.map(session), at(y, m, d, 23, 30))).toBe(3);
    expect(longestStreak(days.map(session))).toBe(3);
    expect(practiceDayKeys(days.map(session)).size).toBe(3);
  });

  it.each(changes)('just after midnight following the day %s, still runs', (_, change) => {
    const [y, m, d] = change;
    const days = [at(y, m, d - 1, 20), at(y, m, d, 23, 45)];
    expect(currentStreak(days.map(session), at(y, m, d + 1, 0, 15))).toBe(2);
  });

  it.each(changes)('a day off on the day %s ends the streak', (_, change) => {
    const [y, m, d] = change;
    const days = [at(y, m, d - 1, 23, 50), at(y, m, d + 1, 0, 10)];
    expect(currentStreak(days.map(session), at(y, m, d + 1, 9))).toBe(1);
    expect(longestStreak(days.map(session))).toBe(1);
  });

  // Each of these changes is on a Sunday, the last day of its week: stepping
  // a week as 168 hours from the Monday after would land on the Sunday before
  // (a 25-hour day in the week) or skip to the Tuesday.
  it.each(changes)('the weeks either side of the Sunday %s are two weeks in a row', (_, change) => {
    const [y, m, d] = change;
    const days = [at(y, m, d - 7, 12), at(y, m, d, 23, 30), at(y, m, d + 1, 0, 30)];
    expect(practiceWeekKeys(days.map(session)).size).toBe(3);
    expect(currentWeekStreak(days.map(session), at(y, m, d + 1, 8))).toBe(3);
    expect(currentWeekStreak(days.map(session), at(y, m, d + 8, 23, 30))).toBe(3);
    expect(currentWeekStreak(days.map(session), at(y, m, d + 15, 0, 30))).toBe(0);
    expect(longestWeekStreak(days.map(session))).toBe(3);
  });

  // In Sunday weeks the same Sunday is the first day of its week, not the last: the day
  // before it is the week before, and a week stepped as 168 hours from it misses the next.
  it.each(changes)('in Sunday weeks, the Sunday %s begins its week', (_, change) => {
    const [y, m, d] = change;
    const days = [at(y, m, d - 1, 12), at(y, m, d, 23, 30), at(y, m, d + 7, 0, 30)];
    const sessions = days.map(session);
    expect([...practiceWeekKeysIn(sessions, SUNDAY)].sort()).toEqual(
      [at(y, m, d - 7), at(y, m, d), at(y, m, d + 7)].map(dayKeyOf),
    );
    expect(currentWeekStreakIn(sessions, at(y, m, d + 7, 8), SUNDAY)).toBe(3);
    // Saturday night of the week after: that week has none, the one before it holds the streak.
    expect(currentWeekStreakIn(sessions, at(y, m, d + 20, 23, 30), SUNDAY)).toBe(3);
    expect(currentWeekStreakIn(sessions, at(y, m, d + 21, 0, 30), SUNDAY)).toBe(0);
    expect(longestWeekStreakIn(sessions, SUNDAY)).toBe(3);
  });

  it.each(changes)('a week off, the one that ends on the Sunday %s, ends it', (_, change) => {
    const [y, m, d] = change;
    const days = [at(y, m, d - 7, 23, 50), at(y, m, d + 1, 0, 10)];
    expect(currentWeekStreak(days.map(session), at(y, m, d + 1, 9))).toBe(1);
    expect(longestWeekStreak(days.map(session))).toBe(1);
  });
});

describe('whole-song sessions (Unit 21)', () => {
  it('a week of only whole-song play keeps the weekly streak', () => {
    const sessions = [
      session(at(2026, 11, 10)),
      songStatsSession(at(2026, 11, 18)),
      session(at(2026, 11, 26)),
    ];
    expect(currentWeekStreak(sessions, at(2026, 11, 26, 18))).toBe(3);
    expect(longestWeekStreak(sessions)).toBe(3);
  });

  it('a day of only whole-song play keeps the streak', () => {
    const sessions = [
      session(at(2026, 11, 24)),
      songStatsSession(at(2026, 11, 25)),
      session(at(2026, 11, 26)),
    ];
    expect(currentStreak(sessions, at(2026, 11, 26, 18))).toBe(3);
    expect(longestStreak(sessions)).toBe(3);
  });
});

describe('practice added by hand (Unit 22)', () => {
  const entry = (day: string) => ({ kind: 'outside' as const, practised_on: day });

  it('keeps a streak going on a day with nothing in the app', () => {
    const sessions = [session(at(2026, 11, 24)), entry('2026-11-25'), session(at(2026, 11, 26))];
    expect(currentStreak(sessions, at(2026, 11, 26, 20))).toBe(3);
    expect(longestStreakRun(sessions)).toEqual({ days: 3, start: '2026-11-24', end: '2026-11-26' });
  });

  it('starts one from nothing: a new user’s first day can be practice outside the app', () => {
    expect(currentStreak([entry('2026-11-26')], at(2026, 11, 26, 8))).toBe(1);
  });

  it('counts a day once, with the app’s time on it too', () => {
    expect(practiceDayKeys([entry('2026-11-26'), session(at(2026, 11, 26))]).size).toBe(1);
  });

  it('keeps a weekly streak going in a week with nothing in the app', () => {
    const sessions = [session(at(2026, 11, 10)), entry('2026-11-18'), session(at(2026, 11, 26))];
    expect(currentWeekStreak(sessions, at(2026, 11, 26, 20))).toBe(3);
    expect(longestWeekStreakRun(sessions)).toEqual({
      weeks: 3,
      start: '2026-11-10',
      end: '2026-11-26',
    });
  });

  describe('west of UTC, where midnight UTC of a date is the evening before', () => {
    inTimeZone('Etc/GMT+7');

    it('an entry on a Monday is in the week that Monday begins, never the week before', () => {
      // 16 Nov 2026 is a Monday. As an instant at midnight UTC it would be Sunday the 15th here.
      expect([...practiceWeekKeys([entry('2026-11-16')])]).toEqual(['2026-11-16']);
      const sessions = [entry('2026-11-16'), entry('2026-11-23')];
      expect(currentWeekStreak(sessions, at(2026, 11, 24, 9))).toBe(2);
      expect(longestWeekStreak(sessions)).toBe(2);
    });

    it('an entry on a Sunday begins a Sunday week, never the Saturday’s', () => {
      // 15 Nov 2026 is a Sunday. As an instant at midnight UTC it would be Saturday the 14th here.
      expect([...practiceWeekKeysIn([entry('2026-11-15')], SUNDAY)]).toEqual(['2026-11-15']);
      const sessions = [entry('2026-11-14'), entry('2026-11-15')];
      expect(currentWeekStreakIn(sessions, at(2026, 11, 15, 9), SUNDAY)).toBe(2);
    });
  });
});

describe('weekStartOf, for every day a week can start on', () => {
  const EVERY_DAY: WeekStartDay[] = [0, 1, 2, 3, 4, 5, 6];

  it.each(EVERY_DAY)(
    'day %i: the latest such weekday on or before the date, at midnight',
    (weekStartsOn) => {
      // A fortnight of afternoons, so every weekday is met twice.
      for (let offset = 0; offset < 14; offset += 1) {
        const date = at(2026, 11, 9 + offset, 15, 30);
        const start = weekStartOf(date, weekStartsOn);
        expect(start.getDay()).toBe(weekStartsOn);
        expect(start.getHours()).toBe(0);
        const daysBack = daysBetween(start, date);
        expect(daysBack).toBeGreaterThanOrEqual(0);
        expect(daysBack).toBeLessThanOrEqual(6);
      }
    },
  );

  it('a week’s first day is the start of its own week, its last day the start six days back', () => {
    expect(dayKeyOf(weekStartOf(at(2026, 11, 15, 0, 1), SUNDAY))).toBe('2026-11-15');
    expect(dayKeyOf(weekStartOf(at(2026, 11, 21, 23, 59), SUNDAY))).toBe('2026-11-15');
    expect(dayKeyOf(weekStartOf(at(2027, 1, 1), SUNDAY))).toBe('2026-12-27');
  });
});

// 14 November 2026 is a Saturday, the 15th a Sunday, the 16th a Monday.
describe('weekly streaks in weeks that start on another day', () => {
  const saturday = session(at(2026, 11, 14));
  const sunday = session(at(2026, 11, 15));
  const monday = session(at(2026, 11, 16));

  it('a Saturday and the Sunday after are one Monday week and two Sunday weeks', () => {
    const sessions = [saturday, sunday];
    const now = at(2026, 11, 15, 20);
    expect(currentWeekStreakIn(sessions, now, MONDAY)).toBe(1);
    expect(currentWeekStreakIn(sessions, now, SUNDAY)).toBe(2);
    expect(longestWeekStreakIn(sessions, MONDAY)).toBe(1);
    expect(longestWeekStreakIn(sessions, SUNDAY)).toBe(2);
  });

  it('a Sunday and the Monday after are two Monday weeks and one Sunday week', () => {
    const sessions = [sunday, monday];
    const now = at(2026, 11, 16, 20);
    expect(currentWeekStreakIn(sessions, now, MONDAY)).toBe(2);
    expect(currentWeekStreakIn(sessions, now, SUNDAY)).toBe(1);
  });

  it('is lost when a whole week has passed with none: at Sunday’s midnight in Sunday weeks, Monday’s in Monday weeks', () => {
    const sessions = [session(at(2026, 11, 4)), saturday];
    expect(currentWeekStreakIn(sessions, at(2026, 11, 15, 9), SUNDAY)).toBe(2);
    expect(currentWeekStreakIn(sessions, at(2026, 11, 21, 23, 59), SUNDAY)).toBe(2);
    expect(currentWeekStreakIn(sessions, at(2026, 11, 22, 0, 1), SUNDAY)).toBe(0);
    expect(currentWeekStreakIn(sessions, at(2026, 11, 22, 23, 59), MONDAY)).toBe(2);
    expect(currentWeekStreakIn(sessions, at(2026, 11, 23, 0, 1), MONDAY)).toBe(0);
  });

  it('dates the longest run by its practice days, whatever day the week starts on', () => {
    const sessions = [session(at(2026, 11, 4)), saturday];
    expect(longestWeekStreakRunIn(sessions, SUNDAY)).toEqual({
      weeks: 2,
      start: '2026-11-04',
      end: '2026-11-14',
    });
  });

  it('keys a week by its first day', () => {
    expect([...practiceWeekKeysIn([saturday], MONDAY)]).toEqual(['2026-11-09']);
    expect([...practiceWeekKeysIn([saturday], SUNDAY)]).toEqual(['2026-11-08']);
    expect([...practiceWeekKeysIn([saturday], 6)]).toEqual(['2026-11-14']);
  });
});

describe('free practice (Unit 23)', () => {
  it('a day of only free practice keeps the streak, and starts one with no song at all', () => {
    const sessions = [
      session(at(2026, 11, 24)),
      freeStatsSession(at(2026, 11, 25)),
      session(at(2026, 11, 26)),
    ];
    expect(currentStreak(sessions, at(2026, 11, 26, 18))).toBe(3);
    expect(longestStreak(sessions)).toBe(3);
    expect(currentStreak([freeStatsSession(at(2026, 11, 26))], at(2026, 11, 26, 18))).toBe(1);
  });

  it('a week of only free practice keeps the weekly streak, as it keeps the daily one', () => {
    // Tuesday 10, Wednesday 18 and Thursday 26 November 2026: three calendar weeks running,
    // the middle one with nothing but a click.
    const sessions = [
      session(at(2026, 11, 10)),
      freeStatsSession(at(2026, 11, 18)),
      session(at(2026, 11, 26)),
    ];
    expect(currentWeekStreak(sessions, at(2026, 11, 26, 20))).toBe(3);
    expect(longestWeekStreak(sessions)).toBe(3);
    expect(longestWeekStreakRun(sessions)).toEqual({
      weeks: 3,
      start: '2026-11-10',
      end: '2026-11-26',
    });
    // Without it the run is broken: the week of the 16th has no practice day.
    const without = [session(at(2026, 11, 10)), session(at(2026, 11, 26))];
    expect(currentWeekStreak(without, at(2026, 11, 26, 20))).toBe(1);
  });

  it('starts a weekly streak with no song at all: free practice in two weeks running', () => {
    const sessions = [freeStatsSession(at(2026, 11, 22)), freeStatsSession(at(2026, 11, 23))];
    // A Sunday and the Monday after are two calendar weeks.
    expect([...practiceWeekKeys(sessions)].sort()).toEqual(['2026-11-16', '2026-11-23']);
    expect(currentWeekStreak(sessions, at(2026, 11, 23, 20))).toBe(2);
    expect(isWeekStreak(currentWeekStreak(sessions, at(2026, 11, 23, 20)))).toBe(true);
  });

  it('counts a day once with practice added by hand on it too (Unit 22)', () => {
    const entry = { kind: 'outside' as const, practised_on: '2026-11-26' };
    expect(practiceDayKeys([entry, freeStatsSession(at(2026, 11, 26))]).size).toBe(1);
  });
});
