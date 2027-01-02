/**
 * App-side mirror of the limits and storage layout set in supabase/migrations.
 * The database is the source of truth; schema.test.ts fails if these drift.
 */
import { Constants, type Database } from './database.types';

export type LoopStatus = Database['public']['Enums']['loop_status'];
export type CountInMode = Database['public']['Enums']['count_in_mode'];
export type MetronomeSound = Database['public']['Enums']['metronome_sound'];
export type SongLinkKind = Database['public']['Enums']['song_link_kind'];
export type SongLinkProvider = Database['public']['Enums']['song_link_provider'];

export const GP_FILES_BUCKET = 'gp-files';
/** The bucket's file_size_limit. */
export const GP_FILE_MAX_BYTES = 20 * 1024 * 1024;

export const SPEED_RATIO_MIN = 0.25;
export const SPEED_RATIO_MAX = 2.0;
export const COUNT_IN_BAR_OPTIONS = [0, 1, 2] as const;
export type CountInBars = (typeof COUNT_IN_BAR_OPTIONS)[number];
export const COUNT_IN_MODES = Constants.public.Enums.count_in_mode;

export const METRONOME_VOLUME_MIN = 0;
export const METRONOME_VOLUME_MAX = 1;
export const METRONOME_SOUNDS = Constants.public.Enums.metronome_sound;
/** Clicks per beat: beats only, then twice and four times as many. */
export const METRONOME_SUBDIVISIONS = [1, 2, 4] as const;
export type MetronomeSubdivision = (typeof METRONOME_SUBDIVISIONS)[number];

/**
 * user_settings.week_starts_on: the day a calendar week begins on, numbered as
 * `Date.getDay()` (0 is Sunday, 1 Monday, up to 6, Saturday).
 */
export const WEEK_START_DAYS = [0, 1, 2, 3, 4, 5, 6] as const;
export type WeekStartDay = (typeof WEEK_START_DAYS)[number];
/** Monday: the column's default, and the week every week-based number used before the setting. */
export const WEEK_START_DEFAULT = 1 satisfies WeekStartDay;

export const SONG_TEXT_MAX_LENGTH = 300;
/** songs.original_tempo must be above 0 and at most this. */
export const SONG_TEMPO_MAX = 1000;
export const LOOP_NAME_MAX_LENGTH = 100;
/** song_lists.name, sent trimmed. */
export const SONG_LIST_NAME_MAX_LENGTH = 60;
/** song_links.url can't be longer. */
export const SONG_LINK_URL_MAX_LENGTH = 2048;
/** song_links.bar_one_seconds is between 0 and this: within a 12-hour video. */
export const BAR_ONE_SECONDS_MAX = 43200;
export const SONG_LINK_KINDS = Constants.public.Enums.song_link_kind;

/** practice_sessions, song_sessions and free_sessions.duration_seconds can't be longer: no sitting lasts a day. */
export const SESSION_MAX_DURATION_SECONDS = 24 * 60 * 60;
/** What a whole-song session was played along to (Unit 21): the tab, or a YouTube recording. */
export const SONG_SESSION_SOURCES = Constants.public.Enums.song_session_source;

/** outside_practice.minutes (Unit 22): at least a minute, at most a day. */
export const OUTSIDE_MINUTES_MIN = 1;
export const OUTSIDE_MINUTES_MAX = 24 * 60;
/** outside_practice.note can't be longer ("Drumeo: paradiddles"). */
export const OUTSIDE_NOTE_MAX_LENGTH = 80;
export const FREE_PRACTICE_NAME_MAX_LENGTH = 60;
/** free_sessions.groove stores a stable catalogue key when a backing wins. */
export const GROOVE_KEY_MAX_LENGTH = 64;
/**
 * free_sessions.bpm (Unit 23) lies between these: clicks a minute, a click
 * being one beat of the meter. The click score is written at 120, so they are
 * also the speed ratio's bounds times 120 (freeTempo.ts; a test keeps them equal).
 */
export const FREE_BPM_MIN = 30;
export const FREE_BPM_MAX = 240;
/** free_sessions.beats_per_bar is between 1 and this. */
export const FREE_BEATS_PER_BAR_MAX = 32;
/** free_sessions.beat_unit is one of these: the note a beat of the meter is. */
export const FREE_BEAT_UNITS = [1, 2, 4, 8, 16, 32] as const;
/**
 * free_sessions.drill (Unit 33): the key of a drill in the app's catalogue, at
 * most this long, in lower case, digits and hyphens. A test holds every key in
 * the catalogue to both, since a session under any other would be refused.
 */
export const DRILL_KEY_MAX_LENGTH = 64;
export const DRILL_KEY_PATTERN = /^[a-z0-9-]+$/;

/** Object path inside the gp-files bucket. Storage policies only accept this shape. */
export function songFilePath(userId: string, songId: string): string {
  return `${userId}/${songId}.gp`;
}

export function isValidSpeedRatio(ratio: number): boolean {
  return Number.isFinite(ratio) && ratio >= SPEED_RATIO_MIN && ratio <= SPEED_RATIO_MAX;
}

/** Mirrors the loops bar-range check and trigger: 1 <= start <= end <= barCount. */
export function isValidBarRange(startBar: number, endBar: number, barCount: number): boolean {
  return (
    Number.isInteger(startBar) &&
    Number.isInteger(endBar) &&
    startBar >= 1 &&
    startBar <= endBar &&
    endBar <= barCount
  );
}

export function isValidMetronomeVolume(volume: number): boolean {
  return (
    Number.isFinite(volume) && volume >= METRONOME_VOLUME_MIN && volume <= METRONOME_VOLUME_MAX
  );
}

export function isCountInBars(value: number): value is CountInBars {
  return (COUNT_IN_BAR_OPTIONS as readonly number[]).includes(value);
}

export function isCountInMode(value: string): value is CountInMode {
  return (COUNT_IN_MODES as readonly string[]).includes(value);
}

export function isWeekStartDay(value: number): value is WeekStartDay {
  return (WEEK_START_DAYS as readonly number[]).includes(value);
}

export function isMetronomeSound(value: string): value is MetronomeSound {
  return (METRONOME_SOUNDS as readonly string[]).includes(value);
}

export function isMetronomeSubdivision(value: number): value is MetronomeSubdivision {
  return (METRONOME_SUBDIVISIONS as readonly number[]).includes(value);
}
