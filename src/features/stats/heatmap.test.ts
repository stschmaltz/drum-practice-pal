import { describe, expect, it } from 'vitest';
import { freeStatsSession } from '@/test/freeStatsSession';
import { outsideStatsSession } from '@/test/outsideStatsSession';
import { songStatsSession } from '@/test/songStatsSession';
import { inTimeZone } from '@/test/timeZone';
import {
  heatLevel,
  heatmapLine,
  heatmapMonths,
  heatmapSpanLabel,
  heatmapSummary,
  heatmapWeekCount as heatmapWeekCountIn,
  heatmapWeekRows,
  practiceHeatmap as practiceHeatmapIn,
  HEATMAP_MAX_WEEKS,
} from './heatmap';
import type { LoopStatsSession, StatsSession } from './totals';

/** Monday weeks, the column's default: what every test means unless it names another day. */
const MONDAY = 1;
const SUNDAY = 0;
const heatmapWeekCount = (sessions: readonly StatsSession[], at: Date) =>
  heatmapWeekCountIn(sessions, at, MONDAY);
const practiceHeatmap = (sessions: readonly StatsSession[], at: Date, weeks?: number) =>
  practiceHeatmapIn(sessions, at, MONDAY, weeks);

const at = (year: number, month: number, day: number, hour = 12) =>
  new Date(year, month - 1, day, hour);
// A Thursday.
const now = at(2026, 11, 26, 18);

let nextId = 0;
function session(date: Date, overrides: Partial<LoopStatsSession> = {}): LoopStatsSession {
  nextId += 1;
  return {
    id: `s${nextId}`,
    loop_id: 'loop-a',
    started_at: date.toISOString(),
    duration_seconds: 60,
    speed_ratio: 0.8,
    repeats: 4,
    ...overrides,
  };
}

describe('practiceHeatmap', () => {
  const weeks = practiceHeatmap(
    [session(at(2026, 11, 24), { duration_seconds: 25 * 60 }), session(at(2026, 6, 1))],
    now,
  );

  it('is 26 columns of Monday-to-Sunday weeks, this week last', () => {
    expect(weeks).toHaveLength(26);
    for (const week of weeks) {
      expect(week).toHaveLength(7);
      expect(week[0]?.date.getDay()).toBe(1);
    }
    const thisWeek = weeks[25];
    expect(thisWeek?.[0]?.key).toBe('2026-11-23');
    expect(thisWeek?.[3]).toMatchObject({ key: '2026-11-26', today: true, future: false });
  });

  it('marks the days after today as future, and shades days by play time', () => {
    const thisWeek = weeks[25] ?? [];
    expect(thisWeek.slice(4).every((day) => day.future)).toBe(true);
    expect(thisWeek[1]).toMatchObject({ key: '2026-11-24', level: 3 });
    expect(weeks[0]?.[0]?.key).toBe('2026-06-01');
    expect(weeks[0]?.[0]?.level).toBe(1);
  });

  it('starts every week on a Monday when today is a Monday or a Sunday', () => {
    expect(practiceHeatmap([], at(2026, 11, 23), 26)[25]?.[0]?.key).toBe('2026-11-23');
    expect(practiceHeatmap([], at(2026, 11, 29), 26)[25]?.[6]).toMatchObject({
      key: '2026-11-29',
      today: true,
      future: false,
    });
  });
});

it.each([
  [0, 0],
  [1, 1],
  [9 * 60 + 59, 1],
  [10 * 60, 2],
  [20 * 60, 3],
  [39 * 60, 3],
  [40 * 60, 4],
  [5 * 3600, 4],
])('heatLevel(%i s) is %i', (seconds, level) => {
  expect(heatLevel(seconds)).toBe(level);
});

