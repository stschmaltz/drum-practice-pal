import { describe, expect, it } from 'vitest';
import { outsideStatsSession } from '@/test/outsideStatsSession';
import { songStatsSession } from '@/test/songStatsSession';
import {
  barShare,
  otherSongsLabel,
  songBarScale,
  timeBySong,
  timeRows,
  type SongTimeLoop,
} from './songTime';
import type { FreeStatsSession, StatsSession } from './totals';

const at = (year: number, month: number, day: number, hour = 12) =>
  new Date(year, month - 1, day, hour);
// A Thursday.
const now = at(2026, 11, 26, 18);

let nextId = 0;
function session(loop_id: string, date: Date, duration_seconds: number): StatsSession {
  nextId += 1;
  return {
    id: `s${nextId}`,
    loop_id,
    started_at: date.toISOString(),
    duration_seconds,
    speed_ratio: 0.8,
    repeats: 1,
  };
}

const loop = (id: string, song_id: string, title = `Song ${song_id}`): SongTimeLoop => ({
  id,
  song_id,
  song: { title },
});

it.each([
  [0, 'Other'],
  [1, 'Other (1 song)'],
  [7, 'Other (7 songs)'],
])('otherSongsLabel(%i) is "%s"', (songs, label) => {
  expect(otherSongsLabel(songs)).toBe(label);
});

describe('timeBySong', () => {
  const loops = [loop('verse', 'x'), loop('chorus', 'x'), loop('fill', 'y'), loop('idle', 'z')];

  it('adds a song’s loops together, most play time first, and leaves out a song with none', () => {
    const time = timeBySong(
      [
        session('verse', at(2026, 11, 26), 300),
        session('fill', at(2026, 11, 25), 500),
        session('chorus', at(2026, 11, 24), 400),
      ],
      loops,
      'week',
      now,
    );
    expect(time.songs).toEqual([
      { songId: 'x', title: 'Song x', seconds: 700 },
      { songId: 'y', title: 'Song y', seconds: 500 },
    ]);
    expect(time.other).toBeNull();
    expect(time.totalSeconds).toBe(1200);
  });

  it.each(['week', 'month'] as const)('excludes tomorrow from the %s breakdown', (range) => {
    const sessions = [
      session('verse', at(2026, 11, 26, 23), 90),
      session('fill', at(2026, 11, 27, 0), 200),
      outsideStatsSession('2026-11-27', 3),
    ];
    const time = timeBySong(sessions, loops, range, now);
    expect(time.totalSeconds).toBe(90);
    expect(time.songs).toEqual([{ songId: 'x', title: 'Song x', seconds: 90 }]);
  });

  it('counts only the chosen period, from midnight of its first day', () => {
    const sessions = [
      session('verse', new Date(2026, 10, 20, 0, 0), 100),
      session('verse', new Date(2026, 10, 19, 23, 59), 1000),
      session('fill', at(2026, 6, 1), 5000),
    ];
    expect(timeBySong(sessions, loops, 'week', now).songs).toEqual([
      { songId: 'x', title: 'Song x', seconds: 100 },
    ]);
    expect(timeBySong(sessions, loops, 'month', now).songs.map((song) => song.seconds)).toEqual([
      1100,
    ]);
    expect(timeBySong(sessions, loops, 'all', now).songs.map((song) => song.songId)).toEqual([
      'y',
      'x',
    ]);
  });

  it('is empty with nothing practised in the period', () => {
    expect(timeBySong([session('verse', at(2026, 1, 1), 60)], loops, 'week', now)).toEqual({
      songs: [],
      practices: [],
      other: null,
      free: null,
      outside: null,
      totalSeconds: 0,
    });
  });

  it('lists five songs and sums the rest as Other, the parts adding up to the total', () => {
    const many = Array.from({ length: 8 }, (_, index) => loop(`l${index}`, `s${index}`));
    const sessions = many.map((each, index) =>
      session(each.id, at(2026, 11, 25), (index + 1) * 60),
    );
    const time = timeBySong(sessions, many, 'week', now);
    expect(time.songs.map((song) => song.seconds)).toEqual([480, 420, 360, 300, 240]);
    expect(time.other).toEqual({ songs: 3, seconds: 180 + 120 + 60 });
    expect(
      time.songs.reduce((total, song) => total + song.seconds, 0) + (time.other?.seconds ?? 0),
    ).toBe(time.totalSeconds);
  });

  it('has no Other for exactly five songs', () => {
    const five = Array.from({ length: 5 }, (_, index) => loop(`l${index}`, `s${index}`));
    const time = timeBySong(
      five.map((each) => session(each.id, at(2026, 11, 25), 60)),
      five,
      'week',
      now,
    );
    expect(time.songs).toHaveLength(5);
    expect(time.other).toBeNull();
  });

  it('orders equal times by title', () => {
    const time = timeBySong(
      [session('b', at(2026, 11, 25), 60), session('a', at(2026, 11, 25), 60)],
      [loop('b', '2', 'Beta'), loop('a', '1', 'Alpha')],
      'week',
      now,
    );
    expect(time.songs.map((song) => song.title)).toEqual(['Alpha', 'Beta']);
  });

  it('keeps a session whose loop is not in the list under Other, so the total still adds up', () => {
    const time = timeBySong(
      [session('verse', at(2026, 11, 25), 300), session('gone', at(2026, 11, 25), 120)],
      loops,
      'week',
      now,
    );
    expect(time.songs).toHaveLength(1);
    expect(time.other).toEqual({ songs: 0, seconds: 120 });
    expect(time.totalSeconds).toBe(420);
  });
});

