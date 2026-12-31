import { useId, useState } from 'react';
import { ExpandButton } from '@/components/ExpandButton';
import { dateSpan } from './dateLabels';
import { dateOfDayKey } from './days';
import { practiceTempos, type PracticeName } from './practiceDays';
import { Sparkline } from './Sparkline';
import { countLabel, daysLabel, minutesLabel } from './statLabels';
import { StatsSection } from './StatsSection';
import { STATS_RANGE_HEADINGS, type StatsSession } from './totals';

const SHOWN = 6;

export function PracticeTempoList({
  practices,
  sessions,
  now,
}: {
  practices: readonly PracticeName[];
  sessions: readonly StatsSession[];
  now: Date;
}) {
  const [expanded, setExpanded] = useState(false);
  const id = useId();
  const rows = practiceTempos(sessions, practices);
  if (!rows.length) return null;
  return (
    <StatsSection
      id="practice-tempo-heading"
      title="Practice tempo"
      aside={STATS_RANGE_HEADINGS.all}
    >
      <p className="max-w-prose text-sm text-ink-muted">
        Each session counts at its most-played BPM. The line shows which BPM accounted for the most
        time each day.
      </p>
      <ul id={id} aria-label="Practice tempo" className="divide-y divide-line border-y border-line">
        {(expanded ? rows : rows.slice(0, SHOWN)).map(
          ({ id, name, days, first, last, seconds }) => (
            <li key={id} className="flex items-center gap-3 py-3" data-testid="practice-tempo">
              <div className="min-w-0 flex-1">
                <p className="font-semibold wrap-anywhere">{name}</p>
                <p className="text-sm text-ink-muted">
                  {dateSpan(dateOfDayKey(first.day), dateOfDayKey(last.day), now)}
                </p>
                <p className="mt-1 text-sm text-ink-soft tabular-nums">
                  <span className="font-semibold whitespace-nowrap text-ink">
                    {days.length > 1 ? `${first.bpm} → ` : ''}
                    {last.bpm} BPM
                  </span>{' '}
                  · {minutesLabel(seconds)} · {daysLabel(days.length)}
                </p>
              </div>
              <Sparkline bpms={days.map((day) => day.bpm)} />
            </li>
          ),
        )}
      </ul>
      {rows.length > SHOWN && (
        <ExpandButton
          controls={id}
          expanded={expanded}
          onToggle={() => setExpanded((current) => !current)}
        >
          {expanded ? 'Show fewer' : `Show all ${countLabel(rows.length)} practices`}
        </ExpandButton>
      )}
    </StatsSection>
  );
}
