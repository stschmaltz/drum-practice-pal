/**
 * What the song overview's practice summary adds to its sittings: the streak
 * as it stands, in days and in weeks, and the badges earned since the first sitting began. Pure.
 * The sittings' last session may not have reached the list of every session
 * yet (it joins the cache as it is logged), so the day the sittings began
 * counts towards the streak either way; a badge waits for the list.
 */
import type { WeekStartDay } from '@/lib/schema';
import { newlyEarned, type BadgeProgress } from './badges';
import { isOutsidePractice } from './sessionDay';
import { currentStreak, currentWeekStreak } from './streak';
import type { StatsLoop, StatsSession } from './totals';

export interface VisitSummaryExtras {
  streakDays: number;
  /** The weekly streak, this week counted for the sitting's day like the daily one. */
  streakWeeks: number;
  earned: BadgeProgress[];
}

export function visitSummaryExtras(
  /** Wall-clock ms when the first sitting began. */
  beganAt: number,
  sessions: readonly StatsSession[],
  loops: readonly Pick<StatsLoop, 'song_id' | 'status'>[],
  now: Date,
  weekStartsOn: WeekStartDay,
): VisitSummaryExtras {
  // Practice added by hand has no start; it was added on Stats, never by a sitting, so it is before.
  const before = sessions.filter(
    (session) => isOutsidePractice(session) || Date.parse(session.started_at) < beganAt,
  );
  const sittingDay = { started_at: new Date(beganAt).toISOString() };
  const withSitting = [...sessions, sittingDay];
  return {
    streakDays: currentStreak(withSitting, now),
    streakWeeks: currentWeekStreak(withSitting, now, weekStartsOn),
    earned: newlyEarned(
      { sessions: before, loops, weekStartsOn },
      { sessions, loops, weekStartsOn },
    ),
  };
}