// 17 QA issue 9: with twelve songs "Other" was the full bar and the five named ones a sliver each.
describe('songBarScale and barShare', () => {
  it('scales the bars to the named song with the most time, whatever Other adds up to', () => {
    const many = Array.from({ length: 12 }, (_, index) => loop(`l${index}`, `s${index}`));
    // Seven songs past the fifth, together far more than the longest named one.
    const time = timeBySong(
      many.map((each, index) => session(each.id, at(2026, 11, 25), index < 5 ? 600 - index : 500)),
      many,
      'week',
      now,
    );
    expect(time.other?.seconds).toBe(3500);
    const scale = songBarScale(time);
    expect(scale).toBe(600);
    expect(barShare(time.songs[0]!.seconds, scale)).toBe(1);
    expect(barShare(300, scale)).toBe(0.5);
    // "Other" is as wide as the widest bar at most: it never sets the scale and never runs past it.
    expect(barShare(time.other!.seconds, scale)).toBe(1);
  });

  it('gives a smaller Other its own share', () => {
    const many = Array.from({ length: 7 }, (_, index) => loop(`l${index}`, `s${index}`));
    const time = timeBySong(
      many.map((each, index) => session(each.id, at(2026, 11, 25), (7 - index) * 100)),
      many,
      'week',
      now,
    );
    // The sixth and seventh songs, 200 and 100 seconds, against the first's 700.
    expect(barShare(time.other!.seconds, songBarScale(time))).toBeCloseTo(300 / 700);
  });

  it('falls back to Other when no song is named, and to nothing with no time at all', () => {
    const unknownOnly = timeBySong([session('gone', at(2026, 11, 25), 120)], [], 'week', now);
    expect(songBarScale(unknownOnly)).toBe(120);
    expect(barShare(120, 120)).toBe(1);
    expect(songBarScale(timeBySong([], [], 'week', now))).toBe(0);
    expect(barShare(0, 0)).toBe(0);
  });
});

