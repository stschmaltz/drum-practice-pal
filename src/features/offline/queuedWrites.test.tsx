import {
  AuthApiError,
  AuthRefreshDiscardedError,
  AuthRetryableFetchError,
} from '@supabase/supabase-js';
import { act, renderHook, waitFor } from '@testing-library/react';
import {
  IsRestoringProvider,
  MutationCache,
  QueryClient,
  onlineManager,
} from '@tanstack/react-query';
import { loopKeys } from '@/features/loops/loopKeys';
import type { Loop } from '@/features/loops/loopForm';
import { useUpdateLoop } from '@/features/loops/useLoops';
import type { SessionRecord } from '@/features/practice/sessionTracker';
import { checkPositionOwner } from '@/features/routines/routinePosition';
import { saveRoutineDay } from '@/features/routines/routinesApi';
import {
  keepRoutineDayForNextSignIn,
  routineDayPractised,
  usePlayedRoutines,
} from '@/features/routines/useRoutineDays';
import { queueSession, useLogSession } from '@/features/practice/useSessions';
import {
  FAKE_AUTH_STORAGE_KEY,
  fakeSession,
  fakeSupabase,
  opArgs,
  queryResult,
  resetFakeSupabase,
  type FakeResult,
  type QueryCall,
} from '@/test/fakeSupabase';
import { dayKeyOf } from '@/features/stats/days';
import { LOOP_SONG_ID, loopRow } from '@/test/loopTable';
import { settle, signedInAs, testQueryClient, wrapperFor } from '@/test/render';
import { failureKind } from '@/lib/errorCopy';
import { TokenRefusedError } from '@/lib/tokenRefresh';
import { clearOfflineData, discardUnsentWrites, offlineGeneration } from './offlineData';
import { leaveBehind, leftBehind } from './leftBehind';
import { offlineDb, type OutboxEntry } from './offlineDb';
import { outboxEntries, takeLeftoverOutboxEntries } from './outbox';
import { hasUnsentWrites, useHasUnsentWrites } from './unsentWrites';
import { useOutboxReplay } from './useOutboxReplay';

vi.mock('@/lib/supabase', async () => (await import('@/test/fakeSupabase')).fakeSupabaseModule);

const USER = 'user-1';
const ok = (data: unknown): FakeResult => ({ data, error: null });
const dropped: FakeResult = {
  data: null,
  error: { message: 'TypeError: Failed to fetch', code: '' },
};
const refused: FakeResult = { data: null, error: { message: 'nope', code: '23514' } };

const record = (id: string): SessionRecord => ({
  id,
  loopId: 'loop-1',
  startedAt: '2026-11-23T18:00:00.000Z',
  durationSeconds: 45,
  speedRatio: 0.8,
  repeats: 3,
});

const sessionInserts = () =>
  queryResult.mock.calls
    .map(([call]) => call)
    .filter((call) => call.table === 'practice_sessions' && opArgs(call, 'upsert'))
    .map((call) => (opArgs(call, 'upsert')?.[0] as { id: string }).id);

const loopUpdates = () =>
  queryResult.mock.calls
    .map(([call]) => opArgs(call, 'update')?.[0] as Partial<Loop> | undefined)
    .filter((changes) => changes !== undefined);

/** Loop updates answer with the row as it would be; everything else (lists, sessions) answers ok. */
function answerWith(row: Loop) {
  let saved = row;
  queryResult.mockImplementation(async (call: QueryCall) => {
    const changes = opArgs(call, 'update')?.[0] as Partial<Loop> | undefined;
    if (changes) {
      saved = { ...saved, ...changes };
      return ok(saved);
    }
    if (call.table === 'loops') return ok([saved]);
    return ok(null);
  });
}

beforeEach(() => {
  resetFakeSupabase();
});

describe('session logs, offline', () => {
  it('waits for the connection, kept on the device, and is sent once when it is back', async () => {
    queryResult.mockResolvedValue(ok(null));
    const queryClient = testQueryClient();
    const { result } = renderHook(() => useLogSession(), { wrapper: wrapperFor(queryClient) });
    act(() => onlineManager.setOnline(false));

    act(() => result.current.mutate(record('s1')));
    await waitFor(() => expect(result.current.isPaused).toBe(true));
    await waitFor(async () => expect((await outboxEntries(USER)).map((e) => e.id)).toEqual(['s1']));
    expect(sessionInserts()).toEqual([]);

    act(() => onlineManager.setOnline(true));
    await waitFor(() => expect(result.current.isSuccess).toBe(true));
    expect(sessionInserts()).toEqual(['s1']);
    await waitFor(async () => expect(await outboxEntries(USER)).toEqual([]));
  });

  it('tries again after a request the connection dropped, rather than failing', async () => {
    queryResult.mockResolvedValueOnce(dropped).mockResolvedValue(ok(null));
    const { result } = renderHook(() => useLogSession(), {
      wrapper: wrapperFor(testQueryClient()),
    });
    act(() => result.current.mutate(record('s1')));
    await waitFor(() => expect(result.current.isSuccess).toBe(true), { timeout: 3000 });
    expect(sessionInserts()).toEqual(['s1', 's1']);
    expect(result.current.failureCount).toBe(0);
  });

  it("fails on the server's refusal, and leaves the device's outbox", async () => {
    queryResult.mockResolvedValue(refused);
    const { result } = renderHook(() => useLogSession(), {
      wrapper: wrapperFor(testQueryClient()),
    });
    act(() => result.current.mutate(record('s1')));
    await waitFor(() => expect(result.current.isError).toBe(true));
    expect(sessionInserts()).toEqual(['s1']);
    await waitFor(async () => expect(await outboxEntries(USER)).toEqual([]));
  });
});

describe('loop edits, offline', () => {
  const loop = loopRow('a', { speed_ratio: 1 });

  function renderEdit() {
    const queryClient = testQueryClient();
    queryClient.setQueryData(loopKeys.forSong(USER, LOOP_SONG_ID), [loop]);
    const view = renderHook(() => useUpdateLoop(LOOP_SONG_ID), {
      wrapper: wrapperFor(queryClient),
    });
    const cached = () =>
      queryClient.getQueryData<Loop[]>(loopKeys.forSong(USER, LOOP_SONG_ID))?.[0];
    return { ...view, queryClient, cached };
  }

  it('shows saved speeds at once, keeps them through the wait, and sends them in order', async () => {
    answerWith(loop);
    const { result, cached } = renderEdit();
    act(() => onlineManager.setOnline(false));

    act(() => result.current.mutate({ loopId: 'a', changes: { speed_ratio: 0.9 } }));
    await waitFor(() => expect(cached()?.speed_ratio).toBe(0.9));
    act(() => result.current.mutate({ loopId: 'a', changes: { speed_ratio: 0.8 } }));
    await waitFor(() => expect(cached()?.speed_ratio).toBe(0.8));
    await waitFor(async () => expect(await outboxEntries(USER)).toHaveLength(2));
    await settle();
    expect(loopUpdates()).toEqual([]);

    act(() => onlineManager.setOnline(true));
    await waitFor(() => expect(loopUpdates()).toHaveLength(2));
    // One at a time: the newer speed is the one the server keeps.
    expect(loopUpdates()).toEqual([{ speed_ratio: 0.9 }, { speed_ratio: 0.8 }]);
    await waitFor(async () => expect(await outboxEntries(USER)).toEqual([]));
    await waitFor(() => expect(cached()?.speed_ratio).toBe(0.8));
  });

  it("keeps the newer speed on show while the older edit's answer lands and the newer is still on its way", async () => {
    answerWith(loop);
    const answer = queryResult.getMockImplementation()!;
    let updates = 0;
    // The second update never answers: a connection that stalls after the first.
    queryResult.mockImplementation((call: QueryCall) =>
      opArgs(call, 'update') && ++updates === 2 ? new Promise<FakeResult>(() => {}) : answer(call),
    );
    const { result, cached } = renderEdit();
    act(() => onlineManager.setOnline(false));
    act(() => result.current.mutate({ loopId: 'a', changes: { speed_ratio: 0.9 } }));
    act(() => result.current.mutate({ loopId: 'a', changes: { speed_ratio: 0.8 } }));
    await waitFor(() => expect(cached()?.speed_ratio).toBe(0.8));
    await waitFor(async () => expect(await outboxEntries(USER)).toHaveLength(2));

    act(() => onlineManager.setOnline(true));
    // The first has been answered once the second is sent (one queue).
    await waitFor(() => expect(loopUpdates()).toHaveLength(2));
    await settle();
    expect(cached()?.speed_ratio).toBe(0.8);
  });

  it('does not roll back an edit whose request the connection dropped', async () => {
    answerWith(loop);
    const answer = queryResult.getMockImplementation()!;
    queryResult.mockImplementationOnce(async () => dropped);
    const { result, cached } = renderEdit();

    act(() => result.current.mutate({ loopId: 'a', changes: { status: 'finished' } }));
    await waitFor(() => expect(cached()?.status).toBe('finished'));
    await waitFor(() => expect(loopUpdates()).toHaveLength(1));
    expect(cached()?.status).toBe('finished');
    expect(result.current.isError).toBe(false);

    queryResult.mockImplementation(answer);
    await waitFor(() => expect(result.current.isSuccess).toBe(true), { timeout: 3000 });
    expect(cached()?.status).toBe('finished');
  });

  it("rolls back on the server's refusal, as before", async () => {
    queryResult.mockResolvedValue(refused);
    const { result, cached } = renderEdit();
    act(() => result.current.mutate({ loopId: 'a', changes: { speed_ratio: 0.5 } }));
    await waitFor(() => expect(result.current.isError).toBe(true));
    expect(cached()?.speed_ratio).toBe(1);
    await waitFor(async () => expect(await outboxEntries(USER)).toEqual([]));
  });
});

