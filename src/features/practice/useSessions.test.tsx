import { renderHook, waitFor } from '@testing-library/react';
import { practiceKeys } from '@/features/freePractice/freePractices';
import { songKeys } from '@/features/library/useSongs';
import { offlineGeneration } from '@/features/offline/offlineData';
import { loopKeys } from '@/features/loops/loopKeys';
import { queryResult, resetFakeSupabase, type FakeResult } from '@/test/fakeSupabase';
import { signedInAs, testQueryClient, wrapperFor } from '@/test/render';
import { sessionKeys } from './sessionKeys';
import type { PracticeSession } from './sessions';
import type { FreeSessionRecord, SessionRecord, SongSessionRecord } from './sessionTracker';
import type { AnySession } from './songSessions';
import {
  logSessionUnobserved,
  sessionLogged,
  sessionTargetGone,
  useLogSession,
  useLoopSessions,
} from './useSessions';

vi.mock('@/lib/supabase', async () => (await import('@/test/fakeSupabase')).fakeSupabaseModule);

const USER = 'user-1';
const LOOP = 'loop-1';

const ok = (data: unknown): FakeResult => ({ data, error: null });
const fail = (message: string, code?: string): FakeResult => ({
  data: null,
  error: { message, code },
});

const record: SessionRecord = {
  id: 'session-new',
  loopId: LOOP,
  startedAt: '2026-11-23T18:00:00.000Z',
  durationSeconds: 61,
  speedRatio: 0.855556,
  repeats: 7,
};

const earlier: PracticeSession = {
  id: 'session-old',
  loop_id: LOOP,
  started_at: '2026-11-20T18:00:00.000Z',
  duration_seconds: 120,
  speed_ratio: 0.8,
  repeats: 12,
};

const historyKey = sessionKeys.forLoop(USER, LOOP);
const practiceKey = loopKeys.practice(USER);
const songsKey = songKeys.forUser(USER);

/** A client with the caches a logged session touches already filled, none of them stale. */
function cachedClient({ history = [earlier] as PracticeSession[] | null } = {}) {
  const queryClient = testQueryClient();
  if (history) queryClient.setQueryData(historyKey, history);
  queryClient.setQueryData(practiceKey, []);
  queryClient.setQueryData(songsKey, []);
  return queryClient;
}

const isInvalidated = (queryClient: ReturnType<typeof testQueryClient>, key: readonly unknown[]) =>
  queryClient.getQueryState(key)?.isInvalidated;

/** A loop or song write that never settles, as one in flight looks to the cache. */
function pendingWrite(
  queryClient: ReturnType<typeof testQueryClient>,
  mutationKey: readonly unknown[],
) {
  const mutation = queryClient
    .getMutationCache()
    .build(queryClient, { mutationKey, mutationFn: () => new Promise<void>(() => {}) });
  void mutation.execute(undefined);
}

beforeEach(() => {
  resetFakeSupabase();
});

describe('sessionLogged', () => {
  it("puts the session at the head of its loop's cached history, as the row will read back", () => {
    const queryClient = cachedClient();

    sessionLogged(queryClient, USER, record);

    expect(queryClient.getQueryData<PracticeSession[]>(historyKey)).toEqual([
      {
        id: 'session-new',
        loop_id: LOOP,
        started_at: '2026-11-23T18:00:00.000Z',
        duration_seconds: 61,
        speed_ratio: 0.855556,
        repeats: 7,
      },
      earlier,
    ]);
  });

  it('adds nothing when the session is already there (a retry, or a keepalive seen twice)', () => {
    const queryClient = cachedClient();

    sessionLogged(queryClient, USER, record);
    sessionLogged(queryClient, USER, record);

    expect(queryClient.getQueryData<PracticeSession[]>(historyKey)).toHaveLength(2);
  });

  it('makes no history cache for a loop whose history was never opened', () => {
    const queryClient = cachedClient({ history: null });

    sessionLogged(queryClient, USER, record);

    expect(queryClient.getQueryData(historyKey)).toBeUndefined();
  });

  it('refetches what only the server knows: the history, every loop list and the songs', () => {
    const queryClient = cachedClient();
    const otherLoop = sessionKeys.forLoop(USER, 'loop-2');
    const otherUser = loopKeys.practice('user-2');
    queryClient.setQueryData(otherLoop, []);
    queryClient.setQueryData(otherUser, []);

    sessionLogged(queryClient, USER, record);

    expect(isInvalidated(queryClient, historyKey)).toBe(true);
    expect(isInvalidated(queryClient, practiceKey)).toBe(true);
    expect(isInvalidated(queryClient, songsKey)).toBe(true);
    // Nothing of another loop's history, or of another account.
    expect(isInvalidated(queryClient, otherLoop)).toBe(false);
    expect(isInvalidated(queryClient, otherUser)).toBe(false);
  });

  it('leaves the loops alone while a loop write is pending: its own settle refetches them', () => {
    const queryClient = cachedClient();
    pendingWrite(queryClient, loopKeys.writes(USER));
    // The write is really seen as pending, or the assertion below proves nothing.
    expect(queryClient.isMutating({ mutationKey: loopKeys.writes(USER) })).toBe(1);

    sessionLogged(queryClient, USER, record);

    expect(isInvalidated(queryClient, practiceKey)).toBe(false);
    expect(isInvalidated(queryClient, songsKey)).toBe(true);
    expect(queryClient.getQueryData<PracticeSession[]>(historyKey)).toHaveLength(2);
  });

  it('leaves the songs alone while a song write is pending', () => {
    const queryClient = cachedClient();
    pendingWrite(queryClient, songKeys.writes(USER));
    expect(queryClient.isMutating({ mutationKey: songKeys.writes(USER) })).toBe(1);

    sessionLogged(queryClient, USER, record);

    expect(isInvalidated(queryClient, songsKey)).toBe(false);
    expect(isInvalidated(queryClient, practiceKey)).toBe(true);
  });
});