// Unit 17 Test: the cut at five, and what a period leaves out.
describe('timeBySong, the sixth song and the period', () => {
  const songs = (count: number) =>
    Array.from({ length: count }, (_, index) => loop(`l${index}`, `s${index}`, `Song ${index}`));
  const firstFive = ['Song 0', 'Song 1', 'Song 2', 'Song 3', 'Song 4'];

  // Unit 20, batch 9 (17 QA): "Other (1 song)" took a row to hide one name.
  it('lists a single sixth song by name: a row of its own is no shorter as "Other"', () => {
    const six = songs(6);
    const time = timeBySong(
      six.map((each, index) => session(each.id, at(2026, 11, 25), (6 - index) * 60)),
      six,
      'week',
      now,
    );
    expect(time.songs.map((song) => song.title)).toEqual([...firstFive, 'Song 5']);
    expect(time.songs[5]).toEqual({ songId: 's5', title: 'Song 5', seconds: 60 });
    expect(time.other).toBeNull();
    expect(time.songs.reduce((total, song) => total + song.seconds, 0)).toBe(time.totalSeconds);
  });

  it('sums two or more past the fifth as Other, never one', () => {
    for (const count of [7, 8, 12]) {
      const many = songs(count);
      const time = timeBySong(
        many.map((each, index) => session(each.id, at(2026, 11, 25), (count - index) * 60)),
        many,
        'week',
        now,
      );
      expect(time.songs.map((song) => song.title)).toEqual(firstFive);
      expect(time.other?.songs).toBe(count - 5);
    }
  });

  it('names the sixth song beside an Other that holds only sessions of unknown loops', () => {
    const six = songs(6);
    const time = timeBySong(
      [
        ...six.map((each, index) => session(each.id, at(2026, 11, 25), (6 - index) * 60)),
        session('gone', at(2026, 11, 25), 30),
      ],
      six,
      'week',
      now,
    );
    expect(time.songs.map((song) => song.title)).toEqual([...firstFive, 'Song 5']);
    // No song is in it, so it is plain "Other": the rows still add up to the total.
    expect(time.other).toEqual({ songs: 0, seconds: 30 });
    expect(otherSongsLabel(time.other!.songs)).toBe('Other');
    expect(time.songs.reduce((total, song) => total + song.seconds, 0) + 30).toBe(
      time.totalSeconds,
    );
  });

  it('keeps to the limit it is given: one past it is named, two are Other', () => {
    const four = songs(4);
    const sessions = four.map((each, index) =>
      session(each.id, at(2026, 11, 25), (4 - index) * 60),
    );
    expect(timeBySong(sessions, four, 'week', now, 3).songs).toHaveLength(4);
    const two = timeBySong(sessions, four, 'week', now, 2);
    expect(two.songs).toHaveLength(2);
    expect(two.other).toEqual({ songs: 2, seconds: 120 + 60 });
  });

  it('cuts a tie at the fifth place by title, the same whatever order the loops come in', () => {
    const seven = songs(7);
    const sessions = seven.map((each) => session(each.id, at(2026, 11, 25), 60));
    const forwards = timeBySong(sessions, seven, 'week', now);
    const backwards = timeBySong([...sessions].reverse(), [...seven].reverse(), 'week', now);
    expect(forwards.songs.map((song) => song.title)).toEqual(firstFive);
    expect(backwards).toEqual(forwards);
  });

  // Unit 20, batch 9 Test: exactly six, the last two level.
  it('names all six when the fifth and sixth tie, by title, whatever order the loops come in', () => {
    const six = songs(6);
    // Four songs ahead, then two with the same time: neither is cut, so the tie decides only the order.
    const sessions = six.map((each, index) =>
      session(each.id, at(2026, 11, 25), index < 4 ? (6 - index) * 60 : 60),
    );
    const forwards = timeBySong(sessions, six, 'week', now);
    const backwards = timeBySong([...sessions].reverse(), [...six].reverse(), 'week', now);
    expect(forwards.songs.map((song) => song.title)).toEqual([...firstFive, 'Song 5']);
    expect(forwards.other).toBeNull();
    expect(backwards).toEqual(forwards);
    // All six level: still six names, in title order.
    const level = timeBySong(
      six.map((each) => session(each.id, at(2026, 11, 25), 60)).reverse(),
      [...six].reverse(),
      'week',
      now,
    );
    expect(level.songs.map((song) => song.title)).toEqual([...firstFive, 'Song 5']);
    expect(level.other).toBeNull();
  });

  it('goes from five names to six to five and Other as the period takes in a sixth and a seventh song', () => {
    const seven = songs(7);
    const sessions = [
      ...seven.slice(0, 5).map((each, index) => session(each.id, at(2026, 11, 25), 600 - index)),
      // The sixth song three weeks ago, the seventh in the summer.
      session('l5', at(2026, 11, 5), 90),
      session('l6', at(2026, 7, 1), 30),
    ];
    const week = timeBySong(sessions, seven, 'week', now);
    expect(week.songs.map((song) => song.title)).toEqual(firstFive);
    expect(week.other).toBeNull();

    const month = timeBySong(sessions, seven, 'month', now);
    expect(month.songs.map((song) => song.title)).toEqual([...firstFive, 'Song 5']);
    expect(month.other).toBeNull();

    const all = timeBySong(sessions, seven, 'all', now);
    expect(all.songs.map((song) => song.title)).toEqual(firstFive);
    expect(all.other).toEqual({ songs: 2, seconds: 120 });
    for (const time of [week, month, all]) {
      expect(
        time.songs.reduce((total, song) => total + song.seconds, 0) + (time.other?.seconds ?? 0),
      ).toBe(time.totalSeconds);
    }
  });

  it('counts seven songs of which one has no time in the period as six, all named', () => {
    const seven = songs(7);
    const sessions = [
      ...seven.slice(0, 6).map((each, index) => session(each.id, at(2026, 11, 25), 600 - index)),
      session('l6', at(2026, 7, 1), 9000),
    ];
    const week = timeBySong(sessions, seven, 'week', now);
    expect(week.songs.map((song) => song.title)).toEqual([...firstFive, 'Song 5']);
    expect(week.other).toBeNull();
  });

  it('leaves a song with no time in the period out of the rows, out of Other and out of the total', () => {
    const six = songs(6);
    const sessions = [
      ...six.slice(0, 5).map((each) => session(each.id, at(2026, 11, 25), 120)),
      // The sixth song, and plenty of it, but a month ago.
      session('l5', at(2026, 10, 20), 9000),
    ];
    const week = timeBySong(sessions, six, 'week', now);
    expect(week.songs).toHaveLength(5);
    expect(week.other).toBeNull();
    expect(week.totalSeconds).toBe(600);
    // All time it leads, and all six are named: one song is never "Other".
    const all = timeBySong(sessions, six, 'all', now);
    expect(all.songs[0]).toMatchObject({ title: 'Song 5', seconds: 9000 });
    expect(all.songs).toHaveLength(6);
    expect(all.other).toBeNull();
  });

  it('counts songs past the fifth and sessions of unknown loops in one Other, naming only the songs', () => {
    const seven = songs(7);
    const time = timeBySong(
      [
        ...seven.map((each, index) => session(each.id, at(2026, 11, 25), (7 - index) * 60)),
        session('gone', at(2026, 11, 25), 30),
      ],
      seven,
      'week',
      now,
    );
    expect(time.other).toEqual({ songs: 2, seconds: 120 + 60 + 30 });
    expect(
      time.songs.reduce((total, song) => total + song.seconds, 0) + (time.other?.seconds ?? 0),
    ).toBe(time.totalSeconds);
  });

  it('starts the week and the month at midnight across the end of a year', () => {
    const january = at(2027, 1, 3, 9);
    const sessions = [
      session('verse', new Date(2026, 11, 28, 0, 0), 100),
      session('verse', new Date(2026, 11, 27, 23, 59), 1000),
      session('fill', new Date(2026, 11, 5, 0, 0), 10),
      session('fill', new Date(2026, 11, 4, 23, 59), 5000),
    ];
    const list = [loop('verse', 'x'), loop('fill', 'y')];
    expect(timeBySong(sessions, list, 'week', january)).toMatchObject({
      songs: [{ songId: 'x', seconds: 100 }],
      totalSeconds: 100,
    });
    expect(timeBySong(sessions, list, 'month', january)).toMatchObject({
      songs: [
        { songId: 'x', seconds: 1100 },
        { songId: 'y', seconds: 10 },
      ],
      totalSeconds: 1110,
    });
  });
});