describe('queued writes with no session in memory (13.23)', () => {
  /** supabase-js after a refresh that failed for the connection; the session is still in storage. */
  function sessionLostOnce() {
    localStorage.setItem(FAKE_AUTH_STORAGE_KEY, JSON.stringify(fakeSession(USER)));
    fakeSupabase.auth.getSession.mockResolvedValueOnce({
      data: { session: null },
      error: new AuthRetryableFetchError('Failed to fetch', 0),
    });
  }

  it('a session log is kept on the device, never sent as anon, and lands once when the session is back', async () => {
    queryResult.mockResolvedValue(ok(null));
    sessionLostOnce();
    const { result } = renderHook(() => useLogSession(), {
      wrapper: wrapperFor(testQueryClient()),
    });
    act(() => result.current.mutate(record('s1')));

    await waitFor(() => expect(result.current.failureCount).toBe(1));
    expect(result.current.isPending).toBe(true);
    expect(sessionInserts()).toEqual([]);
    expect((await outboxEntries(USER)).map((entry) => entry.id)).toEqual(['s1']);

    await waitFor(() => expect(result.current.isSuccess).toBe(true), { timeout: 3000 });
    expect(sessionInserts()).toEqual(['s1']);
    await waitFor(async () => expect(await outboxEntries(USER)).toEqual([]));
  });

  it('a loop edit keeps its value on show and is sent once, not rolled back', async () => {
    const loop = loopRow('a', { speed_ratio: 1 });
    answerWith(loop);
    sessionLostOnce();
    const queryClient = testQueryClient();
    queryClient.setQueryData(loopKeys.forSong(USER, LOOP_SONG_ID), [loop]);
    const speed = () =>
      queryClient.getQueryData<Loop[]>(loopKeys.forSong(USER, LOOP_SONG_ID))?.[0]?.speed_ratio;
    const { result } = renderHook(() => useUpdateLoop(LOOP_SONG_ID), {
      wrapper: wrapperFor(queryClient),
    });
    act(() => result.current.mutate({ loopId: 'a', changes: { speed_ratio: 0.5 } }));

    await waitFor(() => expect(result.current.failureCount).toBe(1));
    expect(loopUpdates()).toEqual([]);
    expect(speed()).toBe(0.5);

    await waitFor(() => expect(result.current.isSuccess).toBe(true), { timeout: 3000 });
    expect(loopUpdates()).toEqual([{ speed_ratio: 0.5 }]);
    expect(speed()).toBe(0.5);
  });
});

describe('useOutboxReplay', () => {
  const entries: OutboxEntry[] = [
    { kind: 'session', id: 's-left', userId: USER, queuedAt: 1, record: record('s-left') },
    {
      kind: 'loopEdit',
      id: 'e1',
      userId: USER,
      queuedAt: 2,
      songId: LOOP_SONG_ID,
      loopId: 'a',
      changes: { speed_ratio: 0.7 },
    },
    {
      kind: 'loopEdit',
      id: 'e2',
      userId: USER,
      queuedAt: 3,
      songId: LOOP_SONG_ID,
      loopId: 'a',
      changes: { status: 'finished' },
    },
    {
      kind: 'session',
      id: 's-other',
      userId: 'someone-else',
      queuedAt: 4,
      record: record('s-other'),
    },
  ];

  it("sends what an earlier page left, once each, the user's own only, and empties the outbox", async () => {
    await offlineDb.outbox.bulkPut(entries);
    answerWith(loopRow('a'));
    renderHook(() => useOutboxReplay(), {
      wrapper: wrapperFor(testQueryClient()),
      reactStrictMode: true,
    });

    await waitFor(() => expect(loopUpdates()).toHaveLength(2));
    await waitFor(() => expect(sessionInserts()).toEqual(['s-left']));
    expect(loopUpdates()).toEqual([{ speed_ratio: 0.7 }, { status: 'finished' }]);
    await waitFor(async () => expect(await outboxEntries(USER)).toEqual([]));
    expect((await outboxEntries('someone-else')).map((e) => e.id)).toEqual(['s-other']);
    await settle();
    expect(sessionInserts()).toEqual(['s-left']);
  });

  /** The replay and a loop's speed control on one page, with the cache restore held until `restored()`. */
  function renderReplayWithEdit(leftoverSpeed: Loop) {
    const queryClient = testQueryClient();
    let restoring = true;
    const Wrapper = wrapperFor(queryClient);
    const view = renderHook(
      () => {
        useOutboxReplay();
        return useUpdateLoop(LOOP_SONG_ID);
      },
      {
        wrapper: ({ children }) => (
          <Wrapper>
            <IsRestoringProvider value={restoring}>{children}</IsRestoringProvider>
          </Wrapper>
        ),
      },
    );
    const restored = (rows: Loop[] = [leftoverSpeed]) => {
      // As the persisted cache would: the song's loops as the last page left them.
      queryClient.setQueryData(loopKeys.forSong(USER, LOOP_SONG_ID), rows);
      restoring = false;
      view.rerender();
    };
    const cached = () =>
      queryClient.getQueryData<Loop[]>(loopKeys.forSong(USER, LOOP_SONG_ID))?.[0];
    return { ...view, restored, cached };
  }

  const leftoverSpeed = (queuedAt: number): OutboxEntry => ({
    kind: 'loopEdit',
    id: 'left-speed',
    userId: USER,
    queuedAt,
    songId: LOOP_SONG_ID,
    loopId: 'a',
    changes: { speed_ratio: 0.8 },
  });

  it('waits for the restored cache, so the replayed value lands on the restored list', async () => {
    await offlineDb.outbox.put(leftoverSpeed(1));
    answerWith(loopRow('a', { speed_ratio: 1 }));
    act(() => onlineManager.setOnline(false));
    const { restored, cached } = renderReplayWithEdit(loopRow('a', { speed_ratio: 1 }));
    await settle();
    // Read only after the restore: still claimable, so nothing has taken it yet.
    expect((await offlineDb.outbox.toArray()).map((entry) => entry.id)).toEqual(['left-speed']);

    act(() => restored());
    await waitFor(() => expect(cached()?.speed_ratio).toBe(0.8));
    act(() => onlineManager.setOnline(true));
    await waitFor(() => expect(loopUpdates()).toEqual([{ speed_ratio: 0.8 }]));
  });

  it('never sends an older replayed value after an edit the user made before it was read', async () => {
    await offlineDb.outbox.put(leftoverSpeed(Date.now() - 60_000));
    answerWith(loopRow('a', { speed_ratio: 1 }));
    act(() => onlineManager.setOnline(false));
    const { result, restored, cached } = renderReplayWithEdit(loopRow('a', { speed_ratio: 1 }));
    // The cache is in memory already (the song page), and the user saves a speed at once.
    act(() => restored([loopRow('a', { speed_ratio: 1 })]));
    act(() => result.current.mutate({ loopId: 'a', changes: { speed_ratio: 0.9 } }));
    await waitFor(() => expect(cached()?.speed_ratio).toBe(0.9));
    await waitFor(async () =>
      expect((await offlineDb.outbox.toArray()).map((entry) => entry.id)).not.toContain(
        'left-speed',
      ),
    );

    act(() => onlineManager.setOnline(true));
    await waitFor(() => expect(result.current.isSuccess).toBe(true));
    await settle();
    expect(loopUpdates()).toEqual([{ speed_ratio: 0.9 }]);
    expect(cached()?.speed_ratio).toBe(0.9);
  });

  it('keeps the first queued time of a replayed edit that is left unsent again', async () => {
    await offlineDb.outbox.put(leftoverSpeed(5));
    act(() => onlineManager.setOnline(false));
    const { restored } = renderReplayWithEdit(loopRow('a'));
    act(() => restored());
    await settle();
    expect(await outboxEntries(USER)).toEqual([
      expect.objectContaining({ id: 'left-speed', queuedAt: 5 }),
    ]);
  });

  it('waits for the connection when the app starts offline', async () => {
    await offlineDb.outbox.bulkPut([entries[0]!]);
    queryResult.mockResolvedValue(ok(null));
    act(() => onlineManager.setOnline(false));
    renderHook(() => useOutboxReplay(), { wrapper: wrapperFor(testQueryClient()) });
    await settle();
    expect(sessionInserts()).toEqual([]);
    act(() => onlineManager.setOnline(true));
    await waitFor(() => expect(sessionInserts()).toEqual(['s-left']));
  });
});

it('sends what a page had no time to write to the outbox, each for its own user, and lets go of the copy', async () => {
  const left = (id: string, userId: string): OutboxEntry => ({
    kind: 'session',
    id,
    userId,
    queuedAt: 1,
    record: record(id),
  });
  for (const entry of [left('s1', USER), left('s2', 'user-2')]) leaveBehind(entry);
  // Nothing else that is stored is taken for one.
  localStorage.setItem('practicepal.outbox.broken', '{');
  localStorage.setItem('practicepal.outbox.other', JSON.stringify(left('s1', USER)));
  queryResult.mockResolvedValue(ok(null));
  renderHook(() => useOutboxReplay(), {
    wrapper: wrapperFor(testQueryClient()),
    reactStrictMode: true,
  });
  await waitFor(() => expect(sessionInserts()).toEqual(['s1']));
  await waitFor(async () =>
    expect((await offlineDb.outbox.toArray()).map((entry) => entry.id)).toEqual(['s2']),
  );
  expect(leftBehind()).toEqual([]);
  await settle();
  expect(sessionInserts()).toEqual(['s1']);
  localStorage.clear();
});

