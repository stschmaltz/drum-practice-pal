import type { ReactNode } from 'react';
import { Link } from 'react-router';
import { nameLinkClass } from '@/components/styles';
import { OUTSIDE_NAME } from '@/features/outside/outsideForm';
import { FREE_PRACTICE_NAME } from '@/features/practice/freeSessions';
import { FREE_PRACTICE_PATH, songPath } from '@/lib/routes';
import type { PracticeName } from './practiceDays';
import { barShare, otherSongsLabel, songBarScale, timeBySong, timeRows } from './songTime';
import { minutesLabel } from './statLabels';
import type { StatsData } from './statsData';
import type { StatsRange } from './totals';

/**
 * "Where the time went": play time per song in the period, as bars with their
 * minutes, most first. Free practice (Unit 23) is a row among them, named and
 * linked like a song; "Other" and then "Outside the app" (Unit 22) are last,
 * muted.
 */
export function SongTimeBars({
  sessions,
  loops,
  practices,
  range,
  now,
}: StatsData & { range: StatsRange; now: Date; practices: readonly PracticeName[] }) {
  const time = timeBySong(sessions, loops, range, now, undefined, practices);
  // The longest named row's time (a song or Free practice), never Other's (17 QA issue 9).
  const scale = songBarScale(time);
  if (scale === 0) {
    return <p className="text-ink-muted">No practice in this period.</p>;
  }
  return (
    <ol aria-label="Practice time by song" className="flex flex-col">
      {timeRows(time).map((row) => {
        if (row.kind === 'song') {
          return (
            <SongTimeRow key={row.songId} seconds={row.seconds} scale={scale}>
              <Link to={songPath(row.songId)} title={row.title} className={nameLinkClass}>
                <span className="truncate">{row.title}</span>
              </Link>
            </SongTimeRow>
          );
        }
        if (row.kind === 'practice') {
          return (
            <SongTimeRow
              key={`practice-${row.id}`}
              seconds={row.seconds}
              scale={scale}
              testId="practice-time"
            >
              <span className="inline-flex min-h-touch items-center wrap-anywhere">{row.name}</span>
            </SongTimeRow>
          );
        }
        if (row.kind === 'free') {
          return (
            <SongTimeRow key="free" seconds={row.seconds} scale={scale} testId="free-time">
              <Link to={FREE_PRACTICE_PATH} className={nameLinkClass}>
                <span className="truncate">{FREE_PRACTICE_NAME}</span>
              </Link>
            </SongTimeRow>
          );
        }
        // "Other", then practice added by hand: muted rows of their own, so the rows add up
        // to the total (Unit 22).
        return (
          <SongTimeRow key={row.kind} seconds={row.seconds} scale={scale} muted>
            <span className="inline-flex min-h-touch items-center text-ink-soft">
              {row.kind === 'other' ? otherSongsLabel(row.songs) : OUTSIDE_NAME}
            </span>
          </SongTimeRow>
        );
      })}
    </ol>
  );
}

function SongTimeRow({
  seconds,
  scale,
  muted = false,
  testId = 'song-time',
  children,
}: {
  seconds: number;
  /** The play time a full-width bar stands for. */
  scale: number;
  /** "Other" or "Outside the app": drawn apart from the songs and never wider than the widest. */
  muted?: boolean;
  testId?: string;
  children: ReactNode;
}) {
  // To a hundredth of a percent, so 540 of 600 is "90%", not 90.00000000000001.
  const width = Math.round(barShare(seconds, scale) * 10_000) / 100;
  return (
    <li className="flex flex-col pb-2" data-testid={testId}>
      <div className="flex items-center justify-between gap-3">
        <span className="min-w-0 font-medium">{children}</span>
        <span className="shrink-0 text-sm text-ink-soft tabular-nums">{minutesLabel(seconds)}</span>
      </div>
      <div aria-hidden="true" className="h-2 overflow-hidden rounded-full bg-raised">
        <div
          className={`h-full min-w-1 rounded-full ${muted ? 'bg-ink-muted' : 'bg-selected-line'}`}
          style={{ width: `${width}%` }}
          data-testid="song-bar"
        />
      </div>
    </li>
  );
}