describe('timeBySong, whole-song sessions (Unit 21)', () => {
  it('gives a whole song’s time to its song, a song with no loops included', () => {
    const time = timeBySong(
      [
        session('verse', at(2026, 11, 25), 300),
        songStatsSession(at(2026, 11, 26), { song_id: 'x', duration_seconds: 600 }),
        songStatsSession(at(2026, 11, 26), {
          song_id: 'q',
          song: { title: 'No loops yet' },
          duration_seconds: 120,
        }),
      ],
      [loop('verse', 'x', 'Song x')],
      'week',
      now,
    );
    expect(time.songs).toEqual([
      { songId: 'x', title: 'Song x', seconds: 900 },
      { songId: 'q', title: 'No loops yet', seconds: 120 },
    ]);
    expect(time.totalSeconds).toBe(1020);
  });

  it('names one just logged from a loop of its song, and puts it in Other with none', () => {
    const time = timeBySong(
      [
        songStatsSession(at(2026, 11, 26), { song_id: 'x', song: null, duration_seconds: 60 }),
        songStatsSession(at(2026, 11, 26), { song_id: 'gone', song: null, duration_seconds: 30 }),
      ],
      [loop('verse', 'x', 'Song x')],
      'week',
      now,
    );
    expect(time.songs).toEqual([{ songId: 'x', title: 'Song x', seconds: 60 }]);
    expect(time.other).toEqual({ songs: 0, seconds: 30 });
  });
});

