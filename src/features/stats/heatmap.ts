/**
 * The Stats page's practice-day map: weeks as columns of days shaded by play
 * time, with its summary, its month names and its text alternative. Pure:
 * whatever needs today takes `now`.
 */
import type { WeekStartDay } from '@/lib/schema';
import {
  addDays,
  dateOfDayKey,
  dayKeyOf,
  daysBetween,
  startOfDay,
  weekStartOf,
  type DayKey,
} from './days';
import { sessionDay, type PracticeDated } from './sessionDay';
import { daysLabel, weeksLabel } from './statLabels';
import { secondsByDay, type PracticeDay, type StatsSession } from './totals';

export interface HeatmapDay extends PracticeDay {
  /** 0 for none, then 1 to 4 by play time (`heatLevel`). */
  level: HeatLevel;
  /** After today: not drawn, so the last column ends on the right weekday. */
  future: boolean;
  /** Before the first practice day ever: not drawn, so it can't read as a day missed. */
  beforeStart: boolean;
}

export type HeatLevel = 0 | 1 | 2 | 3 | 4;

/** Minutes at which a day reaches each shade, past none. */
const HEAT_STEPS_MINUTES = [10, 20, 40] as const;

export function heatLevel(seconds: number): HeatLevel {
  if (seconds <= 0) return 0;
  const minutes = seconds / 60;
  const step = HEAT_STEPS_MINUTES.findIndex((limit) => minutes < limit);
  return (step === -1 ? 4 : step + 1) as HeatLevel;
}

/** The map's most weeks on the Stats page. */
export const HEATMAP_MAX_WEEKS = 26;

/** The first day practised, of any kind, by its day (`sessionDay`): practice added by hand has no instant. */
function firstPracticeDay(sessions: readonly PracticeDated[]): DayKey | null {
  return sessions
    .map(sessionDay)
    .reduce<DayKey | null>(
      (earliest, day) => (earliest === null || day < earliest ? day : earliest),
      null,
    );
}

/**
 * How many weeks the map spans: from the week of the first practice day to
 * this one, at most `maxWeeks`. There is no fewest (Shane, 2027-01-01): weeks
 * from before the drummer began read as weeks they missed.
 */
export function heatmapWeekCount(
  sessions: readonly PracticeDated[],
  now: Date,
  weekStartsOn: WeekStartDay,
  maxWeeks = HEATMAP_MAX_WEEKS,
): number {
  const first = firstPracticeDay(sessions);
  if (first === null) return 1;
  const firstWeek = weekStartOf(dateOfDayKey(first), weekStartsOn);
  const weeks = daysBetween(firstWeek, weekStartOf(now, weekStartsOn)) / 7 + 1;
  // A first day ahead of this device's (added further east) still has this week to draw.
  return Math.min(Math.max(weeks, 1), maxWeeks);
}

/**
 * The last `weeks` weeks (`heatmapWeekCount` unless told) as columns of seven
 * days, the week's first day (`weekStartsOn`) first, oldest week first. The
 * last column is this week, with the days after today marked `future`; the
 * days before the first practice day are marked `beforeStart`.
 */
export function practiceHeatmap(
  sessions: readonly StatsSession[],
  now: Date,
  weekStartsOn: WeekStartDay,
  weeks = heatmapWeekCount(sessions, now, weekStartsOn),
): HeatmapDay[][] {
  const byDay = secondsByDay(sessions);
  const today = startOfDay(now);
  const todayKey = dayKeyOf(now);
  const firstDay = firstPracticeDay(sessions);
  // Never today, which the map always shows, when the first practice day is ahead of it.
  const start = firstDay !== null && firstDay < todayKey ? firstDay : todayKey;
  const firstWeek = addDays(weekStartOf(today, weekStartsOn), -(weeks - 1) * 7);
  return Array.from({ length: weeks }, (_, week) =>
    Array.from({ length: 7 }, (_, weekday) => {
      const date = addDays(firstWeek, week * 7 + weekday);
      const key = dayKeyOf(date);
      const future = date.getTime() > today.getTime();
      const seconds = future ? 0 : (byDay.get(key) ?? 0);
      return {
        key,
        date,
        seconds,
        today: key === todayKey,
        future,
        beforeStart: key < start,
        level: heatLevel(seconds),
      };
    }),
  );
}

