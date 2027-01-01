/**
 * Supabase calls for practice sessions. Plain async functions; the hooks in
 * useSessions.ts and the tracker (usePracticeTracker.ts) are the only callers.
 */
import { fetchAllOutsidePractice } from '@/features/outside/outsideApi';
import { compareSessions } from '@/features/stats/sessionDay';
import { fetchAllPages, uniqueById } from '@/lib/fetchAllPages';
import { keepaliveInsert } from '@/lib/keepaliveInsert';
import { PG } from '@/lib/postgresCodes';
import { supabase } from '@/lib/supabase';
import { throwIfError, unwrap } from '@/lib/supabaseResult';
import {
  BACKED_FREE_SELECT,
  freeSessionInsert,
  FREE_SESSION_SELECT,
  LEGACY_FREE_SELECT,
  NAMED_FREE_SELECT,
  type FreeSession,
  type NewFreeSession,
} from './freeSessions';
import { sessionInsert, SESSION_SELECT, type NewSession, type PracticeSession } from './sessions';
import { isFreeSessionRecord, isSongSessionRecord, type TrackedRecord } from './sessionTracker';
import {
  songSessionInsert,
  SONG_SESSION_WITH_SONG_SELECT,
  type AnySession,
  type NewSongSession,
  type SongSession,
} from './songSessions';

/**
 * `logged`: the row is there (now, or from an earlier send of the same id).
 * `loopGone`: the loop (or, for a whole-song session, the song) was deleted,
 * and its history with it, so there is nothing to log to. Neither is a failure.
 * A free session survives its name being deleted. A late write then returns `loggedUnnamed`.
 */
export type LogSessionResult = 'logged' | 'loggedUnnamed' | 'loopGone';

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
 * Every session of the user, loops', whole songs' (Unit 21), practice added by
 * hand (Unit 22) and free practice's (Unit 23) in one list, oldest first: the
 * Stats page, the streak, the overview's summary and the Free practice page
 * work everything out from these. All four tables are read to the end.
 */
export async function fetchAllSessions(
  userId: string,
  onGrooveSupport?: (ready: boolean) => void,
): Promise<AnySession[]> {
  const [loopSessions, songSessions, outside, freeSessions] = await Promise.all([
    fetchAllLoopSessions(userId),
    fetchAllSongSessions(userId),
    fetchAllOutsidePractice(userId),
    fetchAllFreeSessions(userId),
  ]);
  onGrooveSupport?.(freeSessions.groovesReady);
  // By day, then start (an entry added by hand first in its day). A stable sort, so each
  // table's own order (by start, then id) holds within an instant.
  return [...loopSessions, ...songSessions, ...outside, ...freeSessions.rows].sort(compareSessions);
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

export function isMissingSessionColumn(error: unknown): boolean {
  return (
    typeof error === 'object' &&
    error !== null &&
    'code' in error &&
    (error.code === '42703' || error.code === 'PGRST204')
  );
}

// A rollout can land the UI before an additive migration. Each read after the first drops
// the newest migration's columns, so what the schema already holds is read whatever it lacks.
const FREE_SELECTS = [
  FREE_SESSION_SELECT,
  BACKED_FREE_SELECT,
  NAMED_FREE_SELECT,
  LEGACY_FREE_SELECT,
] as const;

async function fetchAllFreeSessions(userId: string) {
  // The first read the schema has answered to. Later pages start there.
  let has = 0;
  const rows = await fetchAllPages(async (from, to) => {
    for (;;) {
      const page = await supabase
        .from('free_sessions')
        // Typed as the columns every one of them reads: the rest are optional on a FreeSession.
        .select(FREE_SELECTS[has] as typeof LEGACY_FREE_SELECT)
        .eq('user_id', userId)
        .order('started_at')
        .order('id')
        .range(from, to);
      if (!isMissingSessionColumn(page.error) || has === FREE_SELECTS.length - 1)
        return unwrap(page, 'free practice sessions');
      has += 1;
    }
  });
  return {
    groovesReady: has <= FREE_SELECTS.indexOf(BACKED_FREE_SELECT),
    rows: uniqueById(rows).map((row): FreeSession => ({ ...row, kind: 'free' })),
  };
}

/** Where a record goes and as what row: one table per kind of session. */
type SessionWrite =
  | { table: 'practice_sessions'; row: NewSession }
  | { table: 'song_sessions'; row: NewSongSession }
  | { table: 'free_sessions'; row: NewFreeSession };

/**
 * The one place a record's kind picks its table, for both ways of sending it
 * (the upsert below and the keepalive request). A new kind of session joins here.
 */
function sessionWrite(userId: string, record: TrackedRecord): SessionWrite {
  if (isFreeSessionRecord(record)) {
    return { table: 'free_sessions', row: freeSessionInsert(userId, record) };
  }
  if (isSongSessionRecord(record)) {
    return { table: 'song_sessions', row: songSessionInsert(userId, record) };
  }
  return { table: 'practice_sessions', row: sessionInsert(userId, record) };
}

/**
 * Logs a session: a loop's in practice_sessions, a whole song's in
 * song_sessions, free practice's in free_sessions. The id is the tracker's,
 * and a row that already has it is left alone ("on conflict do nothing"), so a
 * retry after a lost response never logs twice. The database moves the loop's
 * last_practiced_at, or the song's last_played_at, itself. Practice added by
 * hand (Unit 22) is not a tracked session and has its own write (outsideApi.ts).
 */
export async function logSession(userId: string, record: TrackedRecord): Promise<LogSessionResult> {
  const options = { onConflict: 'id', ignoreDuplicates: true };
  const write = sessionWrite(userId, record);
  // One call per table: supabase-js types a row by the table's literal name.
  const result =
    write.table === 'free_sessions'
      ? await supabase.from(write.table).upsert(write.row, options)
      : write.table === 'song_sessions'
        ? await supabase.from(write.table).upsert(write.row, options)
        : await supabase.from(write.table).upsert(write.row, options);
  if (result.error?.code === PG.FOREIGN_KEY_VIOLATION) {
    if (write.table !== 'free_sessions') return 'loopGone';
    if (write.row.practice_id) {
      throwIfError(
        await supabase.from(write.table).upsert({ ...write.row, practice_id: null }, options),
      );
      return 'loggedUnnamed';
    }
  }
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
  const write = sessionWrite(userId, record);
  const result = await keepaliveInsert(write.table, write.row, accessToken);
  if (result.ok) return 'logged';
  if (result.code !== PG.FOREIGN_KEY_VIOLATION) return 'failed';
  if (write.table !== 'free_sessions') return 'loopGone';
  if (!write.row.practice_id) return 'failed';
  const retry = await keepaliveInsert(
    write.table,
    { ...write.row, practice_id: null },
    accessToken,
  );
  return retry.ok ? 'loggedUnnamed' : 'failed';
}
