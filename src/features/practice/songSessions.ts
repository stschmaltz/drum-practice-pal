/**
 * The song_sessions columns the app reads and writes (Unit 21: practice of a
 * whole song, on the tab or along to a recording), and how a source is named.
 * No client import, like sessions.ts.
 */
import type { OutsideSession } from '@/features/outside/outsideForm';
import type { Database } from '@/lib/database.types';
import type { FreeSession } from './freeSessions';
import type { PracticeSession } from './sessions';
import type { SongSessionRecord, SongSource } from './sessionTracker';

type SongSessionRow = Database['public']['Tables']['song_sessions']['Row'];
type SongSessionInsert = Database['public']['Tables']['song_sessions']['Insert'];

export const SONG_SESSION_FIELDS = [
  'id',
  'song_id',
  'source',
  'started_at',
  'duration_seconds',
  'speed_ratio',
] as const satisfies readonly (keyof SongSessionRow)[];

/** A literal, so supabase-js can type the selected row. Tested against SONG_SESSION_FIELDS. */
export const SONG_SESSION_SELECT = 'id, song_id, source, started_at, duration_seconds, speed_ratio';

/**
 * SONG_SESSION_SELECT plus the song's name, through the song_sessions_song_fkey
 * relation, for Stats' "Where the time went" and "Longest session": a song
 * played through may have no loop to name it by. A literal, as above; a test
 * keeps it in step with SONG_SESSION_SELECT.
 */
export const SONG_SESSION_WITH_SONG_SELECT =
  'id, song_id, source, started_at, duration_seconds, speed_ratio, song:songs!song_sessions_song_fkey(title)';

/**
 * A whole-song session as the app holds it: the row and its song's name,
 * marked `kind: 'song'` as it is read, so it can sit in one list with loop
 * sessions. `song` is null for one just logged whose song's row isn't cached,
 * until the list is read again.
 */
export type SongSession = Pick<SongSessionRow, (typeof SONG_SESSION_FIELDS)[number]> & {
  kind: 'song';
  song: { title: string } | null;
};

/** A loop session in that list: the practice_sessions row, with no mark (rows from before Unit 21 have none). */
export type LoopSession = PracticeSession & { kind?: 'loop' };

/**
 * Every session of the user, of every kind: a loop's, a whole song's, practice
 * added by hand (Unit 22), which has a day and no start, and free practice's
 * (Unit 23). The streak, Stats and the overview's summary count them all; each
 * reader says which. A loop's is told from the rest with `isLoopPractice`
 * (stats/sessionDay.ts).
 */
export type AnySession = LoopSession | SongSession | OutsideSession | FreeSession;

/** The columns a client may insert (the song_sessions insert grant). created_at is the server's. */
export const SONG_SESSION_INSERT_FIELDS = [
  'id',
  'user_id',
  'song_id',
  'source',
  'started_at',
  'duration_seconds',
  'speed_ratio',
] as const satisfies readonly (keyof SongSessionInsert)[];

export type NewSongSession = Required<
  Pick<SongSessionInsert, (typeof SONG_SESSION_INSERT_FIELDS)[number]>
>;

/** A tracked whole-song session as the row to insert. The id is the tracker's, so a retry is a duplicate. */
export function songSessionInsert(userId: string, record: SongSessionRecord): NewSongSession {
  return {
    id: record.id,
    user_id: userId,
    song_id: record.songId,
    source: record.source,
    started_at: record.startedAt,
    duration_seconds: record.durationSeconds,
    speed_ratio: record.speedRatio,
  };
}

/** The row a just-logged session will read back as, for the cache of every session until the refetch. */
export function songSessionFromRecord(
  record: SongSessionRecord,
  songTitle: string | null,
): SongSession {
  return {
    kind: 'song',
    song: songTitle === null ? null : { title: songTitle },
    id: record.id,
    song_id: record.songId,
    source: record.source,
    started_at: record.startedAt,
    duration_seconds: record.durationSeconds,
    speed_ratio: record.speedRatio,
  };
}

const SOURCE_NAMES: Record<SongSource, string> = {
  tab: 'Played through',
  original: 'Original',
  drumless: 'Drumless',
};

/**
 * How a whole song's practice is named where a loop's name would be: "Whole
 * song" for the tab, and the recording's kind as the source switch says it.
 */
export function songSourceName(source: SongSource): string {
  return SOURCE_NAMES[source];
}
