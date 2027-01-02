// @vitest-environment node
// The seed's free practice sessions (Unit 23). The seed can't run in `npm run check`
// (it needs the local stack), so what it would write is checked here against the
// app's own limits and the page's meters, as recordings/seedData.test.ts does for links.
import { seedFreeSessionRows, seedUsers } from '../../../scripts/seed-data';
import { drillOf } from '@/features/drills/catalogue';
import { drillMemories } from '@/features/drills/drillMemory';
import { FREE_SESSION_INSERT_FIELDS } from '@/features/practice/freeSessions';
import {
  FREE_BEAT_UNITS,
  FREE_BEATS_PER_BAR_MAX,
  FREE_BPM_MAX,
  FREE_BPM_MIN,
  SESSION_MAX_DURATION_SECONDS,
} from '@/lib/schema';
import { offeredMeter } from './clickScore';
import { practiceRows } from './freePractices';
import { lastFreeSetting } from './freeSetting';

const USER = '11111111-1111-4111-8111-111111111111';
const NOW = Date.parse('2026-12-06T18:00:00.000Z');
const demo = seedUsers.find((user) => user.email === 'demo@drumpal.test')!;
const everyFree = seedUsers.flatMap((user) =>
  (user.freeSessions ?? []).map((session) => ({ email: user.email, session })),
);

describe('the seed’s free practice', () => {
  it('gives the demo user free sessions, so Stats and the Free practice page have some to show', () => {
    expect(demo.freeSessions?.length).toBeGreaterThan(0);
    expect(everyFree.length).toBeGreaterThan(0);
  });

  it.each(everyFree)('$email, $session.daysAgo days ago: a row the table takes', ({ session }) => {
    const [row] = seedFreeSessionRows(USER, [session], NOW);
    expect(row!.bpm).toBeGreaterThanOrEqual(FREE_BPM_MIN);
    expect(row!.bpm).toBeLessThanOrEqual(FREE_BPM_MAX);
    expect(Number.isInteger(row!.bpm)).toBe(true);
    expect(row!.beats_per_bar).toBeGreaterThanOrEqual(1);
    expect(row!.beats_per_bar).toBeLessThanOrEqual(FREE_BEATS_PER_BAR_MAX);
    expect(FREE_BEAT_UNITS as readonly number[]).toContain(row!.beat_unit);
    expect(row!.duration_seconds).toBeGreaterThan(0);
    expect(row!.duration_seconds).toBeLessThanOrEqual(SESSION_MAX_DURATION_SECONDS);
    // Never ahead of the clock, which the insert trigger refuses past a day.
    expect(Date.parse(row!.started_at)).toBeLessThanOrEqual(NOW);
    // A meter the page offers: it is where the page opens.
    expect(
      offeredMeter({ beatsPerBar: row!.beats_per_bar, beatUnit: row!.beat_unit }),
    ).not.toBeNull();
  });

  it('gives the other player two names, with a repeat at a different tempo and a distinct ending', () => {
    const practices = seedUsers.find((user) => user.email === 'other@drumpal.test')!.freePractices!;
    expect(practices.map((practice) => practice.name)).toEqual(['Double strokes', 'Paradiddles']);
    const rows = seedFreeSessionRows(USER, practices[0]!.sessions, NOW, 'double-strokes');
    expect(rows).toMatchObject([
      { practice_id: 'double-strokes', bpm: 90, last_click_bpm: 90 },
      {
        practice_id: 'double-strokes',
        bpm: 100,
        last_click_bpm: 104,
        last_click_beats_per_bar: 4,
        last_click_beat_unit: 4,
      },
    ]);
    expect(Date.parse(rows[1]!.started_at)).toBeGreaterThan(Date.parse(rows[0]!.started_at));
  });

  it('sends the columns the app may insert, less the id the table makes', () => {
    const rows = seedFreeSessionRows(USER, demo.freeSessions!, NOW);
    expect(rows).toHaveLength(demo.freeSessions!.length);
    for (const row of rows) {
      expect(Object.keys(row).sort()).toEqual(
        [
          ...FREE_SESSION_INSERT_FIELDS.filter((field) => field !== 'id'),
          ...(row.drill ? ['drill'] : []),
        ].sort(),
      );
      expect(row.user_id).toBe(USER);
    }
    expect(seedFreeSessionRows(USER, [], NOW)).toEqual([]);
  });

  it('builds each row from its session: days ago by the seed’s clock, minutes as seconds', () => {
    expect(
      seedFreeSessionRows(
        USER,
        [{ daysAgo: 2, minutes: 7, bpm: 104, beatsPerBar: 6, beatUnit: 8 }],
        NOW,
      ),
    ).toEqual([
      {
        user_id: USER,
        started_at: '2026-12-04T18:00:00.000Z',
        duration_seconds: 420,
        bpm: 104,
        beats_per_bar: 6,
        beat_unit: 8,
      },
    ]);
  });

  // tests/e2e/stats.spec.ts counts the seed user's practice days and streaks, and names
  // their longest session (Multi Track played through): free practice must move neither.
  it('falls only on days the user also practised a song, each shorter than the longest session', () => {
    const songDays = new Set<number>();
    let longestMinutes = 0;
    for (const song of demo.songs) {
      for (const session of [
        ...(song.songSessions ?? []),
        ...song.loops.flatMap((loop) => loop.sessions ?? []),
      ]) {
        songDays.add(session.daysAgo);
        longestMinutes = Math.max(longestMinutes, session.minutes);
      }
    }
    for (const session of demo.freeSessions!) {
      // The same number of days ago is the same instant, so the same local day wherever it runs.
      expect(songDays.has(session.daysAgo), `day ${session.daysAgo}`).toBe(true);
      expect(session.minutes).toBeLessThan(longestMinutes);
    }
  });

  it('has drills the app has, one of them over more than a day (Unit 33)', () => {
    const drills = demo.freeSessions!.flatMap((session) => session.drill ?? []);
    expect(new Set(drills).size).toBeGreaterThan(1);
    for (const key of drills) {
      expect(drillOf(key), key).not.toBeNull();
    }
    for (const session of demo.freeSessions!) {
      // Played in the drill's own meter, as its screen logs it.
      const drill = session.drill && drillOf(session.drill);
      if (drill) {
        expect([session.beatsPerBar, session.beatUnit]).toEqual([drill.beatsPerBar, 4]);
      }
    }
    const rows = seedFreeSessionRows(USER, demo.freeSessions!, NOW).map((row) => ({
      ...row,
      kind: 'free' as const,
      id: row.started_at,
    }));
    expect(drillMemories(rows).get('single-paradiddle')).toMatchObject({
      last: { bpm: 84 },
      startedAtBpm: 70,
    });
  });

  it('leaves the Free practice page opening somewhere other than its default', () => {
    const rows = seedFreeSessionRows(USER, demo.freeSessions!, NOW).map((row) => ({
      ...row,
      kind: 'free' as const,
      id: row.started_at,
    }));
    // The drills after it in the list are not the page's.
    expect(lastFreeSetting(practiceRows(rows, []))).toEqual({
      bpm: 96,
      meter: { beatsPerBar: 6, beatUnit: 8 },
    });
  });
});
