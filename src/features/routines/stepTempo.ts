/**
 * Where the tempo of a routine's step began and is now (Unit 37b), from the sessions of what
 * it plays, in this routine or out of it. Pure. A day's tempo is the one most of it was
 * played at, as on Stats, so a minute's try at another says nothing here. (A drill's own
 * screen says its last session's.) It is the tempo of the click, not how it was played.
 */
import { drillKeyOf } from '@/features/practice/freeSessions';
import type { AnySession } from '@/features/practice/songSessions';
import { dailySpeeds } from '@/features/stats/loopProgress';
import { practiceDays } from '@/features/stats/practiceDays';
import { isFreePractice } from '@/features/stats/sessionDay';
import type { RoutineStep } from './routine';

/** "70 → 110 BPM", "60% → 85%"; null before a second day of practice, or with nothing moved. */
export function stepTempo(
  step: Pick<RoutineStep, 'practiceId' | 'drillKey' | 'song'>,
  sessions: readonly AnySession[],
): string | null {
  const { practiceId, drillKey, song } = step;
  if (song) {
    if (song.kind !== 'loop') return null;
    const days = dailySpeeds(sessions, song.loopId);
    return moved(days[0]?.percent, days.at(-1)?.percent, '%', '%');
  }
  if (!drillKey && !practiceId) return null;
  const days = practiceDays(
    sessions
      .filter(isFreePractice)
      .filter((session) =>
        drillKey ? drillKeyOf(session) === drillKey : session.practice_id === practiceId,
      ),
  );
  return moved(days[0]?.bpm, days.at(-1)?.bpm, '', ' BPM');
}

/** Two different numbers are always two days: one day has one. */
function moved(
  from: number | null | undefined,
  to: number | undefined,
  unit: string,
  last: string,
) {
  if (from == null || to === undefined || from === to) return null;
  return `${from}${unit} → ${to}${last}`;
}
