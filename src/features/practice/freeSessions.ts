/**
 * The free_sessions columns the app reads and writes (Unit 23: free practice,
 * time played to the metronome with no song). No client import, like
 * sessions.ts and songSessions.ts.
 */
import type { Database } from '@/lib/database.types';
import type { FreeSessionRecord } from './sessionTracker';

type FreeSessionRow = Database['public']['Tables']['free_sessions']['Row'];
type FreeSessionInsert = Database['public']['Tables']['free_sessions']['Insert'];

export const FREE_SESSION_FIELDS = [
  'id',
  'started_at',
  'duration_seconds',
  'bpm',
  'beats_per_bar',
  'beat_unit',
] as const satisfies readonly (keyof FreeSessionRow)[];

/** A literal, so supabase-js can type the selected row. Tested against FREE_SESSION_FIELDS. */
export const FREE_SESSION_SELECT =
  'id, started_at, duration_seconds, bpm, beats_per_bar, beat_unit';

/**
 * A free practice session as the app holds it: the row, marked `kind: 'free'`
 * as it is read, so it can sit in one list with loops' and whole songs'
 * sessions (`AnySession`).
 */
export type FreeSession = Pick<FreeSessionRow, (typeof FREE_SESSION_FIELDS)[number]> & {
  kind: 'free';
};

/** The columns a client may insert (the free_sessions insert grant). created_at is the server's. */
export const FREE_SESSION_INSERT_FIELDS = [
  'id',
  'user_id',
  'started_at',
  'duration_seconds',
  'bpm',
  'beats_per_bar',
  'beat_unit',
] as const satisfies readonly (keyof FreeSessionInsert)[];

export type NewFreeSession = Required<
  Pick<FreeSessionInsert, (typeof FREE_SESSION_INSERT_FIELDS)[number]>
>;

/** A tracked free session as the row to insert. The id is the tracker's, so a retry is a duplicate. */
export function freeSessionInsert(userId: string, record: FreeSessionRecord): NewFreeSession {
  return {
    id: record.id,
    user_id: userId,
    started_at: record.startedAt,
    duration_seconds: record.durationSeconds,
    bpm: record.bpm,
    beats_per_bar: record.beatsPerBar,
    beat_unit: record.beatUnit,
  };
}

/** The row a just-logged session will read back as, for the cache of every session until the refetch. */
export function freeSessionFromRecord(record: FreeSessionRecord): FreeSession {
  return {
    kind: 'free',
    id: record.id,
    started_at: record.startedAt,
    duration_seconds: record.durationSeconds,
    bpm: record.bpm,
    beats_per_bar: record.beatsPerBar,
    beat_unit: record.beatUnit,
  };
}

/** What free practice is called wherever its time is listed beside songs' and loops'. */
export const FREE_PRACTICE_NAME = 'Free practice';