describe('timeBySong, practice added by hand (Unit 22)', () => {
  const loops = [loop('verse', 'x')];

  it('is a row of its own, never in Other, and the rows add up to the total', () => {
    const time = timeBySong(
      [
        session('verse', at(2026, 11, 25), 300),
        session('gone', at(2026, 11, 25), 30),
        outsideStatsSession('2026-11-24', 20),
        outsideStatsSession('2026-11-26', 10),
        outsideStatsSession('2026-11-01', 60),
      ],
      loops,
      'week',
      now,
    );
    expect(time.outside).toEqual({ seconds: 1800 });
    expect(time.other).toEqual({ songs: 0, seconds: 30 });
    expect(time.songs).toEqual([{ songId: 'x', title: 'Song x', seconds: 300 }]);
    expect(time.totalSeconds).toBe(300 + 30 + 1800);
    expect(
      time.songs.reduce((total, song) => total + song.seconds, 0) +
        (time.other?.seconds ?? 0) +
        (time.outside?.seconds ?? 0),
    ).toBe(time.totalSeconds);
  });

  it('scales the bars to the longest named song, never to outside time', () => {
    const time = timeBySong(
      [session('verse', at(2026, 11, 25), 300), outsideStatsSession('2026-11-24', 60)],
      loops,
      'week',
      now,
    );
    expect(songBarScale(time)).toBe(300);
    expect(barShare(3600, songBarScale(time))).toBe(1);
  });

  it('is the scale when it is all there is', () => {
    const time = timeBySong([outsideStatsSession('2026-11-24', 60)], loops, 'week', now);
    expect(time.songs).toEqual([]);
    expect(songBarScale(time)).toBe(3600);
  });
});

