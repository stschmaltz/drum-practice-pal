import { Icon } from '@/components/icons';
import { useAllSessions } from '@/features/practice/useSessions';
import { countLabel, daysLabel, weeksLabel } from './statLabels';
import { currentStreak, currentWeekStreak, isWeekStreak } from './streak';
import { useToday } from './useToday';

/**
 * The practice streak in the Songs header (Unit 16): a flame and the number
 * of days, and beside it the weekly streak in words from two weeks ("6
 * weeks"). With no daily streak but a weekly one running, the weeks alone:
 * a drummer who practises a few times a week sees the flame most mornings.
 * Nothing at all with neither, or before the sessions have been read.
 */
export function StreakBadge() {
  const sessions = useAllSessions();
  // Drawn again when the day changes: left open over two midnights, a streak that has ended goes.
  const now = useToday();
  if (!sessions.data) return null;
  const days = currentStreak(sessions.data, now);
  const weeks = currentWeekStreak(sessions.data, now);
  const weekly = isWeekStreak(weeks);
  if (days === 0 && !weekly) return null;
  const spoken = [days > 0 ? daysLabel(days) : null, weekly ? weeksLabel(weeks) : null]
    .filter((part) => part !== null)
    .join(', ');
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