describe('sessionTargetGone', () => {
  it('reads every loop list again, and nothing else', () => {
    const queryClient = cachedClient();
    const forSong = loopKeys.forSong(USER, 'song-1');
    queryClient.setQueryData(forSong, []);

    sessionTargetGone(queryClient, USER, record);

    expect(isInvalidated(queryClient, practiceKey)).toBe(true);
    expect(isInvalidated(queryClient, forSong)).toBe(true);
    expect(isInvalidated(queryClient, historyKey)).toBe(false);
    expect(isInvalidated(queryClient, songsKey)).toBe(false);
  });

  it('leaves the loops alone while a loop write is pending: its own settle reads them', () => {
    const queryClient = cachedClient();
    pendingWrite(queryClient, loopKeys.writes(USER));
    expect(queryClient.isMutating({ mutationKey: loopKeys.writes(USER) })).toBe(1);

    sessionTargetGone(queryClient, USER, record);

    expect(isInvalidated(queryClient, practiceKey)).toBe(false);
  });
});

// 21 Test: a whole song's session goes through the same calls.
describe('a whole song’s session (Unit 21)', () => {
  const SONG = 'song-1';
  const songRecord: SongSessionRecord = {
    kind: 'song',
    id: 'song-session-new',
    songId: SONG,
    source: 'original',
    startedAt: '2026-12-05T18:00:00.000Z',
    durationSeconds: 95,
    speedRatio: 0.75,
  };
  const everyKey = sessionKeys.every(USER);

  /** `cachedClient`, with every session cached (one of a loop's) and, if given, the song's row. */
  function songClient({ title }: { title?: string } = {}) {
    const queryClient = cachedClient();
    queryClient.setQueryData<AnySession[]>(everyKey, [earlier]);
    if (title !== undefined) {
      queryClient.setQueryData(songKeys.detail(USER, SONG), { id: SONG, title });
    }
    return queryClient;
  }

  it('joins every session at once, named by the cached song, as the row will read back', () => {
    const queryClient = songClient({ title: 'Groove 120' });

    sessionLogged(queryClient, USER, songRecord);
    sessionLogged(queryClient, USER, songRecord);

    expect(queryClient.getQueryData<AnySession[]>(everyKey)).toEqual([
      earlier,
      {
        kind: 'song',
        song: { title: 'Groove 120' },
        id: 'song-session-new',
        song_id: SONG,
        source: 'original',
        started_at: '2026-12-05T18:00:00.000Z',
        duration_seconds: 95,
        speed_ratio: 0.75,
      },
    ]);
    expect(isInvalidated(queryClient, everyKey)).toBe(true);
  });

  it('with no cached song row it has no name until the list is read again', () => {
    const queryClient = songClient();

    sessionLogged(queryClient, USER, songRecord);

    expect(queryClient.getQueryData<AnySession[]>(everyKey)?.at(-1)).toMatchObject({
      kind: 'song',
      song: null,
    });
  });

  it("refreshes the songs (recently practised) and leaves the loops and every loop's history alone", () => {
    const queryClient = songClient({ title: 'Groove 120' });

    sessionLogged(queryClient, USER, songRecord);

    expect(isInvalidated(queryClient, songsKey)).toBe(true);
    expect(isInvalidated(queryClient, practiceKey)).toBe(false);
    expect(isInvalidated(queryClient, historyKey)).toBe(false);
    expect(queryClient.getQueryData<PracticeSession[]>(historyKey)).toEqual([earlier]);
  });

  it.each([
    ['a song write', songKeys.writes(USER)],
    ['a "recording opened" write', songKeys.plays(USER)],
  ])('leaves the songs alone while %s is pending', (_, mutationKey) => {
    const queryClient = songClient({ title: 'Groove 120' });
    pendingWrite(queryClient, mutationKey);
    expect(queryClient.isMutating({ mutationKey })).toBe(1);

    sessionLogged(queryClient, USER, songRecord);

    expect(isInvalidated(queryClient, songsKey)).toBe(false);
    // The session still counts at once.
    expect(queryClient.getQueryData<AnySession[]>(everyKey)).toHaveLength(2);
  });

  it('refused because the song was deleted, reads the songs again and not the loops', () => {
    const queryClient = songClient({ title: 'Groove 120' });

    sessionTargetGone(queryClient, USER, songRecord);

    expect(isInvalidated(queryClient, songsKey)).toBe(true);
    expect(isInvalidated(queryClient, practiceKey)).toBe(false);
  });

  it('logs through the mutation to song_sessions, and a deleted song is "gone", not a failure', async () => {
    queryResult.mockResolvedValueOnce(fail('song gone', '23503'));
    const queryClient = songClient({ title: 'Groove 120' });
    const { result } = renderHook(() => useLogSession(), {
      wrapper: wrapperFor(queryClient, signedInAs(USER)),
    });

    await expect(result.current.mutateAsync(songRecord)).resolves.toBe('loopGone');
    expect(queryResult.mock.calls.at(-1)?.[0].table).toBe('song_sessions');
    // Nothing was logged, so nothing joined the list of every session.
    await waitFor(() => expect(isInvalidated(queryClient, songsKey)).toBe(true));
    expect(queryClient.getQueryData<AnySession[]>(everyKey)).toEqual([earlier]);
  });
});

