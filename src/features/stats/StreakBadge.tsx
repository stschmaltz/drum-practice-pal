import { Icon } from '@/components/icons';
import { useAllSessions } from '@/features/practice/useSessions';
import { useWeekStart } from '@/features/settings/useWeekStart';
import { countLabel, runningStreaksLabel, weeksLabel } from './statLabels';
import { currentStreak, currentWeekStreak, isWeekStreak } from './streak';
import { useToday } from './useToday';

/**
 * The practice streak in the Songs header (Unit 16): a flame and the number
 * of days, and beside it the weekly streak in words from two weeks ("6
 * weeks"). With no daily streak but a weekly one running, the weeks alone:
 * a drummer who practises a few times a week sees the flame most mornings.
 * Nothing at all with neither, or before the sessions and the day the
 * account's week starts on have been read: the weeks are never said in
 * Monday weeks first and corrected after.
 */
export function StreakBadge() {
  const sessions = useAllSessions();
  // Drawn again when the day changes: left open over two midnights, a streak that has ended goes.
  const now = useToday();
  const weekStartsOn = useWeekStart();
  if (!sessions.data || weekStartsOn === undefined) return null;
  const days = currentStreak(sessions.data, now);
  const weeks = currentWeekStreak(sessions.data, now, weekStartsOn);
  const weekly = isWeekStreak(weeks);
  const spoken = runningStreaksLabel(days, weeks);
  if (spoken === null) return null;
  return (
    <p
      className="flex shrink-0 items-center gap-1 pt-1 text-lg font-bold text-ink tabular-nums"
      data-testid="streak"
      title={`Practice streak: ${spoken}`}
    >
      <Icon name="flame" className="size-6 text-warning" />
      <span className="sr-only">Practice streak: </span>
      {days > 0 && (
        <>
          {countLabel(days)}
          <span className="sr-only">{days === 1 ? ' day' : ' days'}</span>
        </>
      )}
      {weekly && (
        <span
          className={`text-sm font-semibold text-ink-soft ${days > 0 ? 'ml-1' : ''}`}
          data-testid="streak-weeks"
        >
          {days > 0 && <span className="sr-only">, </span>}
          {weeksLabel(weeks)}
        </span>
      )}
    </p>
  );
}
