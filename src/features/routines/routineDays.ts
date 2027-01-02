/**
 * The days a saved routine has been practised on (Unit 37b), as pure rules: what counts as
 * one, how a routine's are said, and which routine comes first. The app can say a run of
 * it was practised on a day, never that it was finished or played well.
 */
import { sameTarget, type PracticeTarget } from '@/features/practice/sessionTracker';
import { recentDay } from '@/features/stats/dateLabels';
import { dateOfDayKey, dayKeyOf, type DayKey } from '@/features/stats/days';
import { daysLabel } from '@/features/stats/statLabels';
import { hasOwnScreen, type RoutineStep } from './routine';
import type { RoutineIdentity } from './savedRoutine';
import { practiceFor } from './songStep';

/** One routine, one local day: however many sessions, runs or devices it had. */
export interface RoutineDay {
  routineId: string;
  day: DayKey;
}

/** A day the server holds. `since` is when it first heard of it. */
export interface SavedRoutineDay extends RoutineDay {
  since: string;
}

/** One key for a routine's day, so sending it again is the same write. */
export const routineDayKey = ({ routineId, day }: RoutineDay) => `routine-day:${routineId}:${day}`;

/**
 * The saved routine that practising `target` on this step is practice from, or null. A
 * draft and the ready-made riff are no saved routine. What a pedal led to instead of the
 * planned part isn't the routine's, as it isn't the step's clock's.
 */
export function routinePractised(
  saved: RoutineIdentity | undefined,
  step: RoutineStep | null,
  target: PracticeTarget,
): string | null {
  if (!saved || !step) return null;
  const planned = step.song
    ? sameTarget(practiceFor(step.song), target)
    : target.kind === 'free' && (!hasOwnScreen(step) || target.drill === step.drillKey);
  return planned ? saved.id : null;
}

export interface Played {
  /** Null when the days before this device's own were never read: no count is claimed. */
  days: number | null;
  last: DayKey;
  /** When the last day was first heard of, to order two routines practised on one day. */
  since: string;
}

/** Sorts after every time the server gives, in the order they were practised here. */
const notSentYet = (index: number) => `~${String(index).padStart(6, '0')}`;

/**
 * What each routine has been played, from what the server holds and what is still on its
 * way there. `saved` is null where the database has no such table yet, which counts
 * nothing, and undefined where it was never read. A day ahead of the clock is today, as a
 * session's is.
 */
export function playedRoutines(
  saved: readonly SavedRoutineDay[] | null | undefined,
  waiting: readonly RoutineDay[],
  now: Date,
): Map<string, Played> {
  const played = new Map<string, Played>();
  if (saved === null) return played;
  const today = dayKeyOf(now);
  const days = new Map<string, Map<DayKey, string>>();
  const here = waiting.map((day, index) => ({ ...day, since: notSentYet(index) }));
  for (const row of [...(saved ?? []), ...here]) {
    const day = row.day > today ? today : row.day;
    const own = days.get(row.routineId) ?? new Map<DayKey, string>();
    const since = own.get(day);
    // A day already heard of is no newer for being played again.
    if (since === undefined || row.since < since) own.set(day, row.since);
    days.set(row.routineId, own);
  }
  for (const [id, own] of days) {
    let last = '';
    for (const day of own.keys()) if (day > last) last = day;
    played.set(id, { days: saved ? own.size : null, last, since: own.get(last) ?? '' });
  }
  return played;
}

/** "Played on 3 days · last on Tuesday", "Played on 1 day · today". */
export function playedLine({ days, last }: Played, now: Date): string {
  const when = recentDay(dateOfDayKey(last), now);
  if (days === null) return `Played ${when}`;
  return `Played on ${daysLabel(days)} · ${days === 1 ? '' : 'last '}${when}`;
}

/**
 * The routines as they are listed: those that have been played first, the last played on
 * top, then the others in the order they came. Of several played last on one day, `lastHere`
 * says which was the last on this device, and then the one begun last is.
 */
export function playedFirst<T extends { id: string }>(
  plans: readonly T[],
  played: ReadonlyMap<string, Played>,
  lastHere: RoutineDay | null,
): T[] {
  const wasLastHere = (id: string, { last }: Played) =>
    Number(lastHere?.routineId === id && lastHere.day === last);
  // The sort is stable, so those with nothing to tell them apart stay as they were.
  return [...plans].sort((a, b) => {
    const [one, other] = [played.get(a.id), played.get(b.id)];
    if (!one || !other) return Number(!!other) - Number(!!one);
    return (
      other.last.localeCompare(one.last) ||
      wasLastHere(b.id, other) - wasLastHere(a.id, one) ||
      (other.since > one.since ? 1 : other.since < one.since ? -1 : 0)
    );
  });
}
