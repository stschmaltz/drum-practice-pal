/**
 * "Where the time went": play time per song in the chosen period (Unit 17).
 * Pure. A loop's session belongs to its loop's song, and a whole song's
 * (Unit 21) to its song, named by the title read with it. Time added by
 * hand and time in Free practice are never folded into "Other". Each named
 * practice gets its own bar. The remaining click time shares one bar.
 */
import type { PracticeName } from './practiceDays';
import { isFreePractice, isOutsidePractice } from './sessionDay';
import {
  practiceInRange,
  rangeEnd,
  rangeStart,
  type StatsRange,
  type StatsSession,
} from './totals';

/** A loop as this needs it: which song it is in, and the song's name. */
export interface SongTimeLoop {
  id: string;
  song_id: string;
  song: { title: string };
}

export interface SongTime {
  songId: string;
  title: string;
  seconds: number;
}

interface PracticeTimeRow extends PracticeName {
  seconds: number;
}

export interface TimeBySong {
  practices?: PracticeTimeRow[];
  /** The songs with the most play time, most first: five, or all six when there are six. */
  songs: SongTime[];
  /**
   * Everything past the songs listed, as one row: how many more songs (never
   * one, which is listed by name), and their play time. Null when every song
   * is listed and every session's loop is known.
   */
  other: { songs: number; seconds: number } | null;
  /** Practice added by hand in the period, as one row; null when there is none. */
  outside: { seconds: number } | null;
  /** Unnamed free practice in the period, as its own row; null when there was none. */
  free: { seconds: number } | null;
  /** All play time in the period, including unnamed and outside practice. */
  totalSeconds: number;
}

/** How many songs get a bar of their own before the rest are "Other"; a single one more gets one too. */
export const SONG_TIME_SHOWN = 5;

/**
 * Play time per song in the range, most first (then by title, so equal times
 * keep their order between renders). A session whose song can't be named (a
 * loop deleted on another device, the cache not caught up) counts towards
 * "Other" rather than vanishing, so the rows still add up to the period's total.
 */
export function timeBySong(
  sessions: readonly StatsSession[],
  loops: readonly SongTimeLoop[],
  range: StatsRange,
  now: Date,
  shown = SONG_TIME_SHOWN,
  practices: readonly PracticeName[] = [],
): TimeBySong {
  const start = rangeStart(range, now);
  const end = rangeEnd(range, now);
  const loopsById = new Map(loops.map((loop) => [loop.id, loop]));
  const bySong = new Map<string, SongTime>();
  const names = new Map(practices.map(({ id, name }) => [id, name]));
  const byPractice = new Map<string, PracticeTimeRow>();
  let unknownSeconds = 0;
  let outsideSeconds = 0;
  let freeSeconds = 0;
  let totalSeconds = 0;
  for (const session of sessions) {
    if (!practiceInRange(session, start, end)) continue;
    totalSeconds += session.duration_seconds;
    if (isOutsidePractice(session)) {
      outsideSeconds += session.duration_seconds;
      continue;
    }
    if (isFreePractice(session)) {
      const id = session.practice_id;
      const name = id ? names.get(id) : undefined;
      if (id && name !== undefined && session.duration_seconds > 0) {
        const row = byPractice.get(id) ?? { id, name, seconds: 0 };
        row.seconds += session.duration_seconds;
        byPractice.set(id, row);
      } else {
        // A remote deletion can reach the practice list before the sessions refetch.
        freeSeconds += session.duration_seconds;
      }
      continue;
    }
    const of = songOf(session, loopsById);
    if (!of) {
      unknownSeconds += session.duration_seconds;
      continue;
    }
    const song = bySong.get(of.songId) ?? { ...of, seconds: 0 };
    song.seconds += session.duration_seconds;
    bySong.set(of.songId, song);
  }
  const ranked = [...bySong.values()].sort(
    (a, b) =>
      b.seconds - a.seconds || a.title.localeCompare(b.title) || a.songId.localeCompare(b.songId),
  );
  // One song past the limit is named too: "Other (1 song)" took a row to hide one name
  // (Unit 20, batch 9). So "Other" holds two songs or more, or none (unknown loops only).
  const named = ranked.length === shown + 1 ? ranked.length : shown;
  const rest = ranked.slice(named);
  const otherSeconds = rest.reduce((total, song) => total + song.seconds, 0) + unknownSeconds;
  return {
    songs: ranked.slice(0, named),
    practices: [...byPractice.values()].sort(
      (a, b) => b.seconds - a.seconds || a.name.localeCompare(b.name) || a.id.localeCompare(b.id),
    ),
    other:
      rest.length > 0 || unknownSeconds > 0 ? { songs: rest.length, seconds: otherSeconds } : null,
    outside: outsideSeconds > 0 ? { seconds: outsideSeconds } : null,
    free: freeSeconds > 0 ? { seconds: freeSeconds } : null,
    totalSeconds,
  };
}

