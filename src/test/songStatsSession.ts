import type { SongStatsSession } from '@/features/stats/totals';

let nextId = 0;

/**
 * A whole song's session (Unit 21) as the Stats modules take it: ten minutes
 * of the tab of "Song x" at full speed unless a test says otherwise.
 */
export function songStatsSession(
  date: Date,
  overrides: Partial<SongStatsSession> = {},
): SongStatsSession {
  nextId += 1;
  return {
    kind: 'song',
    id: `song-session-${nextId}`,
    song_id: 'x',
    source: 'tab',
    song: { title: 'Song x' },
    started_at: date.toISOString(),
    duration_seconds: 600,
    speed_ratio: 1,
    ...overrides,
  };
}
