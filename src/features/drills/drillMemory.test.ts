import { describe, expect, it } from 'vitest';
import { freeStatsSession } from '@/test/freeStatsSession';
import { outsideStatsSession } from '@/test/outsideStatsSession';
import { songStatsSession } from '@/test/songStatsSession';
import {
  drillLines,
  drillMemories,
  drillMemoryBefore,
  LATELY_COUNT,
  lastLine,
  lastTimeLine,
  reopensAtBpm,
  latelyDrillKeys,
  startedLine,
  withUnsent,
} from './drillMemory';

/** Sunday 20 December 2026, the evening, in the machine's own zone. */
const NOW = new Date(2026, 11, 20, 20);
const at = (daysAgo: number, hour = 18, minute = 0) =>
  new Date(2026, 11, 20 - daysAgo, hour, minute);

const on = (drill: string | null, date: Date, bpm: number, seconds = 600) =>
  freeStatsSession(date, { drill, bpm, duration_seconds: seconds });

const memoryOf = (key: string, sessions: Parameters<typeof drillMemories>[0]) => {
  const memory = drillMemories(sessions).get(key);
  if (!memory) throw new Error(`nothing remembered of ${key}`);
  return memory;
};

describe('drillMemories', () => {
  it('keeps the last session of each drill: its BPM, its length and when', () => {
    const sessions = [
      on('flam-tap', at(4), 60),
      on('single-paradiddle', at(3), 88, 720),
      on('single-paradiddle', at(5), 80),
    ];
    expect(memoryOf('single-paradiddle', sessions).last).toEqual({
      startedAt: at(3).toISOString(),
      seconds: 720,
      bpm: 88,
      endedAtBpm: null,
    });
    expect(memoryOf('flam-tap', sessions).last.bpm).toBe(60);
  });

  it('of two sessions in the same instant, the later in the list is the last', () => {
    const sessions = [on('flam-tap', at(1), 60), on('flam-tap', at(1), 66)];
    expect(memoryOf('flam-tap', sessions).last.bpm).toBe(66);
  });

  it('knows nothing of the metronome alone, of a row cached before drills, or of any other practice', () => {
    const cached = freeStatsSession(at(0));
    expect(cached).not.toHaveProperty('drill');
    expect(
      drillMemories([
        cached,
        on(null, at(1), 100),
        songStatsSession(at(1)),
        outsideStatsSession('2026-12-19', 20),
        { started_at: at(2).toISOString() },
      ]).size,
    ).toBe(0);
    expect(drillMemories(undefined).size).toBe(0);
  });

  it('says where it was begun only from the second practice day', () => {
    const today = [on('flam-tap', at(0, 9), 60), on('flam-tap', at(0, 18), 72)];
    expect(memoryOf('flam-tap', today).startedAtBpm).toBeNull();
    const twoDays = [...today, on('flam-tap', at(6), 54)];
    expect(memoryOf('flam-tap', twoDays)).toMatchObject({ startedAtBpm: 54, last: { bpm: 72 } });
  });

  it('begun at the BPM most of the first day was played at, not the first or the last tried', () => {
    const first = [
      on('flam-tap', at(6, 18, 0), 50, 60),
      on('flam-tap', at(6, 18, 5), 60, 200),
      on('flam-tap', at(6, 18, 10), 90, 250),
      on('flam-tap', at(6, 18, 20), 60, 200),
    ];
    expect(memoryOf('flam-tap', [...first, on('flam-tap', at(0), 80)]).startedAtBpm).toBe(60);
  });

  it('of two BPMs with as long on the first day, the one played later', () => {
    const sessions = [
      on('flam-tap', at(6, 18, 0), 70, 300),
      on('flam-tap', at(6, 18, 10), 60, 300),
      on('flam-tap', at(0), 80),
    ];
    expect(memoryOf('flam-tap', sessions).startedAtBpm).toBe(60);
  });
});

describe('drillMemoryBefore', () => {
  const opened = at(0, 19);
  const sessions = [
    on('flam-tap', at(6), 54),
    on('flam-tap', at(2), 60),
    on('drag', at(1), 90),
    // Logged by the screen itself since it was opened.
    on('flam-tap', at(0, 19, 5), 100, 60),
  ];

  it('is the sitting before this one: the screen’s own sessions are left out', () => {
    const memory = drillMemoryBefore(sessions, 'flam-tap', opened);
    expect(memory).toMatchObject({ last: { bpm: 60 }, startedAtBpm: 54 });
  });

  it('is nothing for a drill first practised now, never practised, or with nothing read', () => {
    const first = [on('flam-tap', at(0, 19, 5), 100)];
    expect(drillMemoryBefore(first, 'flam-tap', opened)).toBeNull();
    expect(drillMemoryBefore(sessions, 'cheese', opened)).toBeNull();
    expect(drillMemoryBefore(undefined, 'flam-tap', opened)).toBeNull();
  });
});

