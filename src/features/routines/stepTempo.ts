/**
 * Where the tempo of a routine's step began and is now (Unit 37b), from the sessions of what
 * it plays, in this routine or out of it. Pure, and the numbers are the ones Stats and the
 * drill's own screen show. It is the tempo it was played at, not how it was played.
 */
import { drillMemories } from '@/features/drills/drillMemory';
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
  if (drillKey) {
    const memory = drillMemories(sessions).get(drillKey);
    return moved(memory?.startedAtBpm, memory?.last.bpm, '', ' BPM');
  }
  if (!practiceId) return null;
  const days = practiceDays(
    sessions.filter(isFreePractice).filter((session) => session.practice_id === practiceId),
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