it('leaves a kind of write it doesn’t know on the device, for the build that does', async () => {
  const unknown = { kind: 'fromTheFuture', id: 'x', userId: USER, queuedAt: 1 };
  await offlineDb.outbox.bulkPut([
    unknown as unknown as OutboxEntry,
    { kind: 'session', id: 's-left', userId: USER, queuedAt: 2, record: record('s-left') },
  ]);
  queryResult.mockResolvedValue(ok(null));
  renderHook(() => useOutboxReplay(), { wrapper: wrapperFor(testQueryClient()) });
  await waitFor(() => expect(sessionInserts()).toEqual(['s-left']));
  await waitFor(async () => expect((await outboxEntries(USER)).map((e) => e.id)).toEqual(['x']));
});

describe('the days routines were played', () => {
  const plans = [{ id: 'evening' }, { id: 'morning' }];
  const today = { routineId: 'morning', day: dayKeyOf(new Date()) };
  const ID = `routine-day:morning:${today.day}`;
  const gone: FakeResult = { data: null, error: { message: 'no routine', code: '23503' } };
  const noTable: FakeResult = { data: null, error: { message: 'no table', code: 'PGRST205' } };
  let server: FakeResult;
  let answer: FakeResult;

  const sent = () =>
    queryResult.mock.calls
      .map(([call]) => call)
      .filter((call) => call.table === 'routine_days')
      .flatMap((call) => {
        const upsert = opArgs(call, 'upsert');
        if (upsert)
          expect(upsert[1]).toEqual({
            onConflict: 'user_id,routine_id,day',
            ignoreDuplicates: true,
          });
        return upsert ? [upsert[0]] : [];
      });
  const row = (user = USER) => ({ user_id: user, routine_id: 'morning', day: today.day });

  beforeEach(() => {
    server = ok([]);
    answer = ok(null);
    queryResult.mockImplementation(async (call: QueryCall) =>
      opArgs(call, 'upsert') ? answer : server,
    );
  });

  function open(user = USER, queryClient = testQueryClient()) {
    const view = renderHook(
      () => {
        useOutboxReplay();
        return usePlayedRoutines(plans);
      },
      { wrapper: wrapperFor(queryClient, signedInAs(user)) },
    );
    return {
      queryClient,
      days: () => view.result.current.played.get('morning')?.days,
      first: () => view.result.current.first?.id,
      order: () => view.result.current.order.map(({ id }) => id),
      settled: () => waitFor(() => expect(view.result.current.checking).toBe(false)),
      practise: () => act(() => routineDayPractised(queryClient, user, today, offlineGeneration())),
      unmount: view.unmount,
    };
  }

  it('offline, shows at once, is kept on the device and is sent once when the connection is back', async () => {
    const page = open();
    await page.settled();
    expect(page.first()).toBeUndefined();
    act(() => onlineManager.setOnline(false));
    page.practise();
    page.practise();
    await waitFor(() => expect(page.days()).toBe(1));
    expect(page.first()).toBe('morning');
    await waitFor(async () => expect((await outboxEntries(USER)).map((e) => e.id)).toEqual([ID]));
    expect(sent()).toEqual([]);
    expect(hasUnsentWrites(page.queryClient, USER)).toBe(true);

    act(() => onlineManager.setOnline(true));
    await waitFor(async () => expect(await offlineDb.outbox.count()).toBe(0));
    await settle();
    expect(sent()).toEqual([row()]);
  });

  it('left by an earlier page, shows at once offline and is sent once', async () => {
    const left = { kind: 'routineDay', id: ID, userId: USER, queuedAt: 1, ...today } as const;
    await offlineDb.outbox.put(left);
    act(() => onlineManager.setOnline(false));
    const page = open();
    // Never read here, so no count is claimed, and it is on top all the same.
    await waitFor(() => expect(page.days()).toBeNull());
    expect(page.first()).toBe('morning');
    server = ok([{ routine_id: 'morning', day: today.day, created_at: '2027-01-01T00:00:00Z' }]);
    act(() => onlineManager.setOnline(true));
    await waitFor(async () => expect(await offlineDb.outbox.count()).toBe(0));
    await waitFor(() => expect(page.days()).toBe(1));
    expect(page.first()).toBe('morning');
    expect(sent()).toEqual([row()]);
  });

  it('is sent once however many sessions the day has, and stays on show through the read after it', async () => {
    const page = open();
    await page.settled();
    page.practise();
    page.practise();
    server = ok([{ routine_id: 'morning', day: today.day, created_at: '2027-01-01T00:00:00Z' }]);
    await waitFor(() => expect(hasUnsentWrites(page.queryClient, USER)).toBe(false));
    await settle();
    expect(page.days()).toBe(1);
    page.practise();
    await settle();
    expect(sent()).toEqual([row()]);
    expect(await offlineDb.outbox.count()).toBe(0);
  });

  it('stays on show once saved while the days before it have never been read, and claims no count', async () => {
    server = refused;
    const page = open();
    await page.settled();
    page.practise();
    await waitFor(() => expect(sent()).toEqual([row()]));
    await waitFor(() => expect(hasUnsentWrites(page.queryClient, USER)).toBe(false));
    await settle();
    expect(page.days()).toBeNull();
    expect(page.first()).toBe('morning');
    // It is known to be there: more practice that day sends nothing.
    page.practise();
    await settle();
    expect(sent()).toHaveLength(1);

    // Once they can be read, the count is the whole one and the day is in it once.
    const days = [today.day, '2026-11-01'];
    const created_at = '2027-01-01T00:00:00Z';
    server = ok(days.map((day) => ({ routine_id: 'morning', day, created_at })));
    await act(() => page.queryClient.invalidateQueries());
    await waitFor(() => expect(page.days()).toBe(2));
  });

  it('played again the same day, a routine comes first again, and another user’s last says nothing', async () => {
    const at = '2027-01-01T00:00:00Z';
    server = ok([
      { routine_id: 'morning', day: today.day, created_at: at },
      { routine_id: 'evening', day: today.day, created_at: '2027-01-01T09:00:00Z' },
    ]);
    const page = open();
    await page.settled();
    expect(page.order()).toEqual(['evening', 'morning']);
    // Its day is known, so nothing is sent and nothing is waiting, with the list open.
    page.practise();
    expect(sent()).toEqual([]);
    expect(page.order()).toEqual(['morning', 'evening']);
    page.unmount();
    const other = open('user-2');
    await other.settled();
    expect(other.order()).toEqual(['evening', 'morning']);
    other.unmount();
    // As the place in a run is, it is let go when someone else signs in.
    checkPositionOwner('user-2');
    const back = open();
    await back.settled();
    expect(back.order()).toEqual(['evening', 'morning']);
  });

  it('goes again after a dropped request', async () => {
    const page = open();
    await page.settled();
    answer = dropped;
    page.practise();
    await waitFor(() => expect(sent()).toHaveLength(1));
    expect(page.days()).toBe(1);
    expect((await outboxEntries(USER)).map((entry) => entry.id)).toEqual([ID]);
    answer = ok(null);
    await waitFor(() => expect(sent()).toHaveLength(2), { timeout: 3000 });
    await waitFor(async () => expect(await offlineDb.outbox.count()).toBe(0));
  });

  it('is dropped without a word when its routine is gone, it is refused, or there is no such table', async () => {
    for (const refusal of [gone, refused, noTable]) {
      answer = refusal;
      if (refusal === noTable) server = noTable;
      const page = open();
      await page.settled();
      const before = sent().length;
      page.practise();
      await waitFor(() => expect(sent()).toHaveLength(before + 1));
      await waitFor(async () => expect(await offlineDb.outbox.count()).toBe(0));
      await waitFor(() => expect(hasUnsentWrites(page.queryClient, USER)).toBe(false));
      expect(page.days()).toBeUndefined();
      expect(page.first()).toBeUndefined();
      page.unmount();
    }
    // Any other answer is a failure, which the queue has to hear of.
    answer = refused;
    await expect(saveRoutineDay(USER, today)).rejects.toMatchObject({ code: '23514' });
  });

  it('stays on the device when nobody is signed in to send it, which is no answer about it', async () => {
    const page = open();
    await page.settled();
    // Another tab has signed out, and this one hasn't heard of it yet.
    localStorage.removeItem(FAKE_AUTH_STORAGE_KEY);
    fakeSupabase.auth.getSession.mockResolvedValue({ data: { session: null }, error: null });
    page.practise();
    await waitFor(async () => expect(await offlineDb.outbox.count()).toBe(1));
    await waitFor(() => expect(hasUnsentWrites(page.queryClient, USER)).toBe(false));
    await settle();
    expect(sent()).toEqual([]);
    expect((await outboxEntries(USER)).map((entry) => entry.id)).toEqual([ID]);
  });

  it("kept through a forced sign-out, it is never another user's to send and goes at its own user's next sign-in", async () => {
    act(() => onlineManager.setOnline(false));
    const page = open();
    page.practise();
    await waitFor(async () => expect(await offlineDb.outbox.count()).toBe(1));
    page.queryClient.clear();
    await act(() => clearOfflineData());
    page.unmount();
    // One that ends as the screen goes, a moment after the sign-out.
    await keepRoutineDayForNextSignIn(USER, today);
    act(() => onlineManager.setOnline(true));
    const other = open('user-2');
    await other.settled();
    await settle();
    expect(other.days()).toBeUndefined();
    expect(sent()).toEqual([]);
    expect((await offlineDb.outbox.toArray()).map((entry) => entry.userId)).toEqual([USER]);
    other.unmount();

    open();
    await waitFor(() => expect(sent()).toEqual([row()]));
    await waitFor(async () => expect(await offlineDb.outbox.count()).toBe(0));
  });
});

