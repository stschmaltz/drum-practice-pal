import type { SessionRecord } from '@/features/practice/sessionTracker';
import type { OutboxEntry } from './offlineDb';
import { countUnsent, UNSENT_UNKNOWN_LINE, unsentLines } from './unsentSummary';

const record = (id: string): SessionRecord => ({
  id,
  loopId: 'loop-1',
  startedAt: '2026-11-23T18:00:00.000Z',
  durationSeconds: 45,
  speedRatio: 0.8,
  repeats: 3,
});

const session = (id: string): OutboxEntry => ({
  kind: 'session',
  id,
  userId: 'u1',
  queuedAt: 1,
  record: record(id),
});

const loopEdit = (
  id: string,
  loopId: string,
  changes: Extract<OutboxEntry, { kind: 'loopEdit' }>['changes'],
): OutboxEntry => ({
  kind: 'loopEdit',
  id,
  userId: 'u1',
  queuedAt: 1,
  songId: 'song-1',
  loopId,
  changes,
});

const played = (id: string, songId: string): OutboxEntry => ({
  kind: 'songPlayed',
  id,
  userId: 'u1',
  queuedAt: 1,
  songId,
  playedAt: '2026-11-23T18:00:00.000Z',
});

const routineDay = (routineId: string, date: number): OutboxEntry => ({
  kind: 'routineDay',
  id: `${routineId}:${date}`,
  userId: 'u1',
  queuedAt: 1,
  routineId,
  day: `2027-01-0${date}`,
});

describe('countUnsent', () => {
  it('counts nothing for an empty outbox', () => {
    expect(countUnsent([])).toEqual({
      sessions: 0,
      loopSpeeds: 0,
      loopsFinished: 0,
      loopsReopened: 0,
      otherLoopChanges: 0,
      songsPlayed: 0,
      routineDays: 0,
      unknown: 0,
    });
  });

  it('counts each day a routine was played', () => {
    expect(countUnsent([routineDay('a', 1), routineDay('a', 2), routineDay('b', 2)])).toEqual({
      ...countUnsent([]),
      routineDays: 3,
    });
  });

  it('counts each practice session', () => {
    expect(countUnsent([session('a'), session('b'), session('c')]).sessions).toBe(3);
  });

  it('counts a whole song’s session (Unit 21) and free practice’s (Unit 23) like a loop’s: each is practice that would be lost', () => {
    const entries: OutboxEntry[] = [
      session('a-loop'),
      {
        kind: 'session',
        id: 'a-song',
        userId: 'u1',
        queuedAt: 1,
        record: {
          kind: 'song',
          id: 'a-song',
          songId: 'song-1',
          source: 'tab',
          startedAt: '2026-11-23T18:00:00.000Z',
          durationSeconds: 300,
          speedRatio: 1,
        },
      },
      {
        kind: 'session',
        id: 'free',
        userId: 'u1',
        queuedAt: 1,
        record: {
          kind: 'free',
          id: 'free',
          startedAt: '2026-11-23T18:00:00.000Z',
          durationSeconds: 600,
          bpm: 96,
          beatsPerBar: 6,
          beatUnit: 8,
        },
      },
    ];

    expect(countUnsent(entries)).toMatchObject({ sessions: 3, loopSpeeds: 0, songsPlayed: 0 });
    expect(unsentLines(countUnsent(entries), false)).toEqual(['3 practice sessions']);
    // Practice being added by hand (Unit 22) has no entry: it is the save in progress.
    expect(unsentLines(countUnsent(entries), true)).toEqual([
      '3 practice sessions',
      'A save that is still in progress',
    ]);
  });

  it('counts a loop once however many of its speeds are waiting, since only the last would have stayed', () => {
    const counts = countUnsent([
      loopEdit('e1', 'verse', { speed_ratio: 0.7 }),
      loopEdit('e2', 'verse', { speed_ratio: 0.75 }),
      loopEdit('e3', 'chorus', { speed_ratio: 0.9 }),
    ]);
    expect(counts.loopSpeeds).toBe(2);
    expect(counts).toMatchObject({ loopsFinished: 0, loopsReopened: 0 });
  });

  it('counts finished and reopened marks by loop, apart from speeds', () => {
    const counts = countUnsent([
      loopEdit('e1', 'verse', { status: 'finished' }),
      loopEdit('e2', 'chorus', { status: 'active' }),
      loopEdit('e3', 'fill', { status: 'finished' }),
      loopEdit('e4', 'verse', { speed_ratio: 1 }),
    ]);
    expect(counts).toMatchObject({ loopsFinished: 2, loopsReopened: 1, loopSpeeds: 1 });
  });

  // QA fix round 1: the line says which it was, so a loop marked twice is the later mark.
  it('counts a loop finished and then reopened once, as what it was last, in whatever order the outbox is read', () => {
    const finished = { ...loopEdit('e1', 'verse', { status: 'finished' }), queuedAt: 10 };
    const reopened = { ...loopEdit('e2', 'verse', { status: 'active' }), queuedAt: 20 };
    for (const entries of [
      [finished, reopened],
      [reopened, finished],
    ]) {
      expect(countUnsent(entries)).toMatchObject({ loopsFinished: 0, loopsReopened: 1 });
    }
    const again = { ...loopEdit('e3', 'verse', { status: 'finished' }), queuedAt: 30 };
    expect(countUnsent([again, reopened, finished])).toMatchObject({
      loopsFinished: 1,
      loopsReopened: 0,
    });
  });

  it('counts an edit of one entry that set both under both', () => {
    const counts = countUnsent([loopEdit('e1', 'verse', { speed_ratio: 1, status: 'finished' })]);
    expect(counts).toMatchObject({
      loopSpeeds: 1,
      loopsFinished: 1,
      loopsReopened: 0,
      otherLoopChanges: 0,
    });
  });

  it('counts any other loop change by loop', () => {
    const counts = countUnsent([
      loopEdit('e1', 'verse', { name: 'Verse 2' }),
      loopEdit('e2', 'verse', { start_bar: 3 }),
    ]);
    expect(counts).toMatchObject({
      loopSpeeds: 0,
      loopsFinished: 0,
      loopsReopened: 0,
      otherLoopChanges: 1,
    });
  });

  it('counts a song once however often its recording was opened', () => {
    const counts = countUnsent([
      played('p1', 'song-1'),
      played('p2', 'song-1'),
      played('p3', 's2'),
    ]);
    expect(counts.songsPlayed).toBe(2);
  });
});

