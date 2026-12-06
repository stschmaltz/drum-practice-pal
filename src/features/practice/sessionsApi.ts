/**
 * Supabase calls for practice sessions. Plain async functions; the hooks in
 * useSessions.ts and the tracker (usePracticeTracker.ts) are the only callers.
 */
import { fetchAllOutsidePractice } from '@/features/outside/outsideApi';
import { compareSessions } from '@/features/stats/sessionDay';
import { fetchAllPages } from '@/lib/fetchAllPages';
import { keepaliveInsert } from '@/lib/keepaliveInsert';
import { PG } from '@/lib/postgresCodes';
import { supabase } from '@/lib/supabase';
import { throwIfError, unwrap } from '@/lib/supabaseResult';
import { sessionInsert, SESSION_SELECT, type PracticeSession } from './sessions';
import { isSongSessionRecord, type TrackedRecord } from './sessionTracker';
import {
  songSessionInsert,
  SONG_SESSION_WITH_SONG_SELECT,
  type AnySession,
  type SongSession,
} from './songSessions';

/**
 * `logged`: the row is there (now, or from an earlier send of the same id).
 * `loopGone`: the loop (or, for a whole-song session, the song) was deleted,
 * and its history with it, so there is nothing to log to. Neither is a failure.
 */
export type LogSessionResult = 'logged' | 'loopGone';

/**
 * Every session of one loop, newest first. One copy of each (uniqueById): the
 * History adds a day's sessions up, so a row two pages both returned would
 * double its time and passes in that day's row.
 */
export async function fetchLoopSessions(
  userId: string,
  loopId: string,
): Promise<PracticeSession[]> {
  const rows = await fetchAllPages(async (from, to) =>
    unwrap(
      await supabase
        .from('practice_sessions')
        .select(SESSION_SELECT)
        .eq('user_id', userId)
        .eq('loop_id', loopId)
        // A total order, so pages don't overlap or skip rows.
        .order('started_at', { ascending: false })
        .order('id')
        .range(from, to),
      'practice sessions',
    ),
  );
  return uniqueById(rows);
}

/**
 * Every session of the user, loops', whole songs' (Unit 21) and practice
 * added by hand (Unit 22) in one list, oldest first: the Stats page, the
 * streak and the overview's summary work everything out from these. All three
 * tables are read to the end.
 */
export async function fetchAllSessions(userId: string): Promise<AnySession[]> {
  const [loopSessions, songSessions, outside] = await Promise.all([
    fetchAllLoopSessions(userId),
    fetchAllSongSessions(userId),
    fetchAllOutsidePractice(userId),
  ]);
  // By day, then start (an entry added by hand first in its day). A stable sort, so each
  // table's own order (by start, then id) holds within an instant.
  return [...loopSessions, ...songSessions, ...outside].sort(compareSessions);
}

async function fetchAllLoopSessions(userId: string): Promise<PracticeSession[]> {
  const rows = await fetchAllPages(async (from, to) =>
    unwrap(
      await supabase
        .from('practice_sessions')
        .select(SESSION_SELECT)
        .eq('user_id', userId)
        // A total order, so pages don't overlap or skip rows.
        .order('started_at')
        .order('id')
        .range(from, to),
      'practice sessions',
    ),
  );
  return uniqueById(rows);
}

async function fetchAllSongSessions(userId: string): Promise<SongSession[]> {
  const rows = await fetchAllPages(async (from, to) =>
    unwrap(
      await supabase
        .from('song_sessions')
        .select(SONG_SESSION_WITH_SONG_SELECT)
        .eq('user_id', userId)
        // A total order, so pages don't overlap or skip rows.
        .order('started_at')
        .order('id')
        .range(from, to),
      'whole-song sessions',
    ),
  );
  return uniqueById(rows).map((row) => ({ ...row, kind: 'song' as const }));
}

/**
 * Pages are read by offset, one request each. A session logged between two of
 * them with an earlier start (a replay from the outbox) moves every later row
 * along by one, so the next page starts with the last row of the page before:
 * counted twice, it would double its time and passes on the Stats page. The
 * first copy of each id is kept. The row that slipped in is not in this read;
 * `sessionLogged` adds it to the cache and invalidates, which reads again.
 */
export function uniqueById<T extends { id: string }>(rows: readonly T[]): T[] {
  const seen = new Set<string>();
  return rows.filter((row) => (seen.has(row.id) ? false : (seen.add(row.id), true)));
}

/**
 * Logs a session, a loop's in practice_sessions or a whole song's in
 * song_sessions. The id is the tracker's, and a row that already has it is
 * left alone ("on conflict do nothing"), so a retry after a lost response
 * never logs twice. The database moves the loop's last_practiced_at, or the
 * song's last_played_at, itself.
 */
export async function logSession(userId: string, record: TrackedRecord): Promise<LogSessionResult> {
  const options = { onConflict: 'id', ignoreDuplicates: true };
  const result = isSongSessionRecord(record)
    ? await supabase.from('song_sessions').upsert(songSessionInsert(userId, record), options)
    : await supabase.from('practice_sessions').upsert(sessionInsert(userId, record), options);
  if (result.error?.code === PG.FOREIGN_KEY_VIOLATION) return 'loopGone';
  throwIfError(result);
  return 'logged';
}

/**
 * The same insert for when the page is hidden or going away: sent with
 * `keepalive`, so the browser finishes it after the page has gone. Resolves
 * to `failed` instead of throwing; whoever is still there to see it can send
 * the record again through logSession.
 */
export async function logSessionOnExit(
  accessToken: string,
  userId: string,
  record: TrackedRecord,
): Promise<LogSessionResult | 'failed'> {
  const result = isSongSessionRecord(record)
    ? await keepaliveInsert('song_sessions', songSessionInsert(userId, record), accessToken)
    : await keepaliveInsert('practice_sessions', sessionInsert(userId, record), accessToken);
  if (result.ok) return 'logged';
  return result.code === PG.FOREIGN_KEY_VIOLATION ? 'loopGone' : 'failed';
}
