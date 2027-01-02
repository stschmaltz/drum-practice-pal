import { lastClickMeter } from '@/features/freePractice/backing';
import type { FreeMeter } from '@/features/freePractice/clickScore';
import {
  practiceRows,
  recentPractices,
  type FreePractice,
} from '@/features/freePractice/freePractices';
import { useFreePractices, useQueuedPractices } from '@/features/freePractice/useFreePractices';
import type { FreeSession } from '@/features/practice/freeSessions';
import { useAllSessions } from '@/features/practice/useSessions';

/** What a step without a song can be swapped for, the drills apart. */
export interface Exercises {
  practices: readonly FreePractice[];
  /** The meter an exercise's click was last played in. */
  lastMeter: (practiceId: string) => FreeMeter | null;
}

export function exercisesOf(
  practices: readonly FreePractice[],
  rows: readonly FreeSession[],
): Exercises {
  return {
    practices,
    lastMeter: (id) => lastClickMeter(rows.filter((row) => row.practice_id === id)),
  };
}

/** For a screen that has no use for them but to swap its step. */
export function useExercises(): Exercises {
  const sessions = useAllSessions();
  const practices = useFreePractices();
  const rows = practiceRows(sessions.data, useQueuedPractices());
  return exercisesOf(recentPractices(practices.data ?? [], rows), rows);
}
