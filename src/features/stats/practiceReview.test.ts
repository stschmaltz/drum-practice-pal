import { practiceReview, summaryText } from './practiceReview';
import type { FreeStatsSession, StatsSession } from './totals';

it('copies only time and source facts for outside work and parts of a song', () => {
  const started_at = new Date(2026, 2, 2).toISOString();
  const song = {
    kind: 'song' as const,
    song_id: 'secret-id',
    song: { title: 'Secret title' },
    started_at,
    speed_ratio: 0.9,
    duration_seconds: 60,
  };
  const sessions: StatsSession[] = [
    {
      kind: 'outside',
      id: 'secret-note',
      practised_on: '2026-03-02',
      created_at: started_at,
      note: 'Private note',
      duration_seconds: 240,
    },
    { ...song, id: 'original-id', source: 'original' as const },
    { ...song, id: 'tab-id', source: 'tab' as const },
  ];
  const review = practiceReview({ sessions, loops: [] }, [], 'week', new Date(2026, 2, 2));
  const expected = [
    'Practice · 2026-02-24 to 2026-03-02',
    'Offline',
    '1 day practised · 6 min',
    'Outside the app · 4 min',
    'Original · 1 min',
    'Song tab · 1 min',
    'Song 1 · Original · 1 min',
    'Song 1 · Song tab · 1 min',
  ].join('\n');
  expect(summaryText(review, false, 'Offline')).toBe(expected);
  expect(summaryText(review, true, 'Offline')).toBe(
    expected.replaceAll('Song 1 ·', 'Song 1 · Secret title ·'),
  );
});
const now = new Date(2026, 2, 2);
const free = (
  day: number,
  bpm: number,
  extra: Partial<FreeStatsSession> = {},
): FreeStatsSession => ({
  kind: 'free',
  id: 'row-' + day,
  practice_id: 'personal',
  bpm,
  beats_per_bar: 4,
  beat_unit: 4,
  started_at: new Date(2026, 2, day).toISOString(),
  duration_seconds: 480,
  ...extra,
});
const names = [{ id: 'personal', name: 'Private singles' }];

it('keeps first and last working tempos within one meter and source across a month boundary', () => {
  const sessions = [
    free(0, 100),
    free(0, 180, { duration_seconds: 10 }),
    free(2, 90),
    free(2, 120, { beats_per_bar: 3 }),
    free(2, 115, { groove: 'old-key' }),
    free(-5, 88),
  ];
  const report = practiceReview({ sessions, loops: [] }, names, 'week', now);
  const preview = summaryText(report, false);
  expect(preview).toContain('2026-02-24');
  expect(preview).toContain('32 min');
  expect(preview).toContain('100 → 90 BPM');
  expect(preview).toContain('3/4');
  expect(preview).toContain('Backing 1');
  expect(preview).not.toMatch(/personal|Private|180|88|old-key/);
  expect(summaryText(report, true)).toContain('Private singles');
  expect(
    summaryText(practiceReview({ sessions, loops: [] }, names, 'month', now), false),
  ).toContain('88 → 90 BPM');
});
it('counts deleted and anonymous time without attributing a tempo or exporting private data', () => {
  const sessions = [free(1, 90, { practice_id: null }), free(2, 80)];
  const data = { sessions, loops: [] };
  const preview = summaryText(practiceReview(data, [], 'week', now), true);
  expect(preview).toContain('16 min');
  expect(preview).not.toMatch(/personal|BPM/);
  expect(
    summaryText(
      practiceReview(data, [{ id: 'personal', name: 'https://example.org' }], 'week', now),
      true,
    ),
  ).not.toContain('example');
});

it('never compares two backings for the same exercise and meter', () => {
  const sessions = [
    free(0, 80, { groove: 'a' }),
    free(1, 95, { groove: 'b' }),
    free(2, 84, { groove: 'a' }),
  ];
  const review = practiceReview({ sessions, loops: [] }, names, 'week', now);
  const preview = summaryText(review, false);
  expect(preview).toContain('Exercise 1 · Backing 1 · 4/4 · 16 min · 80 → 84 BPM');
  expect(preview).toContain('Exercise 1 · Backing 2 · 4/4 · 8 min · 95 BPM');
});