describe('useLogSession', () => {
  const renderLog = (queryClient = cachedClient()) => ({
    queryClient,
    ...renderHook(() => useLogSession(), { wrapper: wrapperFor(queryClient, signedInAs(USER)) }),
  });

  it('updates the caches once the row is in', async () => {
    queryResult.mockResolvedValue(ok(null));
    const { queryClient, result } = renderLog();

    await expect(result.current.mutateAsync(record)).resolves.toBe('logged');

    expect(queryClient.getQueryData<PracticeSession[]>(historyKey)?.[0]?.id).toBe('session-new');
    expect(isInvalidated(queryClient, practiceKey)).toBe(true);
  });

  it('for a loop deleted on another device, adds no history but reads the loops again', async () => {
    queryResult.mockResolvedValue(fail('violates foreign key constraint', '23503'));
    const { queryClient, result } = renderLog();

    await expect(result.current.mutateAsync(record)).resolves.toBe('loopGone');

    expect(queryClient.getQueryData<PracticeSession[]>(historyKey)).toEqual([earlier]);
    // The lists, and the song page looping it, still show the loop until they are read again.
    expect(isInvalidated(queryClient, practiceKey)).toBe(true);
    expect(isInvalidated(queryClient, songsKey)).toBe(false);
  });

  it('touches no cache when the log fails, and rejects so the caller can keep the session', async () => {
    queryResult.mockResolvedValue(fail('offline'));
    const { queryClient, result } = renderLog();

    await expect(result.current.mutateAsync(record)).rejects.toThrow();

    expect(queryClient.getQueryData<PracticeSession[]>(historyKey)).toEqual([earlier]);
    expect(isInvalidated(queryClient, practiceKey)).toBe(false);
  });

  it('still updates the caches when the screen that sent it has gone', async () => {
    let answer!: (result: FakeResult) => void;
    queryResult.mockReturnValue(new Promise<FakeResult>((resolve) => (answer = resolve)));
    const { queryClient, result, unmount } = renderLog();
    const sent = result.current.mutateAsync(record);
    await waitFor(() => expect(queryResult).toHaveBeenCalled());

    unmount();
    answer(ok(null));

    await expect(sent).resolves.toBe('logged');
    expect(queryClient.getQueryData<PracticeSession[]>(historyKey)?.[0]?.id).toBe('session-new');
    expect(isInvalidated(queryClient, practiceKey)).toBe(true);
  });
});

describe('logSessionUnobserved', () => {
  it('logs with no component behind it, and updates the caches', async () => {
    queryResult.mockResolvedValue(ok(null));
    const queryClient = cachedClient();

    await expect(
      logSessionUnobserved(queryClient, USER, record, offlineGeneration()),
    ).resolves.toBe(true);

    expect(queryClient.getQueryData<PracticeSession[]>(historyKey)?.[0]?.id).toBe('session-new');
    expect(isInvalidated(queryClient, practiceKey)).toBe(true);
  });

  it('says so, without rejecting, when the log fails: nobody is left to catch it', async () => {
    queryResult.mockResolvedValue(fail('offline'));
    const queryClient = cachedClient();

    await expect(
      logSessionUnobserved(queryClient, USER, record, offlineGeneration()),
    ).resolves.toBe(false);

    expect(queryClient.getQueryData<PracticeSession[]>(historyKey)).toEqual([earlier]);
  });
});

