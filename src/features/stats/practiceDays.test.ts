import { describe, expect, it } from 'vitest';
import { practiceDays, practiceTempos } from './practiceDays';
import { songBarScale, timeBySong, timeRows } from './songTime';
import type { FreeStatsSession } from './totals';

const now = new Date(2027, 0, 12, 12);
const practices = [
  { id: 'a', name: 'Singles' },
  { id: 'b', name: 'Doubles' },
  { id: 'c', name: 'Unused' },
];

function free(
  id: string,
  practice_id: string | null,
  day: number,
  bpm: number,
  duration_seconds: number,
  hour = 12,
): FreeStatsSession {
  return {
    id,
    kind: 'free',
    practice_id,
    started_at: new Date(2027, 0, day, hour).toISOString(),
    bpm,
    duration_seconds,
    beats_per_bar: 4,
    beat_unit: 4,
  };
}
describe('working tempo by day', () => {
  it('uses whole BPM, combines visits, takes the lower on ties and orders by local date even after late sync', () => {
    const rows = [
      free('1', 'a', 3, 105, 90, 0),
      free('2', 'a', 2, 106, 80, 23),
      free('3', 'a', 3, 106, 100),
      free('4', 'a', 2, 105, 60),
      free('5', 'a', 3, 105, 10),
    ];
    expect(practiceDays(rows)).toEqual([
      { day: '2027-01-02', bpm: 106, seconds: 140 },
      { day: '2027-01-03', bpm: 105, seconds: 200 },
    ]);
    expect(practiceDays([...rows].reverse())).toEqual(practiceDays(rows));
  });
  it('has no tempo without time played', () => {
    expect(practiceDays([free('1', 'a', 3, 160, 0)])).toEqual([]);
  });
  it('keeps practices separate, showing latest first, using the working BPM instead of the last dial', () => {
    const working = { ...free('1', 'a', 1, 120, 540), last_click_bpm: 130 };
    const sessions = [
      free('2', 'a', 4, 100, 60),
      free('3', 'b', 5, 153, 100),
      free('4', null, 6, 145, 80),
      working,
      free('5', 'gone', 8, 200, 180),
    ];
    const rows = practiceTempos(sessions, practices);
    expect(rows.map((row) => [row.name, row.seconds, row.days.map((d) => d.bpm)])).toEqual([
      ['Doubles', 100, [153]],
      ['Singles', 600, [120, 100]],
    ]);
  });
});
it('ranks named practices individually, keeps deleted and unnamed time together, and respects the range', () => {
  const sessions = [
    free('1', 'a', 11, 140, 600),
    free('2', 'a', 12, 120, 60),
    free('3', 'b', 3, 110, 6000),
    free('4', 'b', 9, 120, 90),
    free('5', null, 10, 150, 90),
    free('6', 'gone', 10, 150, 30),
    free('7', 'c', 10, 160, 0),
  ];
  const totals = timeBySong(sessions, [], 'week', now, undefined, practices);
  expect(songBarScale(totals)).toBe(660);
  expect(timeRows(totals)).toEqual([
    { kind: 'practice', id: 'a', name: 'Singles', seconds: 660 },
    { kind: 'free', seconds: 120 },
    { kind: 'practice', id: 'b', name: 'Doubles', seconds: 90 },
  ]);
  expect(totals.totalSeconds).toBe(870);
  expect(timeRows(timeBySong(sessions, [], 'week', now, undefined, []))).toEqual([
    { kind: 'free', seconds: 870 },
  ]);
});
