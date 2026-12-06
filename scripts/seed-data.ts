/**
 * What the seed script writes: two users, their songs (by fixture name), each song's
 * recordings, loops and practice sessions, and its whole-song sessions (Unit 21), and
 * practice added by hand (Unit 22). Data only, with no client, so a unit test
 * can check it without the local stack (src/features/recordings/seedData.test.ts).
 */
import type { Database, TablesInsert } from '../src/lib/database.types.ts';

export interface SeedSession {
  daysAgo: number;
  minutes: number;
  speedRatio: number;
  repeats: number;
}

export interface SeedLoop {
  name: string;
  startBar: number;
  endBar: number;
  speedRatio: number;
  finished?: boolean;
  sessions?: SeedSession[];
}

/** A whole song played through (Unit 21): on the tab, or along to one of its YouTube recordings. */
export interface SeedSongSession {
  source: Database['public']['Enums']['song_session_source'];
  daysAgo: number;
  minutes: number;
  speedRatio: number;
}

/** A recording as the app would have saved it: `url` is `parseSongLink`'s own form. */
export interface SeedLink {
  kind: Database['public']['Enums']['song_link_kind'];
  provider: Database['public']['Enums']['song_link_provider'];
  url: string;
}

/**
 * The `song_links` rows the seed inserts for a song. Here, not in seed.ts (which runs
 * on import), so tests/db can insert the same rows without running the seed. Where bar 1
 * falls (Unit 19) is not sent: it keeps its default, unset.
 */
export function seedLinkRows(
  userId: string,
  songId: string,
  links: readonly SeedLink[],
): TablesInsert<'song_links'>[] {
  return links.map((link) => ({
    user_id: userId,
    song_id: songId,
    kind: link.kind,
    provider: link.provider,
    url: link.url,
  }));
}

export interface SeedSong {
  fixture: string;
  loops: SeedLoop[];
  links?: SeedLink[];
  /** Whole-song sessions (Unit 21). Their days stay clear of the 7, 14 and 30-day edges stats.spec.ts counts. */
  songSessions?: SeedSongSession[];
}

/**
 * Practice added by hand (Unit 22): a day, counted back on the calendar from the
 * seed's own today, and its minutes. Each is shorter than the seed's longest session
 * (Multi Track's 14 minutes), which stats.spec.ts names, and its day stays clear of
 * the 7, 14 and 30-day edges.
 */
export interface SeedOutside {
  daysAgo: number;
  minutes: number;
  note: string | null;
}

export interface SeedUser {
  email: string;
  songs: SeedSong[];
  outside?: SeedOutside[];
}

/**
 * The `outside_practice` rows the seed inserts. The day is a local calendar day of the
 * machine the seed runs on, written as Postgres writes a date: never an instant.
 */
export function seedOutsideRows(
  userId: string,
  entries: readonly SeedOutside[],
  now = new Date(),
): TablesInsert<'outside_practice'>[] {
  const pad = (value: number) => String(value).padStart(2, '0');
  return entries.map((entry) => {
    const day = new Date(now.getFullYear(), now.getMonth(), now.getDate() - entry.daysAgo);
    return {
      user_id: userId,
      practised_on: `${day.getFullYear()}-${pad(day.getMonth() + 1)}-${pad(day.getDate())}`,
      minutes: entry.minutes,
      note: entry.note,
    };
  });
}

