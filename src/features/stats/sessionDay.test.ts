import { describe, expect, it } from 'vitest';
import { freeStatsSession } from '@/test/freeStatsSession';
import { outsideStatsSession } from '@/test/outsideStatsSession';
import { songStatsSession } from '@/test/songStatsSession';
import { inTimeZone } from '@/test/timeZone';
import { heatmapWeekCount, practiceHeatmap } from './heatmap';
import {
  compareSessions,
  isFreePractice,
  isLoopPractice,
  isOutsidePractice,
  sessionDay,
} from './sessionDay';
import { currentStreak, practiceDayKeys } from './streak';
import { appSecondsOnDay, secondsByDay, statsTotals, type StatsSession } from './totals';

const loopSession = (iso: string) => ({
  id: iso,
  loop_id: 'verse',
  started_at: iso,
  duration_seconds: 600,
  speed_ratio: 1,
  repeats: 3,
});

describe('sessionDay', () => {
  it('is the date itself for practice added by hand', () => {
    expect(sessionDay({ kind: 'outside', practised_on: '2026-11-26' })).toBe('2026-11-26');
  });

  it('is the local day of the start for a loop’s or a whole song’s session', () => {
    const evening = new Date(2026, 10, 26, 23, 50);
    expect(sessionDay({ started_at: evening.toISOString() })).toBe('2026-11-26');
    expect(sessionDay(songStatsSession(evening))).toBe('2026-11-26');
  });

  it('tells the kinds apart', () => {
    const kinds: StatsSession[] = [
      outsideStatsSession('2026-11-26', 30),
      songStatsSession(new Date(2026, 10, 26)),
      loopSession(new Date(2026, 10, 26).toISOString()),
    ];
    expect(kinds.map(isOutsidePractice)).toEqual([true, false, false]);
    expect(kinds.map(isLoopPractice)).toEqual([false, false, true]);
    expect(isLoopPractice({ kind: 'loop' as const })).toBe(true);
  });

  it('picks free practice out of every kind', () => {
    const kinds: StatsSession[] = [
      outsideStatsSession('2026-11-26', 30),
      songStatsSession(new Date(2026, 10, 26)),
      loopSession(new Date(2026, 10, 26).toISOString()),
      freeStatsSession(new Date(2026, 10, 26)),
    ];
    expect(kinds.map(isFreePractice)).toEqual([false, false, false, true]);
  });

  it('takes free practice (Unit 23) as timed practice: its day from its start, no loop, not added by hand', () => {
    const evening = new Date(2026, 10, 26, 23, 50);
    const free = freeStatsSession(evening);
    expect(sessionDay(free)).toBe('2026-11-26');
    expect(isLoopPractice(free)).toBe(false);
    expect(isOutsidePractice(free)).toBe(false);
    // In a day's order it goes by its start like a loop's, after that day's entry added by hand.
    const morning = loopSession(new Date(2026, 10, 26, 9).toISOString());
    const sameDay = outsideStatsSession('2026-11-26', 30);
    expect([free, sameDay, morning].sort(compareSessions)).toEqual([sameDay, morning, free]);
  });

  it('orders by day, practice added by hand first in its day, then by start', () => {
    const morning = loopSession(new Date(2026, 10, 26, 9).toISOString());
    const evening = loopSession(new Date(2026, 10, 26, 21).toISOString());
    const sameDay = outsideStatsSession('2026-11-26', 30);
    const dayBefore = outsideStatsSession('2026-11-25', 30);
    const sorted = [evening, sameDay, morning, dayBefore].sort(compareSessions);
    expect(sorted).toEqual([dayBefore, sameDay, morning, evening]);
  });
});

/**
 * The acceptance's "an entry stays on its day after the device's time zone
 * changes": the same rows, read in two zones fourteen hours apart. A loop
 * session at 06:00 UTC is on the 26th in one and the 25th in the other; the
 * entry added for the 26th is on the 26th in both (checklist 7, "A calendar
 * day turned into an instant", Copilot on #54).
 */
describe.each([
  ['UTC-7', 'Etc/GMT+7', '2026-11-25'],
  ['UTC+7', 'Etc/GMT-7', '2026-11-26'],
])('an entry added by hand, read in %s', (_name, zone, sessionDayThere) => {
  inTimeZone(zone);
  const entry = outsideStatsSession('2026-11-26', 45);
  const session = loopSession('2026-11-26T06:00:00.000Z');

  it('stays on the day it was added for, where a timed session moves', () => {
    expect(sessionDay(entry)).toBe('2026-11-26');
    expect(sessionDay(session)).toBe(sessionDayThere);
    expect(secondsByDay([entry, session]).get('2026-11-26')).toBe(
      sessionDayThere === '2026-11-26' ? 45 * 60 + 600 : 45 * 60,
    );
  });

  it('keeps the streak, the totals and the map on that day', () => {
    const now = new Date(2026, 10, 26, 20);
    expect(practiceDayKeys([entry]).has('2026-11-26')).toBe(true);
    expect(currentStreak([entry], now)).toBe(1);
    expect(statsTotals([entry], [], 'week', now)).toMatchObject({ seconds: 2700, days: 1 });
    const today = practiceHeatmap([entry], now, 1)
      .flat()
      .find((day) => day.today);
    expect(today).toMatchObject({ key: '2026-11-26', seconds: 2700 });
    expect(heatmapWeekCount([entry], now, 1)).toBe(12);
  });

  it('is never counted as the app’s own time on its day', () => {
    expect(appSecondsOnDay([entry], '2026-11-26')).toBe(0);
  });
});
