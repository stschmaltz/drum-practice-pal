/**
 * Search, order and sections for the library list. Pure, so node tests cover
 * them; the page keeps the query and sort in the URL.
 */
import { COPY_LOCALE } from '@/lib/copyLocale';
import { foldText } from './foldText';
import type { LibrarySong, Song } from './songForm';

export const LIBRARY_SORTS = ['practiced', 'artist', 'title', 'added'] as const;
export type LibrarySort = (typeof LIBRARY_SORTS)[number];

export function isLibrarySort(value: string | null): value is LibrarySort {
  return (LIBRARY_SORTS as readonly (string | null)[]).includes(value);
}

/**
 * Songs whose title or artist contains every word of the query, plus any
 * whose id is in `keep` whether or not they match.
 */
export function searchSongs<T extends Pick<Song, 'id' | 'title' | 'artist'>>(
  songs: readonly T[],
  query: string,
  keep: ReadonlySet<string> = new Set(),
): T[] {
  const words = foldText(query).split(/\s+/).filter(Boolean);
  if (words.length === 0) return [...songs];
  return songs.filter((song) => {
    if (keep.has(song.id)) return true;
    const haystack = foldText(`${song.title} ${song.artist}`);
    return words.every((word) => haystack.includes(word));
  });
}

const time = (timestamp: string | null | undefined) =>
  timestamp ? Date.parse(timestamp) : -Infinity;

/** When the song was last worked on: a loop practised, or a recording opened (Unit 14), whichever is later. */
const lastActive = (song: Pick<LibrarySong, 'last_practiced_at' | 'last_played_at'>) =>
  Math.max(time(song.last_practiced_at), time(song.last_played_at));

/** Names in order as a reader looks for them: "3 AM" before "99 Red Balloons", no case or accents. */
const byName = new Intl.Collator(COPY_LOCALE, { sensitivity: 'base', numeric: true });

/** What a name is filed under: The Beatles under B, A Hard Day's Night under H. */
const filedUnder = (name: string) =>
  foldText(name)
    .trim()
    .replace(/^(?:the|an?)\s+(?=\S)/, '');

/** One artist, however a tab file spells the name. */
const artistKey = (song: Pick<LibrarySong, 'artist'>) => foldText(song.artist).trim();

type Named = Pick<LibrarySong, 'id' | 'title' | 'artist'>;
type Timed = Pick<LibrarySong, 'id' | 'created_at' | 'last_practiced_at' | 'last_played_at'>;

const byId = (a: { id: string }, b: { id: string }) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0);

const byTitle = (a: Named, b: Named) =>
  byName.compare(filedUnder(a.title), filedUnder(b.title)) || byId(a, b);

/** By artist, then title; songs with no artist last. */
function byArtist(a: Named, b: Named): number {
  const [artistA, artistB] = [filedUnder(a.artist), filedUnder(b.artist)];
  if (artistA === '' || artistB === '') {
    if (artistA !== artistB) return artistA === '' ? 1 : -1;
  }
  return (
    byName.compare(artistA, artistB) ||
    // "Cult" and "The Cult" are filed side by side, and are two artists.
    byName.compare(artistKey(a), artistKey(b)) ||
    byTitle(a, b)
  );
}

const byAdded = (a: Timed, b: Timed) => time(b.created_at) - time(a.created_at) || byId(a, b);

function byPractice(a: Timed, b: Timed): number {
  const [timeA, timeB] = [lastActive(a), lastActive(b)];
  return timeA === timeB ? byAdded(a, b) : timeB - timeA;
}

/**
 * "practiced": most recently practiced or played along to first, songs with
 * neither after, newest upload first among those. "added": newest upload first.
 * "artist" and "title": alphabetical.
 */
export function sortSongs<T extends Named & Timed>(songs: readonly T[], sort: LibrarySort): T[] {
  const compare = { practiced: byPractice, artist: byArtist, title: byTitle, added: byAdded }[sort];
  return [...songs].sort(compare);
}

/** A stretch of the list under a heading of its own; `heading` null where the list needs none. */
export interface SongSection<T> {
  key: string;
  heading: string | null;
  /** The heading is the songs' artist, so their rows needn't say it again. */
  isArtist: boolean;
  songs: T[];
}

/**
 * The list as it is drawn. By recent practice it is the songs under way, the
 * latest first, then the ones not started, by artist: with dozens of those, the
 * few being worked on stay at the top and the rest can be looked through. By
 * artist it is a section an artist. By title or date added it is one list.
 *
 * `isStarted` says whether a song has been begun; the page knows its loops.
 */
export function songSections<T extends Named & Timed>(
  songs: readonly T[],
  sort: LibrarySort,
  isStarted: (song: T) => boolean,
): SongSection<T>[] {
  const sorted = sortSongs(songs, sort);
  if (sort === 'artist') return artistSections(sorted);
  const whole = { key: 'all', heading: null, isArtist: false };
  if (sort !== 'practiced') return [{ ...whole, songs: sorted }];

  const started = sorted.filter(isStarted);
  const waiting = sorted.filter((song) => !isStarted(song)).sort(byArtist);
  // One kind only: a heading would just say the list's own name again.
  if (started.length === 0 || waiting.length === 0) {
    return [{ ...whole, songs: [...started, ...waiting] }];
  }
  return [
    { key: 'started', heading: 'Started', isArtist: false, songs: started },
    { key: 'waiting', heading: 'Not started yet', isArtist: false, songs: waiting },
  ];
}

/** Takes songs sorted by artist. One artist spelled two ways ("blink-182", "Blink‐182") is one section. */
function artistSections<T extends Named>(sorted: readonly T[]): SongSection<T>[] {
  const sections = new Map<string, SongSection<T>>();
  for (const song of sorted) {
    const artist = artistKey(song);
    const section = sections.get(artist);
    if (section) section.songs.push(song);
    else {
      sections.set(artist, {
        key: `artist:${artist}`,
        heading: song.artist.trim() || 'No artist',
        isArtist: true,
        songs: [song],
      });
    }
  }
  return [...sections.values()];
}

/** Practised, or one of its recordings opened. */
export const hasBeenPlayed = (song: Timed) => lastActive(song) !== -Infinity;