/** One calendar week of the map. */
export interface HeatmapWeek {
  /** Its first day, at midnight. */
  start: Date;
  /** Days of it that were practised. */
  days: number;
  seconds: number;
}

/**
 * The map week by week, oldest first: its text alternative (17 QA issue 3), a
 * row a week rather than 180 day rows.
 */
export function heatmapWeekRows(weeks: readonly (readonly HeatmapDay[])[]): HeatmapWeek[] {
  return weeks.flatMap((week) => {
    const firstDay = week[0];
    if (!firstDay) return [];
    return [
      {
        start: firstDay.date,
        days: week.filter((day) => day.seconds > 0).length,
        seconds: week.reduce((total, day) => total + day.seconds, 0),
      },
    ];
  });
}

export interface HeatmapSummary {
  /** Weeks drawn, this one included. */
  weeksShown: number;
  daysPractised: number;
  /**
   * The calendar week with the most play time (the earlier one on a tie).
   * Null until two days of the map were practised, and while it is one week:
   * the best week of one day is that day again (17 QA issue 7), and the best
   * of one week is that week.
   */
  bestWeek: HeatmapWeek | null;
}

/** Practised days it takes before a best week says more than the day itself. */
const BEST_WEEK_FROM_DAYS = 2;

/** The heatmap's numbers: how many of its days were practised, and its best week. */
export function heatmapSummary(weeks: readonly (readonly HeatmapDay[])[]): HeatmapSummary {
  const rows = heatmapWeekRows(weeks);
  const daysPractised = rows.reduce((total, week) => total + week.days, 0);
  let bestWeek: HeatmapWeek | null = null;
  for (const week of rows) {
    if (week.seconds > (bestWeek?.seconds ?? 0)) bestWeek = week;
  }
  return {
    weeksShown: weeks.length,
    daysPractised,
    bestWeek: weeks.length > 1 && daysPractised >= BEST_WEEK_FROM_DAYS ? bestWeek : null,
  };
}

/** What the map covers, beside its heading: "Last 12 weeks", or "This week" when it is one. */
export function heatmapSpanLabel(weeksShown: number): string {
  return weeksShown === 1 ? 'This week' : `Last ${weeksLabel(weeksShown)}`;
}

/**
 * The map's one-line summary. In weeks, which the map is made of: a count of
 * days shown moved through the week (17 QA issue 8).
 */
export function heatmapLine({
  daysPractised,
  weeksShown,
}: Pick<HeatmapSummary, 'daysPractised' | 'weeksShown'>): string {
  const span = weeksShown === 1 ? 'this week' : `in the last ${weeksLabel(weeksShown)}`;
  return `Practised on ${daysLabel(daysPractised)} ${span}.`;
}

/** How close two month names over the heatmap may come, in columns, before the first is dropped. */
const MONTH_LABEL_MIN_COLUMNS = 3;

/**
 * Where the heatmap names a month: the column of the first week that starts
 * in it. The map's first week goes by its first day drawn, which is later than
 * the week's own first day when the drummer began mid-week. The part-month the
 * map opens on is named at column 0 only when the next month's name is far
 * enough along not to run into it.
 */
export function heatmapMonths(
  weeks: readonly (readonly HeatmapDay[])[],
): { column: number; date: Date; anchor: 'start' | 'end' }[] {
  const labels: { column: number; date: Date; anchor: 'start' | 'end' }[] = [];
  const firstDrawn = weeks.map((week) => week.find((day) => !day.beforeStart)?.date);
  firstDrawn.forEach((firstDay, column) => {
    const before = firstDrawn[column - 1];
    if (!firstDay) return;
    if (column === 0 || (before && before.getMonth() !== firstDay.getMonth())) {
      // A name needs the width of a few columns. With fewer than that from its own column
      // to the map's right edge it would be cut off there, so it ends at its column's
      // right edge instead of starting at its left.
      const columnsToEdge = weeks.length - column;
      const anchor = columnsToEdge < MONTH_LABEL_MIN_COLUMNS ? 'end' : 'start';
      labels.push({ column, date: firstDay, anchor });
    }
  });
  const [first, second] = labels;
  if (first && second && second.column - first.column < MONTH_LABEL_MIN_COLUMNS) labels.shift();
  return labels;
}
