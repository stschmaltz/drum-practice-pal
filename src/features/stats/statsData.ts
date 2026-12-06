import type { PracticeLoop } from '@/features/loops/practiceList';
import type { StatsSession } from './totals';

/**
 * What every section of the Stats page is worked out from: the user's
 * sessions, loops' and whole songs' (Unit 21), and their loops with their songs.
 */
export interface StatsData {
  sessions: readonly StatsSession[];
  loops: readonly PracticeLoop[];
}
