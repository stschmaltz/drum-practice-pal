import { describe, expect, it } from 'vitest';
import { WEEK_START_DAYS, WEEK_START_DEFAULT } from './schema';
import { WEEKDAY_NAMES, weekSpanLabel, weekStartFrom } from './weekStart';

describe('weekStartFrom', () => {
  it.each(WEEK_START_DAYS)('keeps %i, a day of the week', (day) => {
    expect(weekStartFrom(day)).toBe(day);
  });

  // `undefined` is a settings row cached by a build from before the column.
  it.each([undefined, null, -1, 7, 1.5, Number.NaN, '0', 'Sunday', {}])(
    'reads %j as Monday, the column’s default',
    (value) => {
      expect(weekStartFrom(value)).toBe(WEEK_START_DEFAULT);
      expect(WEEKDAY_NAMES[weekStartFrom(value)]).toBe('Monday');
    },
  );
});

describe('weekSpanLabel', () => {
  it.each([
    [0, 'Sunday to Saturday'],
    [1, 'Monday to Sunday'],
    [2, 'Tuesday to Monday'],
    [3, 'Wednesday to Tuesday'],
    [4, 'Thursday to Wednesday'],
    [5, 'Friday to Thursday'],
    [6, 'Saturday to Friday'],
  ] as const)('a week that starts on day %i is %s', (day, label) => {
    expect(weekSpanLabel(day)).toBe(label);
  });

  it('names the days as Date.getDay() numbers them', () => {
    // 15 November 2026 is a Sunday.
    for (const day of WEEK_START_DAYS) {
      const date = new Date(2026, 10, 15 + day);
      expect(date.getDay()).toBe(day);
      expect(date.toLocaleDateString('en', { weekday: 'long' })).toBe(WEEKDAY_NAMES[day]);
    }
  });
});