/**
 * The song a session's time goes to, with its name; null when it can't be
 * named: a loop not in the list, or a whole song just logged whose name isn't
 * cached and which no loop names either.
 */
function songOf(
  session: Exclude<StatsSession, { kind: 'outside' } | { kind: 'free' }>,
  loopsById: ReadonlyMap<string, SongTimeLoop>,
): { songId: string; title: string } | null {
  if (session.kind === 'song') {
    const title =
      session.song?.title ??
      [...loopsById.values()].find((loop) => loop.song_id === session.song_id)?.song.title;
    return title === undefined ? null : { songId: session.song_id, title };
  }
  const loop = loopsById.get(session.loop_id);
  return loop ? { songId: loop.song_id, title: loop.song.title } : null;
}

/**
 * The play time a full-width bar stands for: the named row with the most, a
 * song or "Free practice" (the app's own time, ranked among the songs). Never
 * "Other" (17 QA issue 9: seven songs' time together made the five named bars
 * slivers), nor "Outside the app", unless nothing is named at all: then the
 * larger of the two.
 */
export function songBarScale({ songs, other, outside, free, practices }: TimeBySong): number {
  const named = Math.max(songs[0]?.seconds ?? 0, free?.seconds ?? 0, practices?.[0]?.seconds ?? 0);
  return named > 0 ? named : Math.max(other?.seconds ?? 0, outside?.seconds ?? 0);
}

/** A row of "Where the time went", as it is drawn. */
export type TimeRow =
  | ({ kind: 'song' } & SongTime)
  | ({ kind: 'practice' } & PracticeTimeRow)
  | { kind: 'free'; seconds: number }
  | { kind: 'other'; songs: number; seconds: number }
  | { kind: 'outside'; seconds: number };

/**
 * The rows in the order they are drawn: the songs and "Free practice", most
 * time first (a song before free practice with the same time, so the songs'
 * own order never changes), then the two muted rows whatever their time,
 * "Other" and last "Outside the app".
 */
export function timeRows({ songs, other, outside, free, practices = [] }: TimeBySong): TimeRow[] {
  const rows: TimeRow[] = songs.map((song) => ({ kind: 'song', ...song }));
  for (const practice of practices) rows.push({ kind: 'practice', ...practice });
  if (free) rows.push({ kind: 'free', seconds: free.seconds });
  // Stable ties preserve each list's order, with songs before practices.
  rows.sort((a, b) => b.seconds - a.seconds);
  if (other) rows.push({ kind: 'other', ...other });
  if (outside) rows.push({ kind: 'outside', seconds: outside.seconds });
  return rows;
}

/** A bar's share of the full width, 0 to 1: "Other" past the scale is capped at it. */
export function barShare(seconds: number, scale: number): number {
  return scale <= 0 ? 0 : Math.min(Math.max(seconds, 0) / scale, 1);
}

/**
 * The name of the "Other" row: "Other (2 songs)", and plain "Other" when it
 * holds only sessions whose loop isn't in the list. `timeBySong` never makes
 * an "Other" of one song.
 */
export function otherSongsLabel(songs: number): string {
  if (songs <= 0) return 'Other';
  return `Other (${songs} ${songs === 1 ? 'song' : 'songs'})`;
}
