import type { ReactNode } from 'react';
import { smallHeadingClass, statValueClass } from '@/components/styles';
import { drillName } from '@/features/drills/drillNames';
import { outsideEntryName } from '@/features/outside/outsideForm';
import { FREE_PRACTICE_NAME } from '@/features/practice/freeSessions';
import { songSourceName } from '@/features/practice/songSessions';
import type { WeekStartDay } from '@/lib/schema';
import { dateSpan, shortDate, weekdayDate } from './dateLabels';
import { practiceRecords, type LongestSessionOf } from './records';
import { daysLabel, minutesLabel, weeksLabel } from './statLabels';
import type { StatsData } from './statsData';

/**
 * The bests: longest streak, longest weekly streak (from two weeks), most
 * practice in a day, longest single session, each with when. Drawn once `hasRecords` says there is more than one day to
 * choose between.
 */
export function RecordsList({
  sessions,
  loops,
  now,
  weekStartsOn,
}: StatsData & { now: Date; weekStartsOn: WeekStartDay }) {
  const {
    longestStreak: streak,
    longestWeekStreak: weekStreak,
    bestDay,
    longestSession,
  } = practiceRecords(sessions, weekStartsOn);
  if (!streak || !bestDay || !longestSession) return null;
  const what = longestSessionName(longestSession.of, loops);
  const sessionDay = shortDate(longestSession.day, now);
  return (
    <dl className="grid grid-cols-1 divide-y divide-line border-y border-line">
      <Record label="Longest streak" value={daysLabel(streak.days)} testId="record-streak">
        {dateSpan(streak.start, streak.end, now)}
      </Record>
      {weekStreak && (
        <Record
          label="Longest weekly streak"
          value={weeksLabel(weekStreak.weeks)}
          testId="record-week-streak"
        >
          {dateSpan(weekStreak.start, weekStreak.end, now)}
        </Record>
      )}
      <Record label="Most in one day" value={minutesLabel(bestDay.seconds)} testId="record-day">
        {weekdayDate(bestDay.date, now)}
      </Record>
      <Record
        label="Longest session"
        value={minutesLabel(longestSession.seconds)}
        testId="record-session"
      >
        {what ? `${what}, ${sessionDay}` : sessionDay}
      </Record>
    </dl>
  );
}

/**
 * What the longest session was of: the loop's name, the song's and the
 * source's ("Back in Black · Original"), "Outside the app" and its note, or
 * "Free practice" and the drill it was on; null when none is known (a loop deleted since).
 */
function longestSessionName(of: LongestSessionOf, loops: StatsData['loops']): string | null {
  if (of.kind === 'outside') return outsideEntryName(of.note);
  if (of.kind === 'free') {
    return of.drill === undefined
      ? FREE_PRACTICE_NAME
      : `${FREE_PRACTICE_NAME} · ${drillName(of.drill)}`;
  }
  if (of.kind === 'loop') return loops.find((loop) => loop.id === of.loopId)?.name ?? null;
  return of.title === null
    ? songSourceName(of.source)
    : `${of.title} · ${songSourceName(of.source)}`;
}

function Record({
  label,
  value,
  testId,
  children,
}: {
  label: string;
  value: string;
  testId: string;
  /** When it was set, and on what. */
  children: ReactNode;
}) {
  return (
    <div className="flex items-baseline justify-between gap-4 py-3">
      <div className="flex min-w-0 flex-col gap-0.5">
        <dt className={smallHeadingClass}>{label}</dt>
        <dd className="text-sm text-ink-muted wrap-anywhere" data-testid={`${testId}-when`}>
          {children}
        </dd>
      </div>
      <dd className={`${statValueClass} shrink-0`} data-testid={testId}>
        {value}
      </dd>
    </div>
  );
}