// 17 QA issue 7: three weeks of practice were a corner of orange in 160 empty squares.
describe('heatmapWeekCount', () => {
  // `now` is a Thursday; its week began on Monday 23 November.
  it('is this week alone with no session, or with a first session in it', () => {
    expect(heatmapWeekCount([], now)).toBe(1);
    expect(heatmapWeekCount([session(at(2026, 11, 26))], now)).toBe(1);
    expect(heatmapWeekCount([session(at(2026, 11, 23, 0))], now)).toBe(1);
  });

  // A day ahead of this device's: added in a zone further east, or on a device whose clock is fast.
  it('is never less than this week, for a first practice day still to come here', () => {
    const ahead = [outsideStatsSession('2026-11-30', 10)];
    expect(heatmapWeekCount(ahead, now)).toBe(1);
    const days = practiceHeatmap(ahead, now).flat();
    expect(days.find((day) => day.today)).toMatchObject({ key: '2026-11-26', beforeStart: false });
  });

  it('takes a shorter longest span, for a map with less room', () => {
    expect(heatmapWeekCountIn([session(at(2021, 1, 1))], now, MONDAY, 12)).toBe(12);
    expect(heatmapWeekCountIn([session(at(2026, 11, 20))], now, MONDAY, 12)).toBe(2);
  });

  it('grows a week at a time from the week of the first session', () => {
    // Sunday 22 November is the day before this week.
    expect(heatmapWeekCount([session(at(2026, 11, 22, 23))], now)).toBe(2);
    expect(heatmapWeekCount([session(at(2026, 9, 7))], now)).toBe(12);
    // Sunday 6 September is in the thirteenth week back.
    expect(heatmapWeekCount([session(at(2026, 9, 6, 23))], now)).toBe(13);
    expect(heatmapWeekCount([session(at(2026, 11, 24)), session(at(2026, 8, 5))], now)).toBe(17);
  });

  it('stops at twenty-six weeks, however long ago the first session was', () => {
    expect(HEATMAP_MAX_WEEKS).toBe(26);
    expect(heatmapWeekCount([session(at(2026, 6, 1))], now)).toBe(26);
    expect(heatmapWeekCount([session(at(2026, 5, 31))], now)).toBe(26);
    expect(heatmapWeekCount([session(at(2021, 1, 1))], now)).toBe(26);
  });

  it('is what the map draws unless told otherwise, the first session’s week first', () => {
    const weeks = practiceHeatmap([session(at(2026, 8, 5))], now);
    expect(weeks).toHaveLength(17);
    expect(weeks[0]?.[0]?.key).toBe('2026-08-03');
    expect(weeks[0]?.[2]).toMatchObject({ key: '2026-08-05', seconds: 60 });
    expect(weeks[16]?.[3]).toMatchObject({ key: '2026-11-26', today: true });
  });

  it('marks the days of the first week before the first practice day, and no other', () => {
    // Wednesday 5 August: the Monday and the Tuesday before it were before the drummer began.
    const days = practiceHeatmap([session(at(2026, 8, 5)), session(at(2026, 11, 2))], now).flat();
    expect(days.filter((day) => day.beforeStart).map((day) => day.key)).toEqual([
      '2026-08-03',
      '2026-08-04',
    ]);
  });

  it('marks none when the first practice day is further back than the map goes', () => {
    const days = practiceHeatmap([session(at(2026, 1, 7))], now).flat();
    expect(days.some((day) => day.beforeStart)).toBe(false);
  });

  describe('across a change of clocks', () => {
    inTimeZone('Europe/London');
    it('counts whole weeks through the 25-hour day', () => {
      // Monday 31 August to Monday 23 November, the clocks going back on 25 October between.
      expect(heatmapWeekCount([session(at(2026, 8, 31, 0))], at(2026, 11, 23, 23))).toBe(13);
    });
  });
});

// 17 QA issue 3: the map's text alternative, a row a week.
describe('heatmapWeekRows', () => {
  it('gives each week its Monday, the days practised and the play time, oldest first', () => {
    const rows = heatmapWeekRows(
      practiceHeatmap(
        [
          session(at(2026, 11, 24), { duration_seconds: 25 * 60 }),
          session(at(2026, 11, 25), { duration_seconds: 5 * 60 }),
          session(at(2026, 11, 12), { duration_seconds: 9 * 60 }),
          session(at(2026, 11, 12, 20), { duration_seconds: 11 * 60 }),
        ],
        now,
      ),
    );
    expect(rows).toEqual([
      { start: new Date(2026, 10, 9), days: 1, seconds: 20 * 60 },
      { start: new Date(2026, 10, 16), days: 0, seconds: 0 },
      { start: new Date(2026, 10, 23), days: 2, seconds: 30 * 60 },
    ]);
  });
});

