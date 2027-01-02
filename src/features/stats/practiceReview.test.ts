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

it('keeps an in-period song link when replay adds untitled sessions in either order', () => {
  const song = {
    kind: 'song',
    id: 'one',
    song_id: 'secret-id',
    source: 'tab',
    song: { title: 'Private title' },
    started_at: now.toISOString(),
    duration_seconds: 60,
    speed_ratio: 1,
  } as const;
  const replay = { ...song, id: 'two', song: null };
  const other = { ...replay, id: 'three', source: 'original' as const };
  for (const sessions of [
    [song, replay, other],
    [other, replay, song],
  ]) {
    const review = practiceReview({ sessions, loops: [] }, [], 'week', now);
    expect(review.missingTarget).toBe(false);
    expect(review.rows).toHaveLength(2);
    for (const row of review.rows)
      expect(row).toMatchObject({ name: 'Private title', to: '/songs/secret-id' });
    expect(new Set(review.rows.map((row) => row.key)).size).toBe(2);
    expect(summaryText(review, false)).not.toMatch(/secret-id|Private title/);
    expect(summaryText(review, true)).toContain('Private title · Song tab · 2 min');
  }
  const sessions = [replay, { ...song, started_at: new Date(2026, 0, 1).toISOString() }];
  const missing = practiceReview({ sessions, loops: [] }, [], 'week', now);
  expect(missing.missingTarget).toBe(true);
  expect(missing.rows[0]?.to).toBeUndefined();
  expect(summaryText(missing, true)).not.toContain('Private title');
});

it('keeps setup keys across a replay that changes time and tempo', () => {
  const sessions = [free(0, 82), free(1, 95, { beats_per_bar: 3 }), free(2, 100, { groove: 'a' })];
  const keys = (rows: FreeStatsSession[]) =>
    practiceReview({ sessions: rows, loops: [] }, names, 'week', now).rows.map((row) => row.key);
  expect(new Set(keys(sessions)).size).toBe(3);
  expect(keys([...sessions, free(2, 99)])).toEqual(keys(sessions));
});

it('qualifies daily tempos and setup time in both preview modes', () => {
  const review = practiceReview({ sessions: [free(1, 90)], loops: [] }, names, 'week', now);
  for (const include of [true, false])
    expect(summaryText(review, include)).toContain(
      'Setup totals and daily tempos use the full saved session duration, even if settings changed during play.',
    );
});

it('says drills (Unit 33) as their own source, so every minute is in the breakdown and no drill is named', () => {
  const sessions = [
    free(1, 100),
    free(2, 80, { practice_id: null, drill: 'flam-tap', duration_seconds: 600 }),
    free(2, 90, { practice_id: null, drill: 'a-drill-from-later', duration_seconds: 300 }),
    free(2, 120, { practice_id: null, drill: null, duration_seconds: 120 }),
  ];
  const review = practiceReview({ sessions, loops: [] }, names, 'week', now);
  const text = summaryText(review, true);
  expect(text).toContain('2 days practised · 25 min');
  expect(text).toContain('Free practice on drills · 15 min');
  expect(text).toContain('Free practice with click · 10 min');
  // Only the named practice has a tempo row, without the drills' time in it.
  expect(text).toMatch(/Private singles.*8 min.*100 BPM/);
  expect(text).not.toMatch(/flam|later/i);
});
