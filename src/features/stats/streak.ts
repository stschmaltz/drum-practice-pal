/**
 * Practice streaks. Pure. A streak is a run of consecutive local calendar
 * days with at least one logged session. The current one ends today or
 * yesterday: a drummer who practised every day up to yesterday still has
 * their streak this morning, and loses it only once today has passed too.
 *
 * A weekly streak is the same in calendar weeks (the practice-days map's
 * weeks): a run of consecutive weeks with at least one practice day each, the
 * current one ending this week or last. It is the streak of a drummer who
 * practises a few times a week, whose daily streak is nearly always 0. The
 * day a week begins on is the account's (`weekStartsOn`, Monday unless set
 * otherwise), so every weekly function takes it.
 */
import type { WeekStartDay } from '@/lib/schema';
import { addDays, dateOfDayKey, dayKeyOf, nextDayKey, weekStartOf, type DayKey } from './days';
import { sessionDay, type PracticeDated } from './sessionDay';

/**
 * Every local day with a session, or with practice added by hand: every kind
 * counts, so a day of practice added by hand (Unit 22) keeps a streak like
 * any other.
 */
export function practiceDayKeys(sessions: readonly PracticeDated[]): Set<DayKey> {
  return new Set(sessions.map(sessionDay));
}

/** Days in the streak running now: 0 when neither today nor yesterday has a session. */
export function currentStreak(sessions: readonly PracticeDated[], now: Date): number {
  const days = practiceDayKeys(sessions);
  let day = days.has(dayKeyOf(now)) ? now : addDays(now, -1);
  let count = 0;
  while (days.has(dayKeyOf(day))) {
    count += 1;
    day = addDays(day, -1);
  }
  return count;
}

export interface StreakRun {
  days: number;
  /** Its first and last day. */
  start: DayKey;
  end: DayKey;
}

/**
 * The longest run of practice days there has ever been, with when it was;
 * null with no sessions. Of two runs as long, the earlier: a record stands
 * until it is beaten.
 */
export function longestStreakRun(sessions: readonly PracticeDated[]): StreakRun | null {
  const days = [...practiceDayKeys(sessions)].sort();
  let longest: StreakRun | null = null;
  let run: StreakRun | null = null;
  for (const day of days) {
    run =
      run !== null && nextDayKey(run.end) === day
        ? { days: run.days + 1, start: run.start, end: day }
        : { days: 1, start: day, end: day };
    if (longest === null || run.days > longest.days) longest = run;
  }
  return longest;
}

/** How many days the longest run of practice days lasted. */
export function longestStreak(sessions: readonly PracticeDated[]): number {
  return longestStreakRun(sessions)?.days ?? 0;
}

/** A calendar week as the day key of its first day. */
const weekKeyOf = (day: DayKey, weekStartsOn: WeekStartDay): DayKey =>
  dayKeyOf(weekStartOf(dateOfDayKey(day), weekStartsOn));

/** The week after, by the calendar: seven days on, never 168 hours. */
const nextWeekKey = (week: DayKey): DayKey => dayKeyOf(addDays(dateOfDayKey(week), 7));

/** Every calendar week with a practice day in it, as its first day's key. */
export function practiceWeekKeys(
  sessions: readonly PracticeDated[],
  weekStartsOn: WeekStartDay,
): Set<DayKey> {
  return new Set([...practiceDayKeys(sessions)].map((day) => weekKeyOf(day, weekStartsOn)));
}

/**
 * Weeks in the weekly streak running now: 0 when neither this week nor last
 * week has a practice day. Last week's practice still holds it on the
 * morning a new week begins, as yesterday's holds the daily one.
 */
export function currentWeekStreak(
  sessions: readonly PracticeDated[],
  now: Date,
  weekStartsOn: WeekStartDay,
): number {
  const weeks = practiceWeekKeys(sessions, weekStartsOn);
  let weekStart = weekStartOf(now, weekStartsOn);
  if (!weeks.has(dayKeyOf(weekStart))) weekStart = addDays(weekStart, -7);
  let count = 0;
  while (weeks.has(dayKeyOf(weekStart))) {
    count += 1;
    weekStart = addDays(weekStart, -7);
  }
  return count;
}

export interface WeekStreakRun {
  weeks: number;
  /**
   * The first practice day of its first week and the last of its last: days
   * that were practised, never a week's first or last day that wasn't (a run
   * still going would otherwise end on a day that hasn't come).
   */
  start: DayKey;
  end: DayKey;
}

/**
 * The longest run of practice weeks there has ever been, with when it was;
 * null with no sessions. Of two runs as long, the earlier.
 */
export function longestWeekStreakRun(
  sessions: readonly PracticeDated[],
  weekStartsOn: WeekStartDay,
): WeekStreakRun | null {
  const days = [...practiceDayKeys(sessions)].sort();
  let longest: WeekStreakRun | null = null;
  let run: WeekStreakRun | null = null;
  let runWeek: DayKey | null = null;
  for (const day of days) {
    const week = weekKeyOf(day, weekStartsOn);
    if (run !== null && week === runWeek) {
      run = { weeks: run.weeks, start: run.start, end: day };
    } else if (run !== null && runWeek !== null && nextWeekKey(runWeek) === week) {
      run = { weeks: run.weeks + 1, start: run.start, end: day };
    } else {
      run = { weeks: 1, start: day, end: day };
    }
    runWeek = week;
    // The same run a day on is still the longest: its last day moves with it.
    if (longest === null || run.weeks > longest.weeks || run.start === longest.start) longest = run;
  }
  return longest;
}

/** How many weeks the longest run of practice weeks lasted. */
export function longestWeekStreak(
  sessions: readonly PracticeDated[],
  weekStartsOn: WeekStartDay,
): number {
  return longestWeekStreakRun(sessions, weekStartsOn)?.weeks ?? 0;
}

/**
 * Weeks a weekly streak takes before the app says it: one week only restates
 * "practised this week" (or last), as one day's records restate the day.
 */
export const WEEK_STREAK_FROM_WEEKS = 2;

/** Whether a count of weeks is a weekly streak worth saying. */
export const isWeekStreak = (weeks: number) => weeks >= WEEK_STREAK_FROM_WEEKS;
