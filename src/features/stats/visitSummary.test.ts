import { describe, expect, it } from 'vitest';
import { freeStatsSession } from '@/test/freeStatsSession';
import { outsideStatsSession } from '@/test/outsideStatsSession';
import { songStatsSession } from '@/test/songStatsSession';
import type { LoopStatsSession, StatsSession } from './totals';
import { visitSummaryExtras as visitSummaryExtrasIn } from './visitSummary';

/** Monday weeks, the column's default: what every test means unless it names another day. */
const MONDAY = 1;
const SUNDAY = 0;
const visitSummaryExtras = (
  beganAt: number,
  sessions: readonly StatsSession[],
  loops: Parameters<typeof visitSummaryExtrasIn>[2],
  now: Date,
) => visitSummaryExtrasIn(beganAt, sessions, loops, now, MONDAY);

const at = (day: number, hour = 18, minute = 0) => new Date(2026, 10, day, hour, minute);

let nextId = 0;
function session(started: Date, overrides: Partial<LoopStatsSession> = {}): LoopStatsSession {
  nextId += 1;
  return {
    id: `session-${nextId}`,
    loop_id: 'loop-a',
    started_at: started.toISOString(),
    duration_seconds: 600,
    speed_ratio: 0.8,
    repeats: 10,
    ...overrides,
  };
}

describe('visitSummaryExtras', () => {
  const beganAt = at(27, 18).getTime();
  const now = at(27, 18, 30);

  it('counts today in the streak before the sitting has reached the list of sessions', () => {
    const sessions = [session(at(25)), session(at(26))];
    expect(visitSummaryExtras(beganAt, sessions, [], now).streakDays).toBe(3);
  });

  // 27 November 2026 is a Friday: its week began on Monday the 23rd.
  it('counts this week in the weekly streak before the sitting has reached the list', () => {
    const sessions = [session(at(10)), session(at(22))];
    expect(visitSummaryExtras(beganAt, sessions, [], now)).toMatchObject({
      streakDays: 1,
      streakWeeks: 3,
    });
  });

  it('counts this week once however many of its days were practised', () => {
    const sessions = [session(at(25)), session(at(26)), session(at(27, 18, 5))];
    expect(visitSummaryExtras(beganAt, sessions, [], now).streakWeeks).toBe(1);
  });

  it('counts today once when its session is in the list', () => {
    const sessions = [session(at(26)), session(at(27, 18, 5))];
    expect(visitSummaryExtras(beganAt, sessions, [], now).streakDays).toBe(2);
  });

  it('names a badge earned by the sessions since the sitting began', () => {
    const sessions = [session(at(25)), session(at(26)), session(at(27, 18, 5))];
    const { earned } = visitSummaryExtras(beganAt, sessions, [], now);
    expect(earned.map((badge) => badge.id)).toEqual(['streak-3']);
  });

  it('names no badge that was earned before the sitting began', () => {
    const sessions = [session(at(24)), session(at(25)), session(at(26)), session(at(27, 18, 5))];
    expect(visitSummaryExtras(beganAt, sessions, [], now).earned).toEqual([]);
  });

  it('names nothing while the sitting has no session in the list yet', () => {
    const sessions = [session(at(25)), session(at(26))];
    expect(visitSummaryExtras(beganAt, sessions, [], now).earned).toEqual([]);
  });
});

describe('visitSummaryExtras, whole-song sessions (Unit 21)', () => {
  it('counts a day of only whole-song play in the streak', () => {
    const sessions: StatsSession[] = [songStatsSession(at(25)), session(at(26))];
    expect(visitSummaryExtras(at(27, 18).getTime(), sessions, [], at(27, 18, 30)).streakDays).toBe(
      3,
    );
  });
});

describe('visitSummaryExtras, practice added by hand (Unit 22)', () => {
  const beganAt = at(27, 18).getTime();
  const now = at(27, 18, 30);

  it('counts its day in the streak line', () => {
    const sessions: StatsSession[] = [
      outsideStatsSession('2026-11-25', 30),
      outsideStatsSession('2026-11-26', 30),
    ];
    expect(visitSummaryExtras(beganAt, sessions, [], now).streakDays).toBe(3);
  });

  it('is never what a sitting earned: it was added on Stats, not played', () => {
    const sessions: StatsSession[] = [outsideStatsSession('2026-11-27', 70)];
    expect(visitSummaryExtras(beganAt, sessions, [], now).earned).toEqual([]);
  });
});

describe('visitSummaryExtras, free practice (Unit 23)', () => {
  it('counts a day of only free practice in the streak', () => {
    const sessions: StatsSession[] = [freeStatsSession(at(25)), session(at(26))];
    expect(visitSummaryExtras(at(27, 18).getTime(), sessions, [], at(27, 18, 30)).streakDays).toBe(
      3,
    );
  });
});

describe('in weeks that start on another day', () => {
  it('counts the sitting’s week in the account’s weeks', () => {
    // 28 November 2026 is a Saturday, the 29th a Sunday: the sitting is on the Sunday.
    const sitting = at(29, 18).getTime();
    const sessions = [session(at(28))];
    const later = at(29, 18, 30);
    expect(visitSummaryExtrasIn(sitting, sessions, [], later, MONDAY).streakWeeks).toBe(1);
    expect(visitSummaryExtrasIn(sitting, sessions, [], later, SUNDAY).streakWeeks).toBe(2);
    expect(visitSummaryExtrasIn(sitting, sessions, [], later, SUNDAY).streakDays).toBe(2);
  });
});