describe('useLoopSessions', () => {
  it("keeps a loop's history under the user's and the loop's key", async () => {
    queryResult.mockResolvedValue(ok([earlier]));
    const queryClient = testQueryClient();

    const { result } = renderHook(() => useLoopSessions(LOOP), {
      wrapper: wrapperFor(queryClient, signedInAs(USER)),
    });

    await waitFor(() => expect(result.current.data).toEqual([earlier]));
    expect(queryClient.getQueryData(historyKey)).toEqual([earlier]);
    expect(queryClient.getQueryData(sessionKeys.forLoop('user-2', LOOP))).toBeUndefined();
  });
});

describe('a free practice session (Unit 23)', () => {
  const allKey = sessionKeys.every(USER);
  const invalidated = (queryClient: ReturnType<typeof testQueryClient>, key: readonly unknown[]) =>
    queryClient.getQueryState(key)?.isInvalidated;
  const freeRecord: FreeSessionRecord = {
    kind: 'free',
    id: 'free-session-new',
    startedAt: '2026-12-06T18:00:00.000Z',
    durationSeconds: 754,
    bpm: 105,
    beatsPerBar: 7,
    beatUnit: 8,
  };

  function freeClient() {
    const queryClient = cachedClient();
    queryClient.setQueryData<AnySession[]>(allKey, [earlier]);
    return queryClient;
  }

  it('joins every session at once, as the row will read back, and only once', () => {
    const queryClient = freeClient();

    sessionLogged(queryClient, USER, freeRecord);
    sessionLogged(queryClient, USER, freeRecord);

    expect(queryClient.getQueryData<AnySession[]>(allKey)).toEqual([
      earlier,
      {
        kind: 'free',
        id: 'free-session-new',
        started_at: '2026-12-06T18:00:00.000Z',
        duration_seconds: 754,
        bpm: 105,
        beats_per_bar: 7,
        beat_unit: 8,
      },
    ]);
    expect(invalidated(queryClient, allKey)).toBe(true);
  });

  it('moves no loop and no song: their lists and histories are left alone', () => {
    const queryClient = freeClient();

    sessionLogged(queryClient, USER, freeRecord);
    sessionTargetGone(queryClient, USER, freeRecord);

    expect(invalidated(queryClient, songsKey)).toBe(false);
    expect(invalidated(queryClient, practiceKey)).toBe(false);
    expect(invalidated(queryClient, historyKey)).toBe(false);
    expect(queryClient.getQueryData<PracticeSession[]>(historyKey)).toEqual([earlier]);
  });

  it('replay after a remote deletion keeps the time unnamed and refreshes the stale picker', async () => {
    const client = freeClient();
    const names = practiceKeys.list(USER);
    client.setQueryData(names, [{ id: 'gone', name: 'Doubles' }]);
    queryResult.mockResolvedValueOnce(fail('deleted', '23503')).mockResolvedValueOnce(ok(null));
    expect(
      await logSessionUnobserved(
        client,
        USER,
        { ...freeRecord, practiceId: 'gone' },
        offlineGeneration(),
      ),
    ).toBe(true);
    const saved = client.getQueryData<AnySession[]>(allKey)?.at(-1);
    expect(saved).toMatchObject({ id: freeRecord.id, duration_seconds: 754 });
    expect(saved).not.toHaveProperty('practice_id', 'gone');
    expect(invalidated(client, names)).toBe(true);
  });

  it('logs through the mutation to free_sessions', async () => {
    queryResult.mockResolvedValue(ok(null));
    const queryClient = freeClient();
    const { result } = renderHook(() => useLogSession(), {
      wrapper: wrapperFor(queryClient, signedInAs(USER)),
    });

    await expect(result.current.mutateAsync(freeRecord)).resolves.toBe('logged');

    const upsert = queryResult.mock.calls
      .map(([call]) => call)
      .find((call) => call.table === 'free_sessions');
    expect(upsert).toBeDefined();
    await waitFor(() =>
      expect(queryClient.getQueryData<AnySession[]>(allKey)?.at(-1)).toMatchObject({
        kind: 'free',
        id: 'free-session-new',
      }),
    );
  });

  it('a refusal fails it, with nothing added', async () => {
    queryResult.mockResolvedValue(fail('new row violates check constraint', '23514'));
    const queryClient = freeClient();
    const { result } = renderHook(() => useLogSession(), {
      wrapper: wrapperFor(queryClient, signedInAs(USER)),
    });

    await expect(result.current.mutateAsync(freeRecord)).rejects.toMatchObject({ code: '23514' });
    expect(queryClient.getQueryData<AnySession[]>(allKey)).toEqual([earlier]);
  });
});
