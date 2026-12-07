/**
 * Records: the bests the Stats page lists (Unit 17). Pure, all time. A record
 * stands until it is beaten, so a tie stays with the earlier day or session.
 * Every record counts whole-song sessions (Unit 21) and free practice's
 * (Unit 23) as well as loops'.
 */
import type { SongSource } from '@/features/practice/sessionTracker';
import { dateOfDayKey } from './days';
import { longestStreakRun, practiceDayKeys } from './streak';
import { secondsByDay, type StatsSession } from './totals';

/** Practice days it takes before a record says more than the day itself. */
const RECORDS_FROM_DAYS = 2;

/**
 * Whether the page lists records yet (17 QA issue 7). After one practice day
 * every record is that day, said three times; from the second there is
 * something one day can beat.
 */
export function hasRecords(sessions: readonly Pick<StatsSession, 'started_at'>[]): boolean {
  return practiceDayKeys(sessions).size >= RECORDS_FROM_DAYS;
}

export interface PracticeRecords {
  /** The longest run of practice days, with its first and last day; null with no sessions. */
  longestStreak: { days: number; start: Date; end: Date } | null;
  /** The local day with the most play time. */
  bestDay: { date: Date; seconds: number } | null;
  /** The longest single session of any kind, and what it was: a loop, a whole song from a source, or free practice. */
  longestSession: { startedAt: Date; seconds: number; of: LongestSessionOf } | null;
}

/**
 * What the longest session was practice of: a loop by its id, a whole song by
 * its id, source and name, or free practice.
 */
export type LongestSessionOf =
  | { kind: 'loop'; loopId: string }
  | { kind: 'song'; songId: string; source: SongSource; title: string | null }
  | { kind: 'free' };

export function practiceRecords(sessions: readonly StatsSession[]): PracticeRecords {
  const run = longestStreakRun(sessions);

  let bestDay: PracticeRecords['bestDay'] = null;
  // Day keys sort in date order, so the earlier of two equal days is met first and kept.
  for (const [key, seconds] of [...secondsByDay(sessions)].sort(([a], [b]) => a.localeCompare(b))) {
    if (seconds > 0 && (bestDay === null || seconds > bestDay.seconds)) {
      bestDay = { date: dateOfDayKey(key), seconds };
    }
  }

  let longest: StatsSession | null = null;
  for (const session of sessions) {
    if (session.duration_seconds <= 0) continue;
    const earlier =
      longest !== null &&
      (Date.parse(session.started_at) < Date.parse(longest.started_at) ||
        (session.started_at === longest.started_at && session.id < longest.id));
    if (
      longest === null ||
      session.duration_seconds > longest.duration_seconds ||
      (session.duration_seconds === longest.duration_seconds && earlier)
    ) {
      longest = session;
    }
  }

  return {
    longestStreak:
      run === null
        ? null
        : { days: run.days, start: dateOfDayKey(run.start), end: dateOfDayKey(run.end) },
    bestDay,
    longestSession:
      longest === null
        ? null
        : {
            startedAt: new Date(longest.started_at),
            seconds: longest.duration_seconds,
            of: sessionOf(longest),
          },
  };
}

function sessionOf(session: StatsSession): LongestSessionOf {
  if (session.kind === 'free') return { kind: 'free' };
  if (session.kind !== 'song') return { kind: 'loop', loopId: session.loop_id };
  const { song_id: songId, source, song } = session;
  return { kind: 'song', songId, source, title: song?.title ?? null };
}
