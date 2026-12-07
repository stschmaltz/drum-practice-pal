import { Icon } from '@/components/icons';
import { smallHeadingClass, statValueClass } from '@/components/styles';
import type { WeekStartDay } from '@/lib/schema';
import { weekSpanLabel } from '@/lib/weekStart';
import type { PracticeDated } from './sessionDay';
import {
  countLabel,
  dayCountAdjective,
  daysLabel,
  minutesLabel,
  weekCountAdjective,
  weeksLabel,
} from './statLabels';
import type { StatsData } from './statsData';
import {
  currentStreak,
  currentWeekStreak,
  isWeekStreak,
  longestStreak,
  longestWeekStreak,
} from './streak';
import {
  periodBeforeHasPractice,
  previousTotals,
  statsTotals,
  totalChange,
  type StatsRange,
  type StatsTotals,
} from './totals';

/** No "Loop passes" (17 QA): a pass of one bar and of sixteen counted the same, so the total said nothing. */
const TOTALS: { kind: keyof StatsTotals; label: string; testId: string }[] = [
  { kind: 'seconds', label: 'Practice time', testId: 'total-time' },
  { kind: 'days', label: 'Days practised', testId: 'total-days' },
  { kind: 'mastered', label: 'Loops mastered', testId: 'total-mastered' },
];

/**
 * The period's three totals, each with how it compares with the period
 * before: none for all time, and none while the period before has no practice
 * to compare with.
 */
export function PeriodTotals({
  sessions,
  loops,
  range,
  now,
}: StatsData & { range: StatsRange; now: Date }) {
  const totals = statsTotals(sessions, loops, range, now);
  const before = previousTotals(sessions, loops, range, now);
  return (
    <dl
      className="grid grid-cols-2 gap-x-6 gap-y-4 border-y border-line py-4 sm:grid-cols-3"
      data-testid="stats-totals"
    >
      {TOTALS.map(({ kind, label, testId }) => {
        const change =
          before === null || range === 'all' || !periodBeforeHasPractice(before)
            ? null
            : totalChange(kind, totals, before, range);
        return (
          <div key={kind} className="flex flex-col gap-0.5">
            <dt className={smallHeadingClass}>{label}</dt>
            <dd className={statValueClass} data-testid={testId}>
              {kind === 'seconds' ? minutesLabel(totals.seconds) : countLabel(totals[kind])}
            </dd>
            {change && (
              <dd
                className={`text-sm ${change.direction === 'up' ? 'text-success' : 'text-ink-muted'}`}
                data-testid={`${testId}-change`}
              >
                {change.label}
              </dd>
            )}
          </div>
        );
      })}
    </dl>
  );
}

/**
 * What keeps a week in the weekly streak, said once beside it: the rule isn't
 * guessable from "6-week". It names the week as the account has it set.
 */
const weekStreakNote = (weekStartsOn: WeekStartDay) =>
  `A week counts with one practice day in it, ${weekSpanLabel(weekStartsOn)}.`;

/**
 * The streak running now and the longest there has been, in days; and under
 * it the same in calendar weeks, once there has been a weekly streak of two
 * weeks (one week would only say this week was practised).
 */
export function StreakLine({
  sessions,
  now,
  weekStartsOn,
}: {
  sessions: readonly PracticeDated[];
  now: Date;
  weekStartsOn: WeekStartDay;
}) {
  const current = currentStreak(sessions, now);
  const longest = longestStreak(sessions);
  if (longest === 0) return null;
  const weeks = currentWeekStreak(sessions, now, weekStartsOn);
  const longestWeeks = longestWeekStreak(sessions, weekStartsOn);
  return (
    <div className="flex flex-col gap-1.5">
      <p className="flex items-center gap-2 text-ink-soft" data-testid="streak-line">
        <Icon
          name="flame"
          className={`shrink-0 ${current > 0 ? 'text-warning' : 'text-ink-muted'}`}
        />
        <span>
          {current > 0 ? `On a ${dayCountAdjective(current)} streak.` : 'No streak running.'}{' '}
          {current === longest ? 'Your longest yet.' : `Your longest is ${daysLabel(longest)}.`}
        </span>
      </p>
      {isWeekStreak(longestWeeks) && (
        <p className="flex items-start gap-2 text-ink-soft">
          <Icon
            name="calendar"
            className={`mt-0.5 shrink-0 ${weeks > 0 ? 'text-warning' : 'text-ink-muted'}`}
          />
          <span>
            <span data-testid="week-streak-line">
              {weeks > 0
                ? `On a ${weekCountAdjective(weeks)} streak.`
                : 'No weekly streak running.'}{' '}
              {weeks === longestWeeks
                ? 'Your longest yet.'
                : `Your longest is ${weeksLabel(longestWeeks)}.`}
            </span>{' '}
            <span className="text-sm text-ink-muted" data-testid="week-streak-note">
              {weekStreakNote(weekStartsOn)}
            </span>
          </span>
        </p>
      )}
    </div>
  );
}
