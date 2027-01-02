/**
 * The free_sessions columns the app reads and writes (Unit 23: free practice,
 * time played to the metronome with no song, alone or on one of the app's
 * drills, Unit 33). No client import, like sessions.ts and songSessions.ts.
 */
import type { Database } from '@/lib/database.types';
import type { FreeSessionRecord } from './sessionTracker';

type FreeSessionRow = Database['public']['Tables']['free_sessions']['Row'];
type FreeSessionInsert = Database['public']['Tables']['free_sessions']['Insert'];

const NAMED_FIELDS = [
  'practice_id',
  'last_click_bpm',
  'last_click_beats_per_bar',
  'last_click_beat_unit',
] as const satisfies readonly (keyof FreeSessionRow)[];
const LEGACY_FIELDS = [
  'id',
  'started_at',
  'duration_seconds',
  'bpm',
  'beats_per_bar',
  'beat_unit',
] as const satisfies readonly (keyof FreeSessionRow)[];

const OPTIONAL_FIELDS = [
  ...NAMED_FIELDS,
  'groove',
  'drill',
] as const satisfies readonly (keyof FreeSessionRow)[];
export const FREE_SESSION_FIELDS = [...LEGACY_FIELDS, ...OPTIONAL_FIELDS] as const;
export const LEGACY_FREE_SELECT = 'id, started_at, duration_seconds, bpm, beats_per_bar, beat_unit';
/** A literal, so supabase-js can type the selected row. Tested against FREE_SESSION_FIELDS. */
export const NAMED_FREE_SELECT =
  'id, started_at, duration_seconds, bpm, beats_per_bar, beat_unit, practice_id, last_click_bpm, last_click_beats_per_bar, last_click_beat_unit';
export const BACKED_FREE_SELECT = `${NAMED_FREE_SELECT}, groove` as const;
export const FREE_SESSION_SELECT = `${BACKED_FREE_SELECT}, drill` as const;

/**
 * A free practice session as the app holds it: the row, marked `kind: 'free'`
 * as it is read, so it can sit in one list with loops' and whole songs'
 * sessions (`AnySession`).
 */
export type FreeSession = Pick<FreeSessionRow, (typeof LEGACY_FIELDS)[number]> &
  Partial<Pick<FreeSessionRow, (typeof OPTIONAL_FIELDS)[number]>> & {
    kind: 'free';
  };

/**
 * The drill a free session was on (Unit 33), or null for practice on the
 * metronome's page. A row from before drills, or read while the column is
 * missing, has no such field: ask this, never `session.drill` alone.
 */
export function drillKeyOf(session: Pick<FreeSession, 'drill'>): string | null {
  return session.drill ?? null;
}

/** The original insert grant. Sessions also supply the OPTIONAL_FIELDS they have. */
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
> &
  Partial<Pick<FreeSessionInsert, (typeof OPTIONAL_FIELDS)[number]>>;

// Omit unused fields so click-only writes still work before a migration lands.
function namedFields({ practiceId, drill, lastClick }: FreeSessionRecord) {
  if (!practiceId && !drill) return {};
  return {
    ...(practiceId ? { practice_id: practiceId } : {}),
    ...(drill ? { drill } : {}),
    last_click_bpm: lastClick?.bpm ?? null,
    last_click_beats_per_bar: lastClick?.beatsPerBar ?? null,
    last_click_beat_unit: lastClick?.beatUnit ?? null,
  };
}

// Use the same playback fields in the cached session and the insert.
function sessionFields(record: FreeSessionRecord) {
  return {
    started_at: record.startedAt,
    duration_seconds: record.durationSeconds,
    bpm: record.bpm,
    beats_per_bar: record.beatsPerBar,
    beat_unit: record.beatUnit,
    ...namedFields(record),
    ...(record.groove ? { groove: record.groove } : {}),
  };
}

/**
 * A tracked free session as the row to insert. The id is the tracker's, so a
 * retry is a duplicate. A record with no drill is sent without the field.
 */
export function freeSessionInsert(userId: string, record: FreeSessionRecord): NewFreeSession {
  return {
    id: record.id,
    user_id: userId,
    ...sessionFields(record),
  };
}

/** The row a just-logged session will read back as, for the cache of every session until the refetch. */
export function freeSessionFromRecord(record: FreeSessionRecord): FreeSession {
  return {
    kind: 'free',
    id: record.id,
    ...sessionFields(record),
  };
}

/** What free practice is called wherever its time is listed beside songs' and loops'. */
export const FREE_PRACTICE_NAME = 'Free practice';
