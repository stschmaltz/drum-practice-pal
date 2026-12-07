import type { FreeStatsSession } from '@/features/stats/totals';

let nextId = 0;

/**
 * A free practice session (Unit 23) as the Stats modules take it: ten minutes
 * to the click at 120 in 4/4 unless a test says otherwise.
 */
export function freeStatsSession(
  date: Date,
  overrides: Partial<FreeStatsSession> = {},
): FreeStatsSession {
  nextId += 1;
  return {
    kind: 'free',
    id: `free-session-${nextId}`,
    started_at: date.toISOString(),
    duration_seconds: 600,
    bpm: 120,
    beats_per_bar: 4,
    beat_unit: 4,
    ...overrides,
  };
}