describe('latelyDrillKeys', () => {
  it('is the drills practised last, the latest first, each once', () => {
    const memories = drillMemories([
      on('flam-tap', at(3), 60),
      on('drag', at(1), 60),
      on('flam-tap', at(0), 62),
      on('five-stroke-roll', at(2), 80),
    ]);
    expect(latelyDrillKeys(memories, () => true)).toEqual(['flam-tap', 'drag', 'five-stroke-roll']);
  });

  it('leaves out a key the app no longer has, and lists five at most', () => {
    expect(LATELY_COUNT).toBe(5);
    const memories = drillMemories(
      Array.from({ length: 8 }, (_, day) => on(`drill-${day}`, at(day), 60)),
    );
    expect(latelyDrillKeys(memories, (key) => key !== 'drill-1')).toEqual([
      'drill-0',
      'drill-2',
      'drill-3',
      'drill-4',
      'drill-5',
    ]);
  });
});

describe('what is said of it', () => {
  it.each([
    [0, 'Today'],
    [1, 'Yesterday'],
    [3, '3 days ago'],
    [30, 'Nov 20'],
  ])('%i days on', (daysAgo, when) => {
    const memory = memoryOf('flam-tap', [on('flam-tap', at(daysAgo), 92, 720)]);
    expect(lastLine(memory, NOW)).toBe(`Last: 92 BPM · ${when}`);
    expect(lastTimeLine(memory, NOW)).toBe(`Last time: 92 BPM · 12 min · ${when}`);
  });

  it('where it was begun is said as a tempo and nothing more, up or down', () => {
    const memory = memoryOf('flam-tap', [on('flam-tap', at(9), 90), on('flam-tap', at(0), 70)]);
    expect(startedLine(memory)).toBe('Started at 90 BPM');
    expect(startedLine(memoryOf('flam-tap', [on('flam-tap', at(0), 70)]))).toBeNull();
  });
});

describe('where a drill opens', () => {
  it.each([
    ['the last BPM that sounded in its last session', 92, 130, 130],
    ['the BPM most of it was played at, for a session from before that was kept', 92, null, 92],
    ['the slowest the click goes, for a row under it', 12, null, 30],
  ])('at %s', (_, bpm, endedAtBpm, opensAt) => {
    const last = { startedAt: '2026-12-28T10:00:00Z', seconds: 600, bpm, endedAtBpm };
    expect(reopensAtBpm({ last, startedAtBpm: 60 }, 70)).toBe(opensAt);
  });

  it('at its own starting BPM when never practised', () => {
    expect(reopensAtBpm(null, 70)).toBe(70);
  });

  it('where the latest session ended, and every line still says the BPM most of it was played at', () => {
    const ended = (bpm: number) => ({
      last_click_bpm: bpm,
      last_click_beats_per_bar: 4,
      last_click_beat_unit: 4,
    });
    const memory = memoryOf('flam-tap', [
      { ...on('flam-tap', at(0), 100), ...ended(130) },
      { ...on('flam-tap', at(3), 90), ...ended(60) },
    ]);
    expect(reopensAtBpm(memory, 70)).toBe(130);
    expect(lastTimeLine(memory, NOW)).toMatch(/^Last time: 100 BPM/);
    expect(lastLine(memory, NOW)).toMatch(/^Last: 100 BPM/);
    // Two of the three fields say nothing, as for a named practice.
    const partial = { ...on('flam-tap', at(0), 100), last_click_bpm: 130 };
    expect(reopensAtBpm(memoryOf('flam-tap', [partial]), 70)).toBe(100);
  });
});

describe('drillLines', () => {
  const openedAt = at(0, 17);
  const lines = (sessions: Parameters<typeof drillLines>[0]) =>
    drillLines(sessions, 'flam', { openedAt, now: NOW });

  it('says nothing before the sessions are read, and that there are none once they are', () => {
    expect(lines(undefined)).toEqual({ last: null, today: null });
    expect(lines([on('drag', at(1), 80), on(null, at(0), 120)])).toEqual({
      last: 'No practice logged yet',
      today: null,
    });
  });

  it('adds up today’s sessions on this drill alone, the ones before this visit too', () => {
    const visit = on('flam', at(0, 18), 60, 100);
    expect(lines([visit]).last).toBe('Today: 1 min on this drill');
    expect(
      lines([
        on('flam', at(3), 55, 600),
        on('flam', at(0, 9), 58, 300),
        visit,
        on('drag', at(0, 18), 60, 3000),
      ]),
    ).toEqual({
      last: 'Last time: 58 BPM · 5 min · Today',
      today: 'Today: 6 min · Started at 55 BPM',
    });
  });

  it('leaves yesterday out of today, a minute before midnight', () => {
    expect(lines([on('flam', at(1, 23, 59), 60)])).toEqual({
      last: 'Last time: 60 BPM · 10 min · Yesterday',
      today: null,
    });
  });
});

it('a session still to be sent is remembered too, once', () => {
  const sent = { ...on('flam-tap', at(2), 60), id: 'sent' };
  const unsent = { ...on('flam-tap', at(1), 72), id: 'unsent' };
  const bpm = (rows: ReturnType<typeof withUnsent>) =>
    reopensAtBpm(drillMemoryBefore(rows, 'flam-tap', NOW), 50);
  expect(withUnsent([sent], [])).toEqual([sent]);
  expect(withUnsent([sent, unsent], [unsent])).toHaveLength(2);
  expect(bpm(withUnsent([sent], [unsent]))).toBe(72);
  // Nothing read yet, offline: what the device holds is still the last time.
  expect(bpm(withUnsent(undefined, [unsent]))).toBe(72);
  expect(withUnsent(undefined, [])).toBeUndefined();
});