describe('free practice in where the time went (Unit 23)', () => {
  const loops = [loop('verse', 'x'), loop('fill', 'y')];
  let nextFree = 0;
  const free = (date: Date, duration_seconds: number): FreeStatsSession => ({
    kind: 'free',
    id: `free-${(nextFree += 1)}`,
    started_at: date.toISOString(),
    duration_seconds,
    bpm: 120,
    beats_per_bar: 4,
    beat_unit: 4,
  });

  it('is a row of its own, never part of Other, and the parts add up to the total', () => {
    const time = timeBySong(
      [
        session('verse', at(2026, 11, 26), 300),
        free(at(2026, 11, 25), 200),
        free(at(2026, 11, 24), 100),
        // A loop not in the list: the one thing "Other" holds here.
        session('gone', at(2026, 11, 24), 50),
      ],
      loops,
      'week',
      now,
    );

    expect(time.free).toEqual({ seconds: 300 });
    expect(time.other).toEqual({ songs: 0, seconds: 50 });
    expect(time.songs.map((song) => [song.songId, song.seconds])).toEqual([['x', 300]]);
    const parts =
      time.songs.reduce((total, song) => total + song.seconds, 0) +
      (time.other?.seconds ?? 0) +
      (time.free?.seconds ?? 0);
    expect(parts).toBe(time.totalSeconds);
    expect(time.totalSeconds).toBe(650);
  });

  it('counts only the free practice of the period', () => {
    const time = timeBySong(
      [free(at(2026, 11, 26), 120), free(at(2026, 11, 1), 900)],
      loops,
      'week',
      now,
    );
    expect(time.free).toEqual({ seconds: 120 });
    expect(time.totalSeconds).toBe(120);
    expect(timeBySong([free(at(2026, 11, 1), 900)], loops, 'week', now).free).toBeNull();
  });

  it('does not take one of the five named rows from a song', () => {
    const many = Array.from({ length: 7 }, (_, index) => loop(`l${index}`, `s${index}`));
    const sessions: StatsSession[] = many.map((each, index) =>
      session(each.id, at(2026, 11, 25), (index + 1) * 60),
    );
    const time = timeBySong([...sessions, free(at(2026, 11, 25), 9000)], many, 'week', now);

    expect(time.songs).toHaveLength(5);
    expect(time.other).toEqual({ songs: 2, seconds: 60 + 120 });
    expect(time.free).toEqual({ seconds: 9000 });
  });

  it('with nothing but free practice, the bar is scaled to it', () => {
    const time = timeBySong([free(at(2026, 11, 26), 600)], loops, 'week', now);
    expect(time.songs).toEqual([]);
    expect(time.other).toBeNull();
    expect(songBarScale(time)).toBe(600);
  });

  it('scales the bars to the longest named row, a song or free practice, never Other', () => {
    const songs = [{ songId: 'x', title: 'Song x', seconds: 300 }];
    expect(
      songBarScale({
        songs,
        other: { songs: 3, seconds: 900 },
        free: null,
        outside: null,
        totalSeconds: 1200,
      }),
    ).toBe(300);
    expect(
      songBarScale({
        songs,
        other: null,
        free: { seconds: 500 },
        outside: null,
        totalSeconds: 800,
      }),
    ).toBe(500);
    expect(
      songBarScale({
        songs,
        other: null,
        free: { seconds: 100 },
        outside: null,
        totalSeconds: 400,
      }),
    ).toBe(300);
    expect(
      songBarScale({
        songs: [],
        other: { songs: 0, seconds: 40 },
        free: null,
        outside: null,
        totalSeconds: 40,
      }),
    ).toBe(40);
  });

  it('is drawn among the songs by its time, after a song with the same time, with Other last', () => {
    const x = { songId: 'x', title: 'Song x', seconds: 300 };
    const y = { songId: 'y', title: 'Song y', seconds: 100 };
    const other = { songs: 2, seconds: 9999 };
    const kinds = (free: number | null) =>
      timeRows({
        songs: [x, y],
        other,
        free: free === null ? null : { seconds: free },
        outside: null,
        totalSeconds: 0,
      }).map((row) => (row.kind === 'song' ? row.songId : row.kind));

    expect(kinds(500)).toEqual(['free', 'x', 'y', 'other']);
    expect(kinds(200)).toEqual(['x', 'free', 'y', 'other']);
    expect(kinds(300)).toEqual(['x', 'free', 'y', 'other']);
    expect(kinds(100)).toEqual(['x', 'y', 'free', 'other']);
    expect(kinds(50)).toEqual(['x', 'y', 'free', 'other']);
    expect(kinds(null)).toEqual(['x', 'y', 'other']);
  });

  describe('beside practice added by hand (Unit 22)', () => {
    it('each is a row of its own, neither in Other, and the four parts add up', () => {
      const time = timeBySong(
        [
          session('verse', at(2026, 11, 26), 300),
          free(at(2026, 11, 25), 200),
          outsideStatsSession('2026-11-24', 10),
          session('gone', at(2026, 11, 24), 50),
        ],
        loops,
        'week',
        now,
      );

      expect(time.free).toEqual({ seconds: 200 });
      expect(time.outside).toEqual({ seconds: 600 });
      expect(time.other).toEqual({ songs: 0, seconds: 50 });
      expect(time.songs.map((song) => [song.songId, song.seconds])).toEqual([['x', 300]]);
      expect(
        time.songs.reduce((total, song) => total + song.seconds, 0) +
          (time.free?.seconds ?? 0) +
          (time.other?.seconds ?? 0) +
          (time.outside?.seconds ?? 0),
      ).toBe(time.totalSeconds);
    });

    it('is drawn among the songs, with the muted rows after: Other, then Outside the app last', () => {
      const x = { songId: 'x', title: 'Song x', seconds: 300 };
      const rows = timeRows({
        songs: [x],
        other: { songs: 2, seconds: 9999 },
        free: { seconds: 100 },
        outside: { seconds: 99_999 },
        totalSeconds: 0,
      }).map((row) => (row.kind === 'song' ? row.songId : row.kind));
      expect(rows).toEqual(['x', 'free', 'other', 'outside']);
      // With no song and no Other, free practice still comes before what was added by hand.
      expect(
        timeRows({
          songs: [],
          other: null,
          free: { seconds: 1 },
          outside: { seconds: 600 },
          totalSeconds: 601,
        }).map((row) => row.kind),
      ).toEqual(['free', 'outside']);
    });

    it('is the bars’ scale when it is the longest named row, and outside time never is while it is there', () => {
      const songs = [{ songId: 'x', title: 'Song x', seconds: 300 }];
      const outside = { seconds: 3600 };
      expect(
        songBarScale({ songs, other: null, free: { seconds: 500 }, outside, totalSeconds: 0 }),
      ).toBe(500);
      expect(
        songBarScale({ songs, other: null, free: { seconds: 100 }, outside, totalSeconds: 0 }),
      ).toBe(300);
      // No song named: free practice is the app's own time and is the scale, not the hour added by hand.
      expect(
        songBarScale({ songs: [], other: null, free: { seconds: 120 }, outside, totalSeconds: 0 }),
      ).toBe(120);
      expect(barShare(outside.seconds, 120)).toBe(1);
      // Neither a song nor free practice: the larger of the two muted rows (Unit 22).
      expect(
        songBarScale({
          songs: [],
          other: { songs: 0, seconds: 40 },
          free: null,
          outside,
          totalSeconds: 0,
        }),
      ).toBe(3600);
    });
  });
});