describe('heatmapSummary', () => {
  // 17 QA issue 8: "of the last 180 days" moved between 176 and 182 through the week.
  it.each([
    [1, 12, 'Practised on 1 day in the last 12 weeks.'],
    [9, 26, 'Practised on 9 days in the last 26 weeks.'],
    [0, 12, 'Practised on 0 days in the last 12 weeks.'],
    [3, 2, 'Practised on 3 days in the last 2 weeks.'],
    [1, 1, 'Practised on 1 day this week.'],
  ])('says %i days of %i weeks in words', (daysPractised, weeksShown, line) => {
    expect(heatmapLine({ daysPractised, weeksShown })).toBe(line);
  });

  it('says beside the heading which weeks the map covers', () => {
    expect([1, 2, 26].map(heatmapSpanLabel)).toEqual([
      'This week',
      'Last 2 weeks',
      'Last 26 weeks',
    ]);
  });

  // 17 QA issue 7: "Best week: 5 min over 1 day" on day one restates the day.
  it('has no best week until two days of the map were practised', () => {
    const one = practiceHeatmap([session(at(2026, 11, 24), { duration_seconds: 600 })], now);
    expect(heatmapSummary(one)).toEqual({ weeksShown: 1, daysPractised: 1, bestWeek: null });
    const two = practiceHeatmap(
      [session(at(2026, 11, 24), { duration_seconds: 600 }), session(at(2026, 11, 18))],
      now,
    );
    expect(heatmapSummary(two).bestWeek).toEqual({
      start: new Date(2026, 10, 23),
      seconds: 600,
      days: 1,
    });
  });

  it('has no best week while the map is one week, however many of its days were practised', () => {
    const week = practiceHeatmap([session(at(2026, 11, 24)), session(at(2026, 11, 25))], now);
    expect(heatmapSummary(week)).toEqual({ weeksShown: 1, daysPractised: 2, bestWeek: null });
  });

  it('counts the weeks shown, the days practised, and the best week', () => {
    const weeks = practiceHeatmap(
      [
        session(at(2026, 11, 24), { duration_seconds: 25 * 60 }),
        session(at(2026, 11, 25), { duration_seconds: 5 * 60 }),
        session(at(2026, 11, 10), { duration_seconds: 20 * 60 }),
        session(at(2026, 11, 12), { duration_seconds: 9 * 60 }),
        session(at(2026, 11, 12, 20), { duration_seconds: 11 * 60 }),
        session(at(2026, 6, 1)),
        // Before the map.
        session(at(2026, 5, 31), { duration_seconds: 9999 }),
      ],
      now,
    );
    expect(heatmapSummary(weeks)).toEqual({
      weeksShown: 26,
      daysPractised: 5,
      bestWeek: { start: new Date(2026, 10, 9), seconds: 40 * 60, days: 2 },
    });
  });

  it('keeps the earlier of two weeks as good', () => {
    const weeks = practiceHeatmap(
      [
        session(at(2026, 11, 24), { duration_seconds: 600 }),
        session(at(2026, 11, 3), { duration_seconds: 600 }),
      ],
      now,
    );
    expect(heatmapSummary(weeks).bestWeek).toEqual({
      start: new Date(2026, 10, 2),
      seconds: 600,
      days: 1,
    });
  });

  it('has no best week with nothing practised', () => {
    expect(heatmapSummary(practiceHeatmap([], now))).toEqual({
      weeksShown: 1,
      daysPractised: 0,
      bestWeek: null,
    });
  });
});

