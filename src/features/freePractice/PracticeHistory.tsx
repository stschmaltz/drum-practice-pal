import { useState } from 'react';
import { quietButtonClass, cardClass } from '@/components/styles';
import { dayEndings } from './freePractices';
import type { FreeSession } from '@/features/practice/freeSessions';
import { durationLabel, practiceDateLabel } from '@/features/practice/sessions';
import { practiceDays } from '@/features/stats/practiceDays';
import { dateOfDayKey } from '@/features/stats/days';
import { useToday } from '@/features/stats/useToday';
import { grooveLabel } from './backing';

export function PracticeHistory({ rows }: { rows: FreeSession[] }) {
  const [open, setOpen] = useState(false);
  const [all, setAll] = useState(false);
  const today = useToday();
  const last = rows[0];
  // The line's room is there before the line: the first session of a new name is logged as
  // Pause is pressed, just when a hand is on its way to the tempo's steps above.
  if (!last) return <div className="min-h-touch shrink-0" />;
  const days = open ? practiceDays(rows).reverse() : [];
  const endings = open ? dayEndings(rows) : null;
  return (
    <div className="min-h-touch text-sm">
      <div className="flex items-center justify-center gap-1">
        <p className="text-ink-soft">
          Last time: {last.bpm} BPM · {durationLabel(last.duration_seconds)} ·{' '}
          {practiceDateLabel(last.started_at, today)}
          {last.groove
            ? ' · ' + grooveLabel(last.groove)
            : last.last_click_bpm == null
              ? ' · Working tempo'
              : last.last_click_bpm !== last.bpm
                ? ` · Ended at ${last.last_click_bpm} BPM`
                : ''}
        </p>
        <button
          type="button"
          className={quietButtonClass}
          aria-expanded={open}
          onClick={() => setOpen(!open)}
        >
          History
        </button>
      </div>
      {open && (
        <div className={`${cardClass} p-3`}>
          <ul>
            {days.slice(0, all ? undefined : 10).map((day) => (
              <li key={day.day} className="flex justify-between gap-2 py-1">
                <span>{practiceDateLabel(dateOfDayKey(day.day).toISOString(), today)}</span>
                <span className="text-right">
                  {durationLabel(day.seconds)} · {day.bpm} BPM
                  {endings?.has(day.day) && ` · ended at ${endings.get(day.day)}`}
                </span>
              </li>
            ))}
          </ul>
          {days.length > 10 && (
            <button
              type="button"
              className={quietButtonClass}
              aria-expanded={all}
              onClick={() => setAll(!all)}
            >
              {all ? 'Show fewer' : 'Show all'}
            </button>
          )}
        </div>
      )}
    </div>
  );
}