describe('loop edits, round trips and lost answers', () => {
  const loop = loopRow('a', { speed_ratio: 1, name: 'Verse' });

  it('a speed typed as a BPM is kept on the device and sent at its exact ratio, after a reload too', async () => {
    answerWith(loop);
    const first = testQueryClient();
    first.setQueryData(loopKeys.forSong(USER, LOOP_SONG_ID), [loop]);
    const { result, unmount } = renderHook(() => useUpdateLoop(LOOP_SONG_ID), {
      wrapper: wrapperFor(first),
    });
    act(() => onlineManager.setOnline(false));
    act(() => result.current.mutate({ loopId: 'a', changes: { speed_ratio: 0.708333 } }));
    await waitFor(async () =>
      expect(await outboxEntries(USER)).toEqual([
        expect.objectContaining({ kind: 'loopEdit', changes: { speed_ratio: 0.708333 } }),
      ]),
    );
    // The page goes before the connection comes back; the next one replays what it left.
    // (This test's module is the same "page", which never replays its own entries, so the
    // entry is handed over as the next page would read it: the same data, from the database.)
    const [stored] = await offlineDb.outbox.toArray();
    unmount();
    first.clear();
    await offlineDb.outbox.clear();
    await offlineDb.outbox.put({ ...stored!, id: 'from-the-last-page' });
    act(() => onlineManager.setOnline(true));
    renderHook(() => useOutboxReplay(), { wrapper: wrapperFor(testQueryClient()) });

    await waitFor(() => expect(loopUpdates()).toEqual([{ speed_ratio: 0.708333 }]));
    await waitFor(async () => expect(await outboxEntries(USER)).toEqual([]));
  });

  it('an edit the server applied but whose answer was lost is sent again with the same values, and settles', async () => {
    answerWith(loop);
    const answer = queryResult.getMockImplementation()!;
    // The server takes it; the answer never arrives.
    queryResult.mockImplementationOnce(async (call) => {
      await answer(call);
      return dropped;
    });
    const queryClient = testQueryClient();
    queryClient.setQueryData(loopKeys.forSong(USER, LOOP_SONG_ID), [loop]);
    const { result } = renderHook(() => useUpdateLoop(LOOP_SONG_ID), {
      wrapper: wrapperFor(queryClient),
    });

    act(() => result.current.mutate({ loopId: 'a', changes: { speed_ratio: 0.8 } }));
    await waitFor(() => expect(result.current.isSuccess).toBe(true), { timeout: 3000 });
    expect(loopUpdates()).toEqual([{ speed_ratio: 0.8 }, { speed_ratio: 0.8 }]);
    expect(
      queryClient.getQueryData<Loop[]>(loopKeys.forSong(USER, LOOP_SONG_ID))?.[0],
    ).toMatchObject({ speed_ratio: 0.8, name: 'Verse' });
    await waitFor(async () => expect(await outboxEntries(USER)).toEqual([]));
  });
});

// Unit 20 Test (13.23, 14.6): the windows the Build note lists, through the hooks.
describe('queued writes while supabase-js has no session, window by window', () => {
  const permissionDenied: FakeResult = {
    data: null,
    error: { message: 'permission denied for table loops', code: '42501' },
  };
  const noSession = {
    data: { session: null },
    error: new AuthRetryableFetchError('Failed to fetch', 0),
  };
  const signedIn = () => ({ data: { session: fakeSession(USER) }, error: null });
  const storeSession = () =>
    localStorage.setItem(FAKE_AUTH_STORAGE_KEY, JSON.stringify(fakeSession(USER)));

  /** No session in memory, one stored, until `sessionBack()`. */
  function loseSession() {
    storeSession();
    let lost = true;
    fakeSupabase.auth.getSession.mockImplementation(async () => (lost ? noSession : signedIn()));
    return () => {
      lost = false;
    };
  }
  const asked = () => fakeSupabase.auth.getSession.mock.calls.length;
  const loopWrites = () =>
    queryResult.mock.calls
      .map(([call]) => call)
      .filter((call) => call.table === 'loops' && opArgs(call, 'update'))
      .map((call) => opArgs(call, 'update')?.[0] as Partial<Loop>);
  const playedWrites = () =>
    queryResult.mock.calls
      .map(([call]) => call)
      .filter((call) => call.table === 'songs' && opArgs(call, 'update'))
      .map((call) => (opArgs(call, 'update')?.[0] as { last_played_at: string }).last_played_at);
  const queuedIds = async () => (await outboxEntries(USER)).map((entry) => entry.id).sort();

  function renderLoopEdit(loop = loopRow('a', { speed_ratio: 1 })) {
    const queryClient = testQueryClient();
    queryClient.setQueryData(loopKeys.forSong(USER, LOOP_SONG_ID), [loop]);
    const view = renderHook(
      () => ({ edit: useUpdateLoop(LOOP_SONG_ID), unsent: useHasUnsentWrites(USER) }),
      { wrapper: wrapperFor(queryClient) },
    );
    const cached = () =>
      queryClient.getQueryData<Loop[]>(loopKeys.forSong(USER, LOOP_SONG_ID))?.[0];
    return { ...view, queryClient, cached };
  }

  it('keeps sign-out off for as long as a write is held back, and lets it go once the write has landed', async () => {
    answerWith(loopRow('a', { speed_ratio: 1 }));
    const sessionBack = loseSession();
    const { result, queryClient } = renderLoopEdit();
    act(() => result.current.edit.mutate({ loopId: 'a', changes: { speed_ratio: 0.5 } }));

    await waitFor(() => expect(result.current.edit.failureCount).toBe(1));
    // Between tries, not only during one: the mutation is pending, and its entry is stored.
    expect(hasUnsentWrites(queryClient, USER)).toBe(true);
    await waitFor(() => expect(result.current.unsent).toBe(true));
    expect(loopWrites()).toEqual([]);

    sessionBack();
    await waitFor(() => expect(result.current.edit.isSuccess).toBe(true), { timeout: 3000 });
    await waitFor(() => expect(result.current.unsent).toBe(false));
    expect(hasUnsentWrites(queryClient, USER)).toBe(false);
    expect(loopWrites()).toEqual([{ speed_ratio: 0.5 }]);
  });

  it('a second edit of the loop made while the first is held back waits behind it, and both land once, in order', async () => {
    answerWith(loopRow('a', { speed_ratio: 1 }));
    const sessionBack = loseSession();
    const { result, cached } = renderLoopEdit();
    act(() => result.current.edit.mutate({ loopId: 'a', changes: { speed_ratio: 0.9 } }));
    await waitFor(() => expect(asked()).toBe(1));
    act(() => result.current.edit.mutate({ loopId: 'a', changes: { speed_ratio: 0.8 } }));
    await waitFor(async () => expect(await queuedIds()).toHaveLength(2));
    await settle();
    // The second hasn't asked for a session of its own: it is behind the first in the queue.
    expect(asked()).toBe(1);
    expect(loopWrites()).toEqual([]);
    expect(cached()?.speed_ratio).toBe(0.8);

    sessionBack();
    await waitFor(() => expect(loopWrites()).toHaveLength(2), { timeout: 3000 });
    expect(loopWrites()).toEqual([{ speed_ratio: 0.9 }, { speed_ratio: 0.8 }]);
    await waitFor(async () => expect(await queuedIds()).toEqual([]));
    expect(cached()?.speed_ratio).toBe(0.8);
  });

  it('going offline while a write is held back pauses its retries, and it lands once when the connection and the session are back', async () => {
    queryResult.mockResolvedValue(ok(null));
    const sessionBack = loseSession();
    const { result } = renderHook(() => useLogSession(), {
      wrapper: wrapperFor(testQueryClient()),
    });
    act(() => result.current.mutate(record('s1')));
    await waitFor(() => expect(result.current.failureCount).toBe(1));

    act(() => onlineManager.setOnline(false));
    await waitFor(() => expect(result.current.isPaused).toBe(true), { timeout: 3000 });
    // Paused, it asks for nothing more and sends nothing.
    expect(asked()).toBe(1);
    expect(sessionInserts()).toEqual([]);
    expect(await queuedIds()).toEqual(['s1']);

    sessionBack();
    act(() => onlineManager.setOnline(true));
    await waitFor(() => expect(result.current.isSuccess).toBe(true), { timeout: 3000 });
    expect(sessionInserts()).toEqual(['s1']);
    await waitFor(async () => expect(await queuedIds()).toEqual([]));
  });

  it("a 42501 with a session in memory is still the server's refusal: the edit fails, rolls back and leaves the outbox", async () => {
    queryResult.mockResolvedValue(permissionDenied);
    const { result, cached } = renderLoopEdit();
    act(() => result.current.edit.mutate({ loopId: 'a', changes: { speed_ratio: 0.5 } }));

    await waitFor(() => expect(result.current.edit.isError).toBe(true));
    expect(result.current.edit.failureCount).toBe(1);
    expect(asked()).toBe(1);
    expect(loopWrites()).toEqual([{ speed_ratio: 0.5 }]);
    expect(cached()?.speed_ratio).toBe(1);
    await waitFor(async () => expect(await queuedIds()).toEqual([]));
    await settle();
    expect(loopWrites()).toHaveLength(1);
  });

  it('a 42501 with a session in memory fails a session log too, sent once', async () => {
    storeSession();
    queryResult.mockResolvedValue(permissionDenied);
    const { result } = renderHook(() => useLogSession(), {
      wrapper: wrapperFor(testQueryClient()),
    });
    act(() => result.current.mutate(record('s1')));
    await waitFor(() => expect(result.current.isError).toBe(true));
    expect(sessionInserts()).toEqual(['s1']);
    await waitFor(async () => expect(await queuedIds()).toEqual([]));
  });

  it('a sign-out the server forces while the write is asking for its session: never sent as nobody, rolled back, and kept for the next sign-in', async () => {
    queryResult.mockResolvedValue(permissionDenied);
    storeSession();
    let answer!: (result: typeof noSession) => void;
    fakeSupabase.auth.getSession.mockReturnValueOnce(
      new Promise<typeof noSession>((resolve) => (answer = resolve)),
    );
    const { result, cached } = renderLoopEdit();
    act(() => result.current.edit.mutate({ loopId: 'a', changes: { speed_ratio: 0.5 } }));
    await waitFor(() => expect(asked()).toBe(1));
    await settle();
    expect(loopWrites()).toEqual([]);
    expect(cached()?.speed_ratio).toBe(0.5);

    // The refresh was refused: supabase-js empties its storage and says SIGNED_OUT (main.tsx
    // then moves the device's generation on), then answers "no session".
    localStorage.removeItem(FAKE_AUTH_STORAGE_KEY);
    void clearOfflineData();
    await act(async () =>
      answer({ data: { session: null }, error: new AuthRetryableFetchError('refused', 400) }),
    );

    // QA fix round 1: it used to go out as nobody for the server's 42501.
    await waitFor(() => expect(result.current.edit.isError).toBe(true));
    expect(result.current.edit.error).toBeInstanceOf(TokenRefusedError);
    expect(loopWrites()).toEqual([]);
    expect(cached()?.speed_ratio).toBe(1);
    await settle();
    expect(await queuedIds()).toHaveLength(1);
  });

  describe('replayed from an earlier page', () => {
    const left: OutboxEntry[] = [
      { kind: 'session', id: 's-left', userId: USER, queuedAt: 1, record: record('s-left') },
      {
        kind: 'loopEdit',
        id: 'e-left',
        userId: USER,
        queuedAt: 2,
        songId: LOOP_SONG_ID,
        loopId: 'a',
        changes: { speed_ratio: 0.7 },
      },
      {
        kind: 'songPlayed',
        id: 'p-left',
        userId: USER,
        queuedAt: 3,
        songId: 'song-9',
        playedAt: '2026-11-26T09:00:00.000Z',
      },
    ];

    it('every kind of entry stays in the outbox while the session is missing, with nothing sent, and lands once each when it is back', async () => {
      await offlineDb.outbox.bulkPut(left);
      answerWith(loopRow('a'));
      const sessionBack = loseSession();
      const queryClient = testQueryClient();
      renderHook(() => useOutboxReplay(), {
        wrapper: wrapperFor(queryClient),
        reactStrictMode: true,
      });

      // Each entry's write has asked for a session and been held back.
      await waitFor(() => expect(asked()).toBe(3));
      await settle();
      expect(sessionInserts()).toEqual([]);
      expect(loopWrites()).toEqual([]);
      expect(playedWrites()).toEqual([]);
      expect(await queuedIds()).toEqual(['e-left', 'p-left', 's-left']);
      expect(hasUnsentWrites(queryClient, USER)).toBe(true);

      sessionBack();
      await waitFor(
        async () => {
          expect(sessionInserts()).toEqual(['s-left']);
          expect(loopWrites()).toEqual([{ speed_ratio: 0.7 }]);
          expect(playedWrites()).toEqual(['2026-11-26T09:00:00.000Z']);
          expect(await queuedIds()).toEqual([]);
        },
        { timeout: 3000 },
      );
      await settle();
      expect(sessionInserts()).toHaveLength(1);
      expect(loopWrites()).toHaveLength(1);
      expect(playedWrites()).toHaveLength(1);
    });

    it('a replayed edit the server refuses with 42501, session in memory, rolls back and leaves the outbox', async () => {
      await offlineDb.outbox.put(left[1]!);
      queryResult.mockImplementation(async (call: QueryCall) =>
        opArgs(call, 'update') ? permissionDenied : ok([loopRow('a', { speed_ratio: 1 })]),
      );
      const queryClient = testQueryClient();
      queryClient.setQueryData(loopKeys.forSong(USER, LOOP_SONG_ID), [
        loopRow('a', { speed_ratio: 1 }),
      ]);
      renderHook(() => useOutboxReplay(), { wrapper: wrapperFor(queryClient) });

      await waitFor(() => expect(loopWrites()).toEqual([{ speed_ratio: 0.7 }]));
      await waitFor(async () => expect(await queuedIds()).toEqual([]));
      await waitFor(() =>
        expect(
          queryClient.getQueryData<Loop[]>(loopKeys.forSong(USER, LOOP_SONG_ID))?.[0]?.speed_ratio,
        ).toBe(1),
      );
      await settle();
      expect(loopWrites()).toHaveLength(1);
    });
  });
});