// Magic-link sign-in for these addresses lands in Mailpit (http://127.0.0.1:54324); on the
// dev server "Dev: sign in" skips the email.
export const seedUsers: SeedUser[] = [
  {
    email: 'demo@drumpal.test',
    // Practice away from the app (Unit 22): two days in the last month with nothing in the
    // app on them, and one long before, which widens the practice-days map.
    outside: [
      { daysAgo: 18, minutes: 10, note: 'Practice pad' },
      { daysAgo: 23, minutes: 12, note: 'Drumeo: paradiddles' },
      { daysAgo: 45, minutes: 13, note: null },
    ],
    songs: [
      {
        fixture: 'groove-120',
        // One of each kind of recording (Unit 14): a YouTube link plays in the song page,
        // a Spotify link opens Spotify. Where bar 1 falls (Unit 19) is left unset.
        links: [
          {
            kind: 'original',
            provider: 'youtube',
            url: 'https://www.youtube.com/watch?v=dQw4w9WgXcQ',
          },
          {
            kind: 'drumless',
            provider: 'spotify',
            url: 'https://open.spotify.com/track/4uLU6hMCjMI75M1A2tKUQC',
          },
        ],
        // Played along to its YouTube Original twice (the Spotify Drumless is never timed).
        songSessions: [
          { source: 'original', daysAgo: 5, minutes: 8, speedRatio: 1.0 },
          { source: 'original', daysAgo: 11, minutes: 4, speedRatio: 0.75 },
        ],
        loops: [
          {
            name: 'Main groove',
            startBar: 1,
            endBar: 4,
            speedRatio: 0.85,
            // Three weeks of work from 60% up, so the Stats page (Unit 17) has a line to draw.
            sessions: [
              { daysAgo: 24, minutes: 6, speedRatio: 0.6, repeats: 12 },
              { daysAgo: 21, minutes: 7, speedRatio: 0.65, repeats: 15 },
              { daysAgo: 20, minutes: 5, speedRatio: 0.65, repeats: 11 },
              { daysAgo: 17, minutes: 9, speedRatio: 0.7, repeats: 21 },
              { daysAgo: 14, minutes: 8, speedRatio: 0.7, repeats: 19 },
              { daysAgo: 12, minutes: 10, speedRatio: 0.75, repeats: 25 },
              { daysAgo: 9, minutes: 12, speedRatio: 0.75, repeats: 30 },
              { daysAgo: 6, minutes: 7, speedRatio: 0.8, repeats: 18 },
              // Ten minutes at 80%, then a minute's try at full speed: a day at 80%.
              { daysAgo: 3, minutes: 10, speedRatio: 0.8, repeats: 26 },
              { daysAgo: 2.99, minutes: 1, speedRatio: 1.0, repeats: 3 },
              { daysAgo: 1, minutes: 8, speedRatio: 0.85, repeats: 22 },
              { daysAgo: 0.02, minutes: 6, speedRatio: 0.85, repeats: 17 },
            ],
          },
          {
            name: 'Whole song',
            startBar: 1,
            endBar: 16,
            speedRatio: 1.0,
            finished: true,
            sessions: [
              // Past the 30th day by more than a change of clocks moves it: stats.spec.ts needs practice in the month before.
              { daysAgo: 32, minutes: 5, speedRatio: 0.9, repeats: 1 },
              { daysAgo: 28, minutes: 6, speedRatio: 0.95, repeats: 1 },
              { daysAgo: 27, minutes: 5, speedRatio: 1.0, repeats: 1 },
              { daysAgo: 10, minutes: 5, speedRatio: 1.0, repeats: 1 },
            ],
          },
        ],
      },
      {
        fixture: 'tempo-change',
        loops: [
          {
            name: 'Across the tempo drop',
            startBar: 7,
            endBar: 10,
            speedRatio: 0.75,
            sessions: [
              { daysAgo: 15, minutes: 4, speedRatio: 0.6, repeats: 9 },
              { daysAgo: 8, minutes: 6, speedRatio: 0.7, repeats: 14 },
              { daysAgo: 2, minutes: 4, speedRatio: 0.75, repeats: 10 },
              { daysAgo: 0.03, minutes: 5, speedRatio: 0.75, repeats: 12 },
            ],
          },
          {
            // Practised once and left: the Stats page's "Not practised lately" names it.
            name: 'Single bar',
            startBar: 9,
            endBar: 9,
            speedRatio: 0.5,
            sessions: [{ daysAgo: 19, minutes: 3, speedRatio: 0.5, repeats: 20 }],
          },
        ],
      },
      {
        // A song kept and played through with no loop of its own: Stats' "Where the time
        // went" and the streak count it, and its 14 minutes are the longest session.
        fixture: 'multi-track',
        loops: [],
        songSessions: [
          { source: 'tab', daysAgo: 4, minutes: 14, speedRatio: 1.0 },
          { source: 'tab', daysAgo: 16, minutes: 9, speedRatio: 0.9 },
        ],
      },
    ],
  },
  {
    email: 'other@drumpal.test',
    songs: [
      {
        fixture: 'waltz-34',
        loops: [{ name: 'Waltz intro', startBar: 1, endBar: 4, speedRatio: 1.0 }],
      },
    ],
  },
];
