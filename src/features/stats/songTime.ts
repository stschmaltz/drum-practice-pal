/**
 * "Where the time went": play time per song in the chosen period (Unit 17).
 * Pure. A loop's session belongs to its loop's song, and a whole song's
 * (Unit 21) to its song, named by the title read with it. Practice added by
 * hand (Unit 22) belongs to no song: it is a row of its own, "Outside the
 * app", never folded into "Other", so the rows still add up to the total.
 */
import { isOutsidePractice } from './sessionDay';
import { practiceInRange, rangeStart, type StatsRange, type StatsSession } from './totals';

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

export interface TimeBySong {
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
  /** All play time in the period: the rows and "Other" add up to it. */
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
): TimeBySong {
  const start = rangeStart(range, now);
  const loopsById = new Map(loops.map((loop) => [loop.id, loop]));
  const bySong = new Map<string, SongTime>();
  let unknownSeconds = 0;
  let outsideSeconds = 0;
  let totalSeconds = 0;
  for (const session of sessions) {
    if (!practiceInRange(session, start)) continue;
    totalSeconds += session.duration_seconds;
    if (isOutsidePractice(session)) {
      outsideSeconds += session.duration_seconds;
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
    other:
      rest.length > 0 || unknownSeconds > 0 ? { songs: rest.length, seconds: otherSeconds } : null,
    outside: outsideSeconds > 0 ? { seconds: outsideSeconds } : null,
    totalSeconds,
  };
}

/**
 * The song a session's time goes to, with its name; null when it can't be
 * named: a loop not in the list, or a whole song just logged whose name isn't
 * cached and which no loop names either.
 */
function songOf(
  session: Exclude<StatsSession, { kind: 'outside' }>,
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
 * The play time a full-width bar stands for: the named song with the most.
 * Never "Other" (17 QA issue 9: seven songs' time together made the five
 * named bars slivers), nor "Outside the app", unless no song is named at all:
 * then the larger of the two.
 */
export function songBarScale({ songs, other, outside }: TimeBySong): number {
  return songs[0]?.seconds ?? Math.max(other?.seconds ?? 0, outside?.seconds ?? 0);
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