describe('the outbox while an answered write is being taken out of it (14.6), through the hooks', () => {
  /** The next delete of an outbox row waits `where` the real delete until `release()`. */
  function holdNextDelete(where: 'before' | 'after') {
    const real = offlineDb.outbox.delete.bind(offlineDb.outbox);
    let release!: () => void;
    const gate = new Promise<void>((resolve) => (release = resolve));
    const spy = vi.spyOn(offlineDb.outbox, 'delete').mockImplementationOnce(((id: string) =>
      (async () => {
        if (where === 'before') await gate;
        await real(id);
        if (where === 'after') await gate;
      })()) as never);
    return { spy, release };
  }
  afterEach(() => vi.restoreAllMocks());

  it('a replay mounted again (StrictMode) while the row is still being deleted sends nothing a second time', async () => {
    queryResult.mockResolvedValue(ok(null));
    const queryClient = testQueryClient();
    const { result } = renderHook(() => useLogSession(), { wrapper: wrapperFor(queryClient) });
    const held = holdNextDelete('before');
    act(() => result.current.mutate(record('s1')));
    // Answered: its removal has started, the row is still there.
    await waitFor(() => expect(held.spy).toHaveBeenCalledWith('s1'));
    expect((await outboxEntries(USER)).map((entry) => entry.id)).toEqual(['s1']);

    renderHook(() => useOutboxReplay(), {
      wrapper: wrapperFor(queryClient),
      reactStrictMode: true,
    });
    await settle();
    expect(sessionInserts()).toEqual(['s1']);

    held.release();
    await waitFor(async () => expect(await outboxEntries(USER)).toEqual([]));
    await waitFor(() => expect(result.current.isSuccess).toBe(true));
    await settle();
    expect(sessionInserts()).toEqual(['s1']);
  });

  it('an answered write whose row could not be deleted is not sent again by a replay on this page', async () => {
    queryResult.mockResolvedValue(ok(null));
    const queryClient = testQueryClient();
    const { result } = renderHook(() => useLogSession(), { wrapper: wrapperFor(queryClient) });
    vi.spyOn(offlineDb.outbox, 'delete').mockRejectedValueOnce(new Error('quota'));
    act(() => result.current.mutate(record('s1')));
    await waitFor(() => expect(result.current.isSuccess).toBe(true));
    expect((await outboxEntries(USER)).map((entry) => entry.id)).toEqual(['s1']);

    renderHook(() => useOutboxReplay(), {
      wrapper: wrapperFor(queryClient),
      reactStrictMode: true,
    });
    await settle();
    expect(sessionInserts()).toEqual(['s1']);
  });
});