describe('a kind of write only a newer build knows', () => {
  const unknown = { kind: 'fromTheFuture', id: 'x', userId: 'u1', queuedAt: 1 };
  const entries = [session('a'), unknown as unknown as OutboxEntry];

  it('is said to be waiting, without a name, and breaks nothing', () => {
    expect(unsentLines(countUnsent(entries), false)).toEqual([
      '1 practice session',
      UNSENT_UNKNOWN_LINE,
    ]);
  });
});

describe('unsentLines', () => {
  const none = countUnsent([]);

  it('says one of each in the singular', () => {
    const counts = countUnsent([
      session('a'),
      loopEdit('e1', 'verse', { speed_ratio: 0.7 }),
      loopEdit('e2', 'chorus', { status: 'finished' }),
      loopEdit('e4', 'bridge', { status: 'active' }),
      loopEdit('e3', 'fill', { name: 'Fill' }),
      played('p1', 'song-1'),
      routineDay('a', 1),
    ]);
    expect(unsentLines(counts, true)).toEqual([
      '1 practice session',
      'The new speed of 1 loop',
      '1 loop marked finished',
      '1 loop reopened',
      '1 other change to a loop',
      'The last-played time of 1 song',
      '1 day you played a routine',
      'A save that is still in progress',
    ]);
  });

  it('says several of each in the plural, with the count', () => {
    const counts = {
      sessions: 3,
      loopSpeeds: 2,
      loopsFinished: 4,
      loopsReopened: 7,
      otherLoopChanges: 5,
      songsPlayed: 6,
      routineDays: 8,
      unknown: 0,
    };
    expect(unsentLines(counts, false)).toEqual([
      '3 practice sessions',
      'The new speeds of 2 loops',
      '4 loops marked finished',
      '7 loops reopened',
      '5 other changes to loops',
      'The last-played time of 6 songs',
      '8 days you played a routine',
    ]);
  });

  it('leaves out what there is none of', () => {
    expect(unsentLines({ ...none, sessions: 2 }, false)).toEqual(['2 practice sessions']);
  });

  it('says a save is in progress when that is all there is', () => {
    expect(unsentLines(none, true)).toEqual(['A save that is still in progress']);
  });

  it('says so without a count when the outbox could not be read', () => {
    expect(unsentLines(null, false)).toEqual([UNSENT_UNKNOWN_LINE]);
    expect(unsentLines(null, true)).toEqual([
      UNSENT_UNKNOWN_LINE,
      'A save that is still in progress',
    ]);
  });

  it('never comes back empty: a write it cannot name is still said to be waiting', () => {
    expect(unsentLines(none, false)).toEqual([UNSENT_UNKNOWN_LINE]);
    expect(UNSENT_UNKNOWN_LINE).toBe('Your latest practice or changes');
  });
});