describe('heatmapMonths', () => {
  // Began before every map here, so each of its days is drawn.
  const longAgo = [session(at(2020, 1, 1))];
  const columns = (today: Date) =>
    heatmapMonths(practiceHeatmap(longAgo, today, 26)).map(({ column, date }) => [
      column,
      date.getMonth(),
    ]);

  it('names each month at the first week that starts in it', () => {
    // The map opens on Monday 1 June.
    expect(columns(now)).toEqual([
      [0, 5],
      [5, 6],
      [9, 7],
      [14, 8],
      [18, 9],
      [22, 10],
    ]);
  });

  it('drops the opening part-month when the next name would run into it', () => {
    // The map opens on Monday 22 June; July starts two columns on.
    expect(columns(at(2026, 12, 17))[0]).toEqual([2, 6]);
    // Opening on 15 June leaves three columns: both fit.
    expect(columns(at(2026, 12, 10)).slice(0, 2)).toEqual([
      [0, 5],
      [3, 6],
    ]);
  });

  // Copilot review on #32: in the week a month begins (Monday 2 November 2026) its name is
  // on the last column, with 13 units to the edge of the drawing: "Nov" was cut off.
  it('ends a name in the last columns at its column’s right edge, so it is never cut off', () => {
    const anchors = (today: Date) =>
      heatmapMonths(practiceHeatmap(longAgo, today, 26)).map(({ column, anchor }) => [
        column,
        anchor,
      ]);
    // Thursday 5 November: November's first week is the last column.
    expect(anchors(at(2026, 11, 5)).at(-1)).toEqual([25, 'end']);
    // A week on it has a column to its right, still too few for a name.
    expect(anchors(at(2026, 11, 12)).at(-1)).toEqual([24, 'end']);
    // With three columns from its own to the edge it starts at its column, as the others do.
    expect(anchors(at(2026, 11, 19)).at(-1)).toEqual([23, 'start']);
    expect(anchors(now).every(([, anchor]) => anchor === 'start')).toBe(true);
  });

  // Copilot review on #89: 28 to 31 December have no square, and the one on 1 January read "Dec".
  it('names the opening week by its first day drawn, not by days from before the start', () => {
    const named = (today: Date) =>
      heatmapMonths(practiceHeatmap([session(at(2027, 1, 1))], today)).map(({ column, date }) => [
        column,
        date.getMonth(),
      ]);
    expect(named(at(2027, 1, 1, 18))).toEqual([[0, 0]]);
    // Once, though the next week is the first to begin in January.
    expect(named(at(2027, 1, 28))).toEqual([[0, 0]]);
    expect(named(at(2027, 2, 25))).toEqual([
      [0, 0],
      [5, 1],
    ]);
  });

  // A new drummer's map is a column or two: one name, ending where there is room for it.
  it('names one month on a map too short for two', () => {
    const shown = (weeks: number, today: Date) =>
      heatmapMonths(practiceHeatmap(longAgo, today, weeks)).map(({ column, date, anchor }) => [
        column,
        date.getMonth(),
        anchor,
      ]);
    expect(shown(1, now)).toEqual([[0, 10, 'end']]);
    expect(shown(2, now)).toEqual([[0, 10, 'end']]);
    expect(shown(3, now)).toEqual([[0, 10, 'start']]);
    // Thursday 5 November, whose week is the first to begin in November.
    expect(shown(2, at(2026, 11, 5))).toEqual([[1, 10, 'end']]);
  });
});

describe('practiceHeatmap, whole-song sessions (Unit 21)', () => {
  it('marks a day of only whole-song play as practised', () => {
    const sessions: StatsSession[] = [
      songStatsSession(at(2026, 11, 26), { duration_seconds: 900 }),
    ];
    const today = practiceHeatmap(sessions, now)
      .flat()
      .find((day) => day?.today);
    expect(today).toMatchObject({ seconds: 900 });
  });
});

describe('practice added by hand (Unit 22)', () => {
  it('shades its day like any practice day, by its minutes', () => {
    const weeks = practiceHeatmap([outsideStatsSession('2026-11-24', 45)], now);
    const day = weeks.flat().find((each) => each.key === '2026-11-24');
    expect(day).toMatchObject({ seconds: 2700, level: 4 });
  });

  it('can be the first week the map spans', () => {
    // 20 weeks before this week's Monday.
    const sessions: StatsSession[] = [
      session(at(2026, 11, 20)),
      outsideStatsSession('2026-07-06', 10),
    ];
    expect(heatmapWeekCount(sessions, now)).toBe(21);
  });
});