// 13.05a: a sign-out the server forces (a refresh it refused) used to empty the outbox,
// and what was still on its way was answered as nobody's and dropped without a word.
describe('writes still unsent at a sign-out the server forces', () => {
  const asNobody: FakeResult = {
    data: null,
    error: { message: 'permission denied for table practice_sessions', code: '42501' },
  };
  const queuedIds = async (userId = USER) =>
    (await outboxEntries(userId)).map((entry) => entry.id).sort();

  /** What AuthProvider and main.tsx do on SIGNED_OUT. */
  async function signedOutByTheServer(queryClient: ReturnType<typeof testQueryClient>) {
    queryClient.clear();
    await clearOfflineData();
  }

  it('a session log stays on the device, is sent once when the same user signs in again, and never from another account', async () => {
    let answer!: (result: FakeResult) => void;
    queryResult.mockReturnValueOnce(new Promise<FakeResult>((resolve) => (answer = resolve)));
    const queryClient = testQueryClient();
    const page = renderHook(() => useLogSession(), { wrapper: wrapperFor(queryClient) });
    act(() => page.result.current.mutate(record('s1')));
    await waitFor(() => expect(sessionInserts()).toEqual(['s1']));

    await signedOutByTheServer(queryClient);
    page.unmount();
    // The request still out is answered for a session that no longer exists.
    await act(async () => answer(asNobody));
    await settle();
    expect(await queuedIds()).toEqual(['s1']);

    // Someone else signs in on this device: nothing of the first user's is read or sent.
    queryResult.mockResolvedValue(ok(null));
    const other = renderHook(() => useOutboxReplay(), {
      wrapper: wrapperFor(testQueryClient(), signedInAs('someone-else')),
      reactStrictMode: true,
    });
    await settle();
    expect(sessionInserts()).toEqual(['s1']);
    expect(await queuedIds()).toEqual(['s1']);
    other.unmount();

    // The same user again, on the same page: the kept practice goes, once.
    renderHook(() => useOutboxReplay(), {
      wrapper: wrapperFor(testQueryClient()),
      reactStrictMode: true,
    });
    await waitFor(() => expect(sessionInserts()).toEqual(['s1', 's1']));
    await waitFor(async () => expect(await queuedIds()).toEqual([]));
    await settle();
    expect(sessionInserts()).toEqual(['s1', 's1']);
  });

  it("a loop's speed waiting between tries stays too, and is saved when the user is back", async () => {
    queryResult.mockResolvedValue(dropped);
    const queryClient = testQueryClient();
    queryClient.setQueryData(loopKeys.forSong(USER, LOOP_SONG_ID), [
      loopRow('a', { speed_ratio: 1 }),
    ]);
    const page = renderHook(() => useUpdateLoop(LOOP_SONG_ID), {
      wrapper: wrapperFor(queryClient),
    });
    act(() => page.result.current.mutate({ loopId: 'a', changes: { speed_ratio: 0.8 } }));
    await waitFor(() => expect(loopUpdates()).toEqual([{ speed_ratio: 0.8 }]));
    expect(await queuedIds()).toHaveLength(1);

    await signedOutByTheServer(queryClient);
    page.unmount();
    // Its next try, a second later, goes out with no session and is refused.
    queryResult.mockResolvedValue(asNobody);
    await waitFor(() => expect(loopUpdates()).toHaveLength(2), { timeout: 3000 });
    await settle();
    expect(await queuedIds()).toHaveLength(1);

    answerWith(loopRow('a', { speed_ratio: 1 }));
    renderHook(() => useOutboxReplay(), { wrapper: wrapperFor(testQueryClient()) });
    await waitFor(() => expect(loopUpdates()).toHaveLength(3));
    expect(loopUpdates()[2]).toEqual({ speed_ratio: 0.8 });
    await waitFor(async () => expect(await queuedIds()).toEqual([]));
  });

  // 20 batch 6 Test. "Never under another account", on the hardest path: the first user's
  // write is still retrying in this page's memory when someone else signs in on it, so its
  // next try goes out with the second user's token.
  describe('the first user’s write still retrying in memory when another user signs in on the same page', () => {
    const noSuchRow: FakeResult = {
      data: null,
      error: { message: 'JSON object requested, multiple (or no) rows returned', code: 'PGRST116' },
    };
    const filtersOf = (call: QueryCall) =>
      call.ops.filter((op) => op.method === 'eq').map((op) => op.args as [string, string]);
    const loopWriteCalls = () =>
      queryResult.mock.calls
        .map(([call]) => call)
        .filter((call) => call.table === 'loops' && opArgs(call, 'update'));

    it("a loop's speed is sent again only as its own user's (so the server changes nothing), is kept for them, and doesn't hold up the other user", async () => {
      queryResult.mockResolvedValue(dropped);
      const queryClient = testQueryClient();
      queryClient.setQueryData(loopKeys.forSong(USER, LOOP_SONG_ID), [
        loopRow('a', { speed_ratio: 1 }),
      ]);
      const page = renderHook(() => useUpdateLoop(LOOP_SONG_ID), {
        wrapper: wrapperFor(queryClient),
      });
      act(() => page.result.current.mutate({ loopId: 'a', changes: { speed_ratio: 0.8 } }));
      await waitFor(() => expect(loopWriteCalls()).toHaveLength(1));
      await signedOutByTheServer(queryClient);
      page.unmount();

      // The other user is signed in on this page, with nothing of their own unsent.
      // What row-level security answers a write that names another user's row: no row.
      queryResult.mockResolvedValue(noSuchRow);
      const theirClient = testQueryClient();
      const theirs = renderHook(
        () => {
          useOutboxReplay();
          return useHasUnsentWrites('someone-else');
        },
        { wrapper: wrapperFor(theirClient, signedInAs('someone-else')) },
      );

      // The old send's next try, a second later, under whatever session the page now has.
      await waitFor(() => expect(loopWriteCalls()).toHaveLength(2), { timeout: 3000 });
      for (const call of loopWriteCalls()) {
        expect(filtersOf(call)).toEqual(
          expect.arrayContaining([
            ['id', 'a'],
            ['user_id', USER],
          ]),
        );
        expect(filtersOf(call)).not.toContainEqual(['user_id', 'someone-else']);
      }
      await settle();
      // Kept for its own user, never read or counted for the other.
      expect(await queuedIds()).toHaveLength(1);
      expect(await queuedIds('someone-else')).toEqual([]);
      expect(theirs.result.current).toBe(false);
      expect(hasUnsentWrites(theirClient, 'someone-else')).toBe(false);
      expect(loopWriteCalls()).toHaveLength(2);
    });

    it("a practice session is sent again only with its own user's id on the row, and is kept for them", async () => {
      queryResult.mockResolvedValue(dropped);
      const queryClient = testQueryClient();
      const page = renderHook(() => useLogSession(), {
        wrapper: wrapperFor(queryClient, signedInAs(USER)),
      });
      act(() => page.result.current.mutate(record('s1')));
      await waitFor(() => expect(sessionInserts()).toEqual(['s1']));
      await signedOutByTheServer(queryClient);
      page.unmount();

      queryResult.mockResolvedValue(asNobody);
      renderHook(() => useOutboxReplay(), {
        wrapper: wrapperFor(testQueryClient(), signedInAs('someone-else')),
      });
      await waitFor(() => expect(sessionInserts().length).toBeGreaterThanOrEqual(2), {
        timeout: 3000,
      });
      const rows = queryResult.mock.calls
        .map(([call]) => opArgs(call, 'upsert')?.[0] as { id: string; user_id: string } | undefined)
        .filter((row) => row !== undefined);
      expect(rows.map((row) => row.user_id)).toEqual(rows.map(() => USER));
      await settle();
      expect(await queuedIds()).toEqual(['s1']);
      expect(await queuedIds('someone-else')).toEqual([]);
    });
  });

  // Known gap (20 batch 6 Build), pinned: the same user back on the same page before the old
  // send's next try. The replay sends the kept entry and the old send goes too; both carry
  // the same value, and the row goes once, with the replay's answer.
  it('the same user back on the same page within the retry’s wait: sent by the replay and by the old send, the same value both times, and gone from the outbox once', async () => {
    queryResult.mockResolvedValue(dropped);
    const queryClient = testQueryClient();
    queryClient.setQueryData(loopKeys.forSong(USER, LOOP_SONG_ID), [
      loopRow('a', { speed_ratio: 1 }),
    ]);
    const page = renderHook(() => useUpdateLoop(LOOP_SONG_ID), {
      wrapper: wrapperFor(queryClient),
    });
    act(() => page.result.current.mutate({ loopId: 'a', changes: { speed_ratio: 0.8 } }));
    await waitFor(() => expect(loopUpdates()).toHaveLength(1));
    await signedOutByTheServer(queryClient);
    page.unmount();

    answerWith(loopRow('a', { speed_ratio: 1 }));
    renderHook(() => useOutboxReplay(), { wrapper: wrapperFor(testQueryClient()) });
    await waitFor(() => expect(loopUpdates()).toHaveLength(3), { timeout: 3000 });
    expect(loopUpdates()).toEqual([
      { speed_ratio: 0.8 },
      { speed_ratio: 0.8 },
      { speed_ratio: 0.8 },
    ]);
    await waitFor(async () => expect(await queuedIds()).toEqual([]));
    await settle();
    expect(loopUpdates()).toHaveLength(3);
  });

  // Known gap (Unit 11's accepted replay risk, with a longer wait now that entries outlive a
  // sign-out), pinned: a kept speed is sent as it was queued, however old, over whatever
  // another device has saved since.
  it('a kept entry replayed weeks later still sends its old value, over a newer one saved elsewhere', async () => {
    const weeksAgo = Date.now() - 21 * 24 * 60 * 60 * 1000;
    await offlineDb.outbox.put({
      kind: 'loopEdit',
      id: 'old-speed',
      userId: USER,
      queuedAt: weeksAgo,
      songId: LOOP_SONG_ID,
      loopId: 'a',
      changes: { speed_ratio: 0.6 },
    });
    // The server's row has moved on: 90%, saved on another device last week.
    answerWith(loopRow('a', { speed_ratio: 0.9 }));
    renderHook(() => useOutboxReplay(), { wrapper: wrapperFor(testQueryClient()) });
    await waitFor(() => expect(loopUpdates()).toEqual([{ speed_ratio: 0.6 }]));
    await waitFor(async () => expect(await queuedIds()).toEqual([]));
  });

  // 20 batch 6, bug 1 of its Test stage: while practising, the queued write is what meets a
  // dead session first (reads are cached, a write goes out at once). auth-js keeps a session
  // whose stored token hasn't expired by this device's clock, so nothing had signed the
  // device out when the write failed for good: its hold was still good, its row was
  // deleted, and the practice was gone. Now the write signs the device out first.
  describe('when the queued write is the first to meet the dead session', () => {
    const tokenRefused: FakeResult = {
      data: null,
      error: { message: 'JWT expired', code: 'PGRST303' },
    };
    const refreshRefused = {
      data: { session: null, user: null },
      error: new AuthApiError('Invalid Refresh Token', 400, 'refresh_token_not_found'),
    };
    const storeSession = () =>
      localStorage.setItem(FAKE_AUTH_STORAGE_KEY, JSON.stringify(fakeSession(USER)));
    /** As auth-js and AuthProvider do: the session leaves storage, then the caches and the device's data go. */
    const signOutClears = (queryClient: ReturnType<typeof testQueryClient>) =>
      fakeSupabase.auth.signOut.mockImplementation(async () => {
        localStorage.removeItem(FAKE_AUTH_STORAGE_KEY);
        fakeSupabase.auth.getSession.mockResolvedValue({ data: { session: null }, error: null });
        await signedOutByTheServer(queryClient);
        return { error: null };
      });

    it('a practice session refused for its token, with the refresh refused too, signs the device out and is kept for the next sign-in', async () => {
      storeSession();
      queryResult.mockResolvedValue(tokenRefused);
      fakeSupabase.auth.refreshSession.mockResolvedValue(refreshRefused);
      const queryClient = testQueryClient();
      signOutClears(queryClient);
      const page = renderHook(() => useLogSession(), { wrapper: wrapperFor(queryClient) });
      act(() => page.result.current.mutate(record('s1')));
      await waitFor(() =>
        expect(fakeSupabase.auth.signOut).toHaveBeenCalledExactlyOnceWith({ scope: 'local' }),
      );
      await settle();
      await settle();
      expect(await queuedIds()).toEqual(['s1']);
      // Sent once, never again from this page, and nothing of it is left to show as a
      // failed save: the sign-out took the mutation cache before the write failed.
      expect(sessionInserts()).toEqual(['s1']);
      expect(queryClient.getMutationCache().getAll()).toEqual([]);
      expect(hasUnsentWrites(queryClient, USER)).toBe(false);
      page.unmount();

      // The same user signs in again: the session is sent, once, and its row goes.
      queryResult.mockResolvedValue(ok(null));
      fakeSupabase.auth.getSession.mockResolvedValue({
        data: { session: fakeSession(USER) },
        error: null,
      });
      renderHook(() => useOutboxReplay(), { wrapper: wrapperFor(testQueryClient()) });
      await waitFor(() => expect(sessionInserts()).toEqual(['s1', 's1']));
      await waitFor(async () => expect(await queuedIds()).toEqual([]));
    });

    it('a loop speed refused the same way is kept too, with the edits queued behind it, and none is put back into the cleared cache', async () => {
      storeSession();
      // A token refusal while signed in; once signed out, the server's answer to nobody.
      queryResult.mockImplementation(async () =>
        localStorage.getItem(FAKE_AUTH_STORAGE_KEY) === null ? asNobody : tokenRefused,
      );
      fakeSupabase.auth.refreshSession.mockResolvedValue(refreshRefused);
      const queryClient = testQueryClient();
      signOutClears(queryClient);
      queryClient.setQueryData(loopKeys.forSong(USER, LOOP_SONG_ID), [
        loopRow('a', { speed_ratio: 1 }),
      ]);
      const page = renderHook(() => useUpdateLoop(LOOP_SONG_ID), {
        wrapper: wrapperFor(queryClient),
      });
      act(() => page.result.current.mutate({ loopId: 'a', changes: { speed_ratio: 0.9 } }));
      act(() => page.result.current.mutate({ loopId: 'a', changes: { speed_ratio: 0.8 } }));
      // The second waits its turn behind the first (one scope). By then the device is signed
      // out, so it is sent by nobody (QA fix round 1) and fails as the first did.
      await waitFor(() => expect(fakeSupabase.auth.signOut).toHaveBeenCalledTimes(1));
      await settle();
      await settle();
      expect(loopUpdates()).toHaveLength(1);
      expect(fakeSupabase.auth.signOut).toHaveBeenCalledTimes(1);
      expect(fakeSupabase.auth.refreshSession).toHaveBeenCalledTimes(1);
      expect(await queuedIds()).toHaveLength(2);
      expect(queryClient.getQueryData(loopKeys.forSong(USER, LOOP_SONG_ID))).toBeUndefined();
    });

    // Copilot review on #43: the sign-out itself can fail with the session still stored
    // (auth-js answers an error, or throws). The writes were told "signed out" all the
    // same, failed for good under holds that were still good, and their rows were deleted
    // with the user still signed in.
    it.each([
      ['rejects', () => Promise.reject(new Error('lock timed out'))],
      ['answers an error', () => Promise.resolve({ error: { message: 'no' } })],
    ])(
      'a sign-out that %s before the device is signed out: the write that asked for it and one that joined are held for their retries, kept, and land signed in',
      async (_how, failedSignOut) => {
        storeSession();
        queryResult.mockImplementation(async (call: QueryCall) =>
          opArgs(call, 'update') || opArgs(call, 'upsert') ? tokenRefused : ok([loopRow('a')]),
        );
        fakeSupabase.auth.refreshSession.mockResolvedValue(refreshRefused);
        let fail!: () => void;
        const failing = new Promise<void>((resolve) => (fail = resolve));
        fakeSupabase.auth.signOut.mockImplementation(async () => {
          await failing;
          return failedSignOut();
        });
        const queryClient = testQueryClient();
        queryClient.setQueryData(loopKeys.forSong(USER, LOOP_SONG_ID), [
          loopRow('a', { speed_ratio: 1 }),
        ]);
        const page = renderHook(
          () => ({ log: useLogSession(), edit: useUpdateLoop(LOOP_SONG_ID) }),
          { wrapper: wrapperFor(queryClient) },
        );
        act(() => page.result.current.log.mutate(record('s1')));
        act(() => page.result.current.edit.mutate({ loopId: 'a', changes: { speed_ratio: 0.9 } }));
        // Both were refused, and both asked: one started the sign-out, the other joined it.
        await waitFor(() => expect(sessionInserts()).toHaveLength(1));
        await waitFor(() => expect(loopUpdates()).toHaveLength(1));
        await waitFor(() => expect(fakeSupabase.auth.signOut).toHaveBeenCalledTimes(1));
        await settle();
        await act(async () => fail());
        await settle();
        await settle();

        // Still signed in, so neither write may have been called refused.
        expect(localStorage.getItem(FAKE_AUTH_STORAGE_KEY)).not.toBeNull();
        expect(page.result.current.log.isError).toBe(false);
        expect(page.result.current.edit.isError).toBe(false);
        expect(await queuedIds()).toHaveLength(2);
        expect(hasUnsentWrites(queryClient, USER)).toBe(true);
        expect(
          queryClient.getQueryData<Loop[]>(loopKeys.forSong(USER, LOOP_SONG_ID))?.[0]?.speed_ratio,
        ).toBe(0.9);

        // Their retries, a second later, with a token the server takes.
        answerWith(loopRow('a', { speed_ratio: 1 }));
        await waitFor(
          () => {
            expect(page.result.current.log.isSuccess).toBe(true);
            expect(page.result.current.edit.isSuccess).toBe(true);
          },
          { timeout: 3000 },
        );
        await waitFor(async () => expect(await queuedIds()).toEqual([]));
      },
    );

    // Bug 2 (same module): what counts as the server's refusal of the session. A refresh
    // auth-js discarded because another tab refreshed first, and one the auth server
    // rate-limited, are neither: the write waits for its retries, signed in.
    it.each([
      ['another tab refreshed first (discarded by auth-js)', new AuthRefreshDiscardedError()],
      [
        'the auth server is rate limiting (429)',
        new AuthApiError('Request rate limit reached', 429, 'over_request_rate_limit'),
      ],
    ])(
      'a session whose refresh failed because %s is not dropped, and lands at its next try',
      async (_case, error) => {
        storeSession();
        queryResult.mockResolvedValueOnce(tokenRefused).mockResolvedValue(ok(null));
        fakeSupabase.auth.refreshSession.mockResolvedValue({
          data: { session: null, user: null },
          error,
        });
        const queryClient = testQueryClient();
        const page = renderHook(() => useLogSession(), { wrapper: wrapperFor(queryClient) });
        act(() => page.result.current.mutate(record('s1')));
        await waitFor(() => expect(sessionInserts()).toEqual(['s1']));
        await settle();
        await settle();
        // Still pending, still on the device, still signed in.
        expect(page.result.current.isError).toBe(false);
        expect(await queuedIds()).toEqual(['s1']);
        expect(hasUnsentWrites(queryClient, USER)).toBe(true);
        expect(fakeSupabase.auth.signOut).not.toHaveBeenCalled();

        // Its retry, a second later, with whatever token is stored by then.
        await waitFor(() => expect(page.result.current.isSuccess).toBe(true), { timeout: 3000 });
        expect(sessionInserts()).toEqual(['s1', 's1']);
        await waitFor(async () => expect(await queuedIds()).toEqual([]));
      },
    );

    // Known gap (fixes after Test), pinned: the refresh works and the new token is refused
    // as well. Nothing the app can see says the session is over, so nobody is signed out,
    // the hold is still good, and the write fails for good and takes its row. It needs the
    // API and the auth server to disagree (a signing key being rotated, clocks apart), which
    // would pass: a kept row could have been sent later. The user is told, by the write's
    // own failure. It is not a deleted user's token: the auth server refuses that refresh,
    // which is the sign-out above.
    it('a session refused with a new token too is lost: failed for good, its row deleted, nobody signed out', async () => {
      storeSession();
      queryResult.mockResolvedValue(tokenRefused);
      const queryClient = testQueryClient();
      const page = renderHook(() => useLogSession(), { wrapper: wrapperFor(queryClient) });
      act(() => page.result.current.mutate(record('s1')));
      await waitFor(() => expect(page.result.current.isError).toBe(true));
      expect(failureKind(page.result.current.error)).toBe('signIn');
      await waitFor(async () => expect(await queuedIds()).toEqual([]));
      // Before the refresh and after it, and never again.
      await settle();
      expect(sessionInserts()).toEqual(['s1', 's1']);
      expect(fakeSupabase.auth.refreshSession).toHaveBeenCalledTimes(1);
      expect(fakeSupabase.auth.signOut).not.toHaveBeenCalled();
      expect(localStorage.getItem(FAKE_AUTH_STORAGE_KEY)).not.toBeNull();
      expect(hasUnsentWrites(queryClient, USER)).toBe(false);
    });

    // The other side of the line: a refusal of the write itself, with a live session, is
    // still final and still takes its row (batch 2's rule), and signs nobody out.
    it.each([
      ['a missing grant (42501)', { message: 'permission denied', code: '42501' }],
      ['a failed check (23514)', { message: 'nope', code: '23514' }],
    ])(
      'a session the server refuses for %s still fails, leaves the outbox and signs nobody out',
      async (_case, error) => {
        storeSession();
        queryResult.mockResolvedValue({ data: null, error });
        const page = renderHook(() => useLogSession(), { wrapper: wrapperFor(testQueryClient()) });
        act(() => page.result.current.mutate(record('s1')));
        await waitFor(() => expect(page.result.current.isError).toBe(true));
        await waitFor(async () => expect(await queuedIds()).toEqual([]));
        expect(fakeSupabase.auth.refreshSession).not.toHaveBeenCalled();
        expect(fakeSupabase.auth.signOut).not.toHaveBeenCalled();
        expect(sessionInserts()).toEqual(['s1']);
      },
    );
  });

  // Copilot review on #43: the replay's hold is from the read, the mutation's own from its
  // onMutate a moment later. Signed out in between, the mutation's hold used to be taken
  // under the next sign-in: a good one, so the send's failure as nobody's deleted the row.
  it('a sign-out between the replay reading the outbox and its sends queueing themselves: nothing is sent, and every kind of entry is kept for the next sign-in', async () => {
    const left: OutboxEntry[] = [
      { kind: 'session', id: 's-left', userId: USER, queuedAt: 1, record: record('s-left') },
      {
        kind: 'loopEdit',
        id: 'e-left',
        userId: USER,
        queuedAt: 2,
        songId: LOOP_SONG_ID,
        loopId: 'a',
        changes: { speed_ratio: 0.7 },
      },
      {
        kind: 'songPlayed',
        id: 'p-left',
        userId: USER,
        queuedAt: 3,
        songId: 'song-9',
        playedAt: '2026-11-26T09:00:00.000Z',
      },
    ];
    const writes = () =>
      queryResult.mock.calls
        .map(([call]) => call)
        .filter((call) => opArgs(call, 'update') ?? opArgs(call, 'upsert'))
        .map((call) => call.table);
    await offlineDb.outbox.bulkPut(left);
    queryResult.mockResolvedValue(asNobody);
    // The mutation cache's own onMutate runs after the replay has started a send and before
    // that send's onMutate: the first one through signs the device out there.
    let signedOut = false;
    const queryClient = new QueryClient({
      defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
      mutationCache: new MutationCache({
        onMutate: () => {
          if (signedOut) return;
          signedOut = true;
          localStorage.removeItem(FAKE_AUTH_STORAGE_KEY);
          fakeSupabase.auth.getSession.mockResolvedValue({ data: { session: null }, error: null });
          void signedOutByTheServer(queryClient);
        },
      }),
    });
    const page = renderHook(() => useOutboxReplay(), { wrapper: wrapperFor(queryClient) });

    await waitFor(() => expect(signedOut).toBe(true));
    await waitFor(() => expect(fakeSupabase.auth.getSession).toHaveBeenCalledTimes(3));
    await settle();
    await settle();
    expect(writes()).toEqual([]);
    expect(await queuedIds()).toEqual(['e-left', 'p-left', 's-left']);
    page.unmount();

    // The same user signs in again: each is sent, once, and its row goes.
    answerWith(loopRow('a'));
    fakeSupabase.auth.getSession.mockResolvedValue({
      data: { session: fakeSession(USER) },
      error: null,
    });
    renderHook(() => useOutboxReplay(), { wrapper: wrapperFor(testQueryClient()) });
    await waitFor(async () => expect(await queuedIds()).toEqual([]));
    expect(writes().sort()).toEqual(['loops', 'practice_sessions', 'songs']);
  });

  // Copilot review on #43, the sweep: another tab signs the device out. The session leaves
  // storage at once, for every tab; this tab hears SIGNED_OUT a moment later, and until it
  // does its holds are still good ones. A write that fails in that moment for want of anyone
  // signed in has no answer from the server, so its row must stay.
  it('a write that finds nobody signed in before this page has heard of the sign-out (another tab did it) is kept, whoever else holds it', async () => {
    const queryClient = testQueryClient();
    const page = renderHook(() => useLogSession(), { wrapper: wrapperFor(queryClient) });
    // The tracker's own hold of the session, let go once the send has settled.
    const trackers = queueSession(USER, record('s1'), offlineGeneration());
    await trackers.stored;
    localStorage.removeItem(FAKE_AUTH_STORAGE_KEY);
    fakeSupabase.auth.getSession.mockResolvedValue({ data: { session: null }, error: null });

    act(() => page.result.current.mutate(record('s1')));
    await waitFor(() => expect(page.result.current.isError).toBe(true));
    expect(page.result.current.error).toBeInstanceOf(TokenRefusedError);
    await trackers.release();
    await settle();
    expect(sessionInserts()).toEqual([]);
    expect(await queuedIds()).toEqual(['s1']);

    // SIGNED_OUT arrives, the user signs in again here, and the replay sends it.
    await signedOutByTheServer(queryClient);
    page.unmount();
    fakeSupabase.auth.getSession.mockResolvedValue({
      data: { session: fakeSession(USER) },
      error: null,
    });
    queryResult.mockResolvedValue(ok(null));
    renderHook(() => useOutboxReplay(), { wrapper: wrapperFor(testQueryClient()) });
    await waitFor(() => expect(sessionInserts()).toEqual(['s1']));
    await waitFor(async () => expect(await queuedIds()).toEqual([]));
  });

  // A screen still mounted in the moment after a sign-out (the guard hasn't unmounted it
  // yet) can start a write: an effect, a press already on its way. Its hold belongs to the
  // sign-in the screen opened under, so it is void, and the row is kept.
  it('a write started by a screen that outlived its sign-out by a moment is kept for the next sign-in, not held as the next one’s', async () => {
    const queryClient = testQueryClient();
    queryClient.setQueryData(loopKeys.forSong(USER, LOOP_SONG_ID), [
      loopRow('a', { speed_ratio: 1 }),
    ]);
    const page = renderHook(() => ({ log: useLogSession(), edit: useUpdateLoop(LOOP_SONG_ID) }), {
      wrapper: wrapperFor(queryClient),
    });
    localStorage.removeItem(FAKE_AUTH_STORAGE_KEY);
    fakeSupabase.auth.getSession.mockResolvedValue({ data: { session: null }, error: null });
    await clearOfflineData();

    act(() => page.result.current.log.mutate(record('s1')));
    act(() => page.result.current.edit.mutate({ loopId: 'a', changes: { speed_ratio: 0.9 } }));
    await waitFor(() => expect(page.result.current.log.isError).toBe(true));
    await waitFor(() => expect(page.result.current.edit.isError).toBe(true));
    await settle();
    expect(sessionInserts()).toEqual([]);
    expect(loopUpdates()).toEqual([]);
    expect(await queuedIds()).toHaveLength(2);
    // Nobody on the page claims them: the same user's replay, back on this page, takes both.
    expect(await takeLeftoverOutboxEntries(USER)).toHaveLength(2);
  });

  // Known gap (20 batch 6 Build), pinned: "Sign out anyway" deletes the rows, but a write
  // this page still has in memory goes on trying. If the same user signs in again on this
  // page first, it lands after all: they were told it would be lost and it wasn't. It can
  // only ever go as its own user's (the cases above), so never to another account.
  it('after "Sign out anyway", a write still retrying in memory lands when the same user is back on this page, though its row was deleted', async () => {
    queryResult.mockResolvedValue(dropped);
    const queryClient = testQueryClient();
    queryClient.setQueryData(loopKeys.forSong(USER, LOOP_SONG_ID), [
      loopRow('a', { speed_ratio: 1 }),
    ]);
    const page = renderHook(() => useUpdateLoop(LOOP_SONG_ID), {
      wrapper: wrapperFor(queryClient),
    });
    act(() => page.result.current.mutate({ loopId: 'a', changes: { speed_ratio: 0.8 } }));
    await waitFor(() => expect(loopUpdates()).toHaveLength(1));

    // What the confirm does once the device is signed out (useSignOut, AuthProvider).
    await signedOutByTheServer(queryClient);
    await discardUnsentWrites(USER);
    page.unmount();
    expect(await queuedIds()).toEqual([]);

    // The same user again, on this page: the replay has nothing, the old send still goes.
    answerWith(loopRow('a', { speed_ratio: 1 }));
    renderHook(() => useOutboxReplay(), { wrapper: wrapperFor(testQueryClient()) });
    await waitFor(() => expect(loopUpdates()).toHaveLength(2), { timeout: 3000 });
    expect(loopUpdates()[1]).toEqual({ speed_ratio: 0.8 });
    await settle();
    expect(loopUpdates()).toHaveLength(2);
    expect(await queuedIds()).toEqual([]);
  });
});
