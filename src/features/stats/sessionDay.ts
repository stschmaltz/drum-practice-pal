/**
 * The one answer to "which day was this practice on" (Unit 22). Pure. A loop's,
 * a whole song's or a free practice session (Unit 23) has an instant,
 * `started_at`, and its day is the local day that instant falls on in the
 * device's zone. Practice added by hand
 * (`kind: 'outside'`) has a day and no instant, `practised_on`, and its day is
 * that date itself: never an instant made from it, which would move it to
 * another day once the zone it was made in is gone (checklist 7, "A calendar
 * day turned into an instant"). Every helper in src/features/stats/ that
 * buckets or ranges practice by day asks here.
 */
import { dayKeyOfIso, type DayKey } from './days';

/** Practice with an instant: a loop's session (no mark, or `loop`), a whole song's, or free practice's. */
export interface TimedPractice {
  kind?: 'loop' | 'song' | 'free';
  started_at: string;
}

/** Practice added by hand: a day, already a `DayKey` ("2026-12-06", as Postgres writes a date). */
export interface DayPractice {
  kind: 'outside';
  practised_on: string;
}

/** Anything that was practised on a day. */
export type PracticeDated = TimedPractice | DayPractice;

/** Practice on a day, with how long it lasted: what every sum of time by day reads. */
export type PracticeTime = PracticeDated & { duration_seconds: number };

/** The local day the practice was on. */
export function sessionDay(session: PracticeDated): DayKey {
  return session.kind === 'outside' ? session.practised_on : dayKeyOfIso(session.started_at);
}

/** Whether it was added by hand, not timed by the app. */
export function isOutsidePractice<T extends { kind?: string }>(
  session: T,
): session is Extract<T, { kind: 'outside' }> {
  return session.kind === 'outside';
}

/** Whether it is free practice's (Unit 23): the metronome with no song, so a BPM and a meter and no speed. */
export function isFreePractice<T extends { kind?: string }>(
  session: T,
): session is Extract<T, { kind: 'free' }> {
  return session.kind === 'free';
}

/**
 * Whether it is a loop's session: the only kind with a loop, a speed on a loop
 * and passes. Rows from practice_sessions carry no mark. With four kinds, "not
 * a whole song's" is not "a loop's": every reader of loops asks this.
 */
export function isLoopPractice<T extends { kind?: string }>(
  session: T,
): session is Exclude<T, { kind: 'song' } | { kind: 'outside' } | { kind: 'free' }> {
  return session.kind === undefined || session.kind === 'loop';
}

/**
 * Oldest first: by day, then, within a day, practice added by hand first (it
 * has no time of its own) and timed sessions by their start.
 */
export function compareSessions(a: PracticeDated, b: PracticeDated): number {
  const byDay = sessionDay(a).localeCompare(sessionDay(b));
  if (byDay !== 0) return byDay;
  if (a.kind === 'outside' || b.kind === 'outside') {
    return Number(b.kind === 'outside') - Number(a.kind === 'outside');
  }
  return Date.parse(a.started_at) - Date.parse(b.started_at);
}