describe('practiceHeatmap, free practice (Unit 23)', () => {
  it('marks a day of only free practice as practised', () => {
    const sessions: StatsSession[] = [
      freeStatsSession(at(2026, 11, 26), { duration_seconds: 900 }),
    ];
    const today = practiceHeatmap(sessions, now)
      .flat()
      .find((day) => day?.today);
    expect(today).toMatchObject({ seconds: 900 });
  });
});

// 26 November 2026 (`now`) is a Thursday; the 22nd and the 29th are Sundays.
describe('in weeks that start on another day', () => {
  it('puts the week’s first day at the top of every column, today where it falls', () => {
    const weeks = practiceHeatmapIn([], now, SUNDAY, 12);
    for (const week of weeks) expect(week[0]?.date.getDay()).toBe(0);
    const thisWeek = weeks[11] ?? [];
    expect(thisWeek[0]?.key).toBe('2026-11-22');
    expect(thisWeek[4]).toMatchObject({ key: '2026-11-26', today: true, future: false });
    expect(thisWeek.filter((day) => day.future).map((day) => day.key)).toEqual([
      '2026-11-27',
      '2026-11-28',
    ]);
  });

  it('on a Sunday, a Sunday week has just begun and a Monday week is ending', () => {
    const sunday = at(2026, 11, 29);
    const sundayWeeks = practiceHeatmapIn([], sunday, SUNDAY, 12)[11] ?? [];
    expect(sundayWeeks[0]).toMatchObject({ key: '2026-11-29', today: true });
    expect(sundayWeeks.filter((day) => day.future)).toHaveLength(6);
    const mondayWeeks = practiceHeatmapIn([], sunday, MONDAY, 12)[11] ?? [];
    expect(mondayWeeks[6]).toMatchObject({ key: '2026-11-29', today: true });
    expect(mondayWeeks.filter((day) => day.future)).toHaveLength(0);
  });

  it('counts the weeks it spans in those weeks', () => {
    // 30 August 2026 is a Sunday: the last day of a Monday week, the first of a Sunday one.
    const first = [session(at(2026, 8, 30))];
    expect(heatmapWeekCountIn(first, now, MONDAY)).toBe(14);
    expect(heatmapWeekCountIn(first, now, SUNDAY)).toBe(13);
    expect(practiceHeatmapIn(first, now, SUNDAY)[0]?.[0]?.key).toBe('2026-08-30');
  });

  it('gives each row of the table the week’s first day, and sums the same days', () => {
    const sessions = [
      session(at(2026, 11, 21), { duration_seconds: 600 }),
      session(at(2026, 11, 22), { duration_seconds: 300 }),
    ];
    // Saturday and Sunday: one Monday week, two Sunday weeks.
    const monday = heatmapWeekRows(practiceHeatmapIn(sessions, now, MONDAY, 12));
    expect(monday.at(-2)).toMatchObject({ start: at(2026, 11, 16, 0), days: 2, seconds: 900 });
    const sunday = heatmapWeekRows(practiceHeatmapIn(sessions, now, SUNDAY, 12));
    expect(sunday.at(-2)).toMatchObject({ start: at(2026, 11, 15, 0), days: 1, seconds: 600 });
    expect(sunday.at(-1)).toMatchObject({ start: at(2026, 11, 22, 0), days: 1, seconds: 300 });
  });

  it.each([0, 1, 2, 3, 4, 5, 6] as const)(
    'week start %i: twelve whole weeks of days in order, none twice, today once',
    (weekStartsOn) => {
      const days = practiceHeatmapIn([], now, weekStartsOn, 12).flat();
      expect(days).toHaveLength(84);
      expect(days[0]?.date.getDay()).toBe(weekStartsOn);
      expect(new Set(days.map((day) => day.key)).size).toBe(84);
      expect([...days.map((day) => day.key)].sort()).toEqual(days.map((day) => day.key));
      expect(days.filter((day) => day.today).map((day) => day.key)).toEqual(['2026-11-26']);
    },
  );
});
