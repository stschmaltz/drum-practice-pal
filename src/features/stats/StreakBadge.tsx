import { useEffect, useRef, useState, type ReactNode } from 'react';
import { Icon } from '@/components/icons';
import { focusRing } from '@/components/styles';
import { useAllSessions } from '@/features/practice/useSessions';
import { useWeekStart } from '@/features/settings/useWeekStart';
import { heatmapWeekCount, practiceHeatmap } from './heatmap';
import { PracticeHeatmap } from './PracticeHeatmap';
import { daysLabel, runningStreaksLabel, weeksLabel } from './statLabels';
import { currentStreak, currentWeekStreak, isWeekStreak } from './streak';
import { useToday } from './useToday';

/** The preview's most weeks: what its panel has room for. */
const PREVIEW_MAX_WEEKS = 12;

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
  const { data: sessions } = useAllSessions();
  // Drawn again when the day changes: left open over two midnights, a streak that has ended goes.
  const now = useToday();
  const weekStartsOn = useWeekStart();
  if (!sessions || weekStartsOn === undefined) return null;
  const days = currentStreak(sessions, now);
  const weeks = currentWeekStreak(sessions, now, weekStartsOn);
  const weekly = isWeekStreak(weeks);
  const spoken = runningStreaksLabel(days, weeks);
  if (spoken === null) return null;
  return (
    <StreakPreview
      label={spoken}
      calendar={() => (
        <PracticeHeatmap
          weeks={practiceHeatmap(
            sessions,
            now,
            weekStartsOn,
            heatmapWeekCount(sessions, now, weekStartsOn, PREVIEW_MAX_WEEKS),
          )}
          now={now}
        />
      )}
    >
      <Icon name="flame" className="size-6 text-warning" />
      <span className="sr-only">Practice streak: </span>
      {days > 0 && <span>{daysLabel(days)}</span>}
      {weekly && (
        <span className="text-sm font-semibold text-ink-soft" data-testid="streak-weeks">
          {days > 0 && <span className="sr-only">, </span>}
          {weeksLabel(weeks)}
        </span>
      )}
    </StreakPreview>
  );
}

function StreakPreview({
  label,
  children,
  calendar,
}: {
  label: string;
  children: ReactNode;
  calendar: () => ReactNode;
}) {
  const root = useRef<HTMLDivElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const [mode, setMode] = useState<'closed' | 'hover' | 'pinned'>('closed');
  const open = mode !== 'closed';

  useEffect(() => {
    if (!open) return;
    function dismiss(event: PointerEvent) {
      if (event.target instanceof Node && !root.current?.contains(event.target)) setMode('closed');
    }
    function escape(event: KeyboardEvent) {
      if (event.key !== 'Escape') return;
      if (root.current?.contains(document.activeElement)) trigger.current?.focus();
      setMode('closed');
    }
    document.addEventListener('pointerdown', dismiss);
    document.addEventListener('keydown', escape);
    return () => {
      document.removeEventListener('pointerdown', dismiss);
      document.removeEventListener('keydown', escape);
    };
  }, [open]);

  return (
    <div
      ref={root}
      className="relative min-w-0"
      onPointerEnter={(event) => {
        if (event.pointerType === 'mouse' && !open) setMode('hover');
      }}
      onPointerLeave={() => {
        if (mode === 'hover') setMode('closed');
      }}
      onBlur={(event) => {
        if (!event.currentTarget.contains(event.relatedTarget)) setMode('closed');
      }}
    >
      <button
        ref={trigger}
        type="button"
        className={`flex min-h-touch flex-wrap items-center justify-end gap-x-1.5 rounded-control text-lg font-bold text-ink tabular-nums ${focusRing}`}
        data-testid="streak"
        aria-label={`Practice streak: ${label}`}
        aria-expanded={open}
        onClick={() => setMode(mode === 'pinned' ? 'closed' : 'pinned')}
      >
        {children}
      </button>
      {open && (
        <div
          // Pressing the caption or legend must keep focus inside the preview.
          tabIndex={-1}
          onFocus={() => setMode('pinned')}
          className="absolute top-full right-0 z-20 w-[17rem] max-w-[calc(100vw-2rem)] rounded-card border border-line bg-surface p-4 shadow-dialog"
        >
          {calendar()}
        </div>
      )}
    </div>
  );
}
