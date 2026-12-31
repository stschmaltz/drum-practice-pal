/**
 * The free_sessions columns the app reads and writes (Unit 23: free practice,
 * time played to the metronome with no song, alone or on one of the app's
 * drills, Unit 26). No client import, like sessions.ts and songSessions.ts.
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
  'drill',
] as const satisfies readonly (keyof FreeSessionRow)[];

/** A literal, so supabase-js can type the selected row. Tested against FREE_SESSION_FIELDS. */
export const FREE_SESSION_SELECT =
  'id, started_at, duration_seconds, bpm, beats_per_bar, beat_unit, drill';

/**
 * A free practice session as the app holds it: the row, marked `kind: 'free'`
 * as it is read, so it can sit in one list with loops' and whole songs'
 * sessions (`AnySession`).
 */
export type FreeSession = Omit<
  Pick<FreeSessionRow, (typeof FREE_SESSION_FIELDS)[number]>,
  'drill'
> & {
  kind: 'free';
  /**
   * The drill's key (Unit 26), null for the metronome alone. Missing on a row
   * a build from before drills cached on the device: read it with `drillKeyOf`.
   */
  drill?: string | null;
};

/** The drill a free session was on, or null for the metronome alone. */
export function drillKeyOf(session: Pick<FreeSession, 'drill'>): string | null {
  return session.drill ?? null;
}

/** The columns a client may insert (the free_sessions insert grant). created_at is the server's. */
export const FREE_SESSION_INSERT_FIELDS = [
  'id',
  'user_id',
  'started_at',
  'duration_seconds',
  'bpm',
  'beats_per_bar',
  'beat_unit',
  'drill',
] as const satisfies readonly (keyof FreeSessionInsert)[];

export type NewFreeSession = Required<
  Pick<FreeSessionInsert, (typeof FREE_SESSION_INSERT_FIELDS)[number]>
>;

/**
 * A tracked free session as the row to insert. The id is the tracker's, so a
 * retry is a duplicate. A record with no drill (the metronome alone, or one
 * queued by a build from before drills) is sent with null.
 */
export function freeSessionInsert(userId: string, record: FreeSessionRecord): NewFreeSession {
  return {
    id: record.id,
    user_id: userId,
    started_at: record.startedAt,
    duration_seconds: record.durationSeconds,
    bpm: record.bpm,
    beats_per_bar: record.beatsPerBar,
    beat_unit: record.beatUnit,
    drill: record.drill ?? null,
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
    drill: record.drill ?? null,
  };
}

/** What free practice is called wherever its time is listed beside songs' and loops'. */
export const FREE_PRACTICE_NAME = 'Free practice';
