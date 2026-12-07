/**
 * The day a calendar week begins on (`user_settings.week_starts_on`), in
 * words. Pure, and shared by Settings, which sets it, and Stats, which counts
 * weekly streaks and draws the practice-days map in those weeks.
 */
import { isWeekStartDay, WEEK_START_DEFAULT, type WeekStartDay } from './schema';

/** English, like the copy round them, indexed as `Date.getDay()`. */
export const WEEKDAY_NAMES = [
  'Sunday',
  'Monday',
  'Tuesday',
  'Wednesday',
  'Thursday',
  'Friday',
  'Saturday',
] as const satisfies Record<WeekStartDay, string>;

/**
 * A stored week start as one the week maths can use: Monday for a value that
 * isn't a day, which is also what a settings row cached by a build from
 * before the column has (nothing at all).
 */
export function weekStartFrom(value: unknown): WeekStartDay {
  return typeof value === 'number' && isWeekStartDay(value) ? value : WEEK_START_DEFAULT;
}

/** The week's last day: the one before the day it starts on. */
const lastDayOf = (weekStartsOn: WeekStartDay) => ((weekStartsOn + 6) % 7) as WeekStartDay;

/** "Monday to Sunday", "Sunday to Saturday": a calendar week, named by its first and last day. */
export function weekSpanLabel(weekStartsOn: WeekStartDay): string {
  return `${WEEKDAY_NAMES[weekStartsOn]} to ${WEEKDAY_NAMES[lastDayOf(weekStartsOn)]}`;
}
