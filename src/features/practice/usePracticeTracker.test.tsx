import { AuthRetryableFetchError } from '@supabase/supabase-js';
import { act, renderHook, waitFor } from '@testing-library/react';
import { onlineManager } from '@tanstack/react-query';
import { clearOfflineData } from '@/features/offline/offlineData';
import { offlineDb, type OutboxEntry } from '@/features/offline/offlineDb';
import { outboxEntries } from '@/features/offline/outbox';
import { useOutboxReplay } from '@/features/offline/useOutboxReplay';
import { hasUnsentWrites, useHasUnsentWrites } from '@/features/offline/unsentWrites';
import { loopKeys } from '@/features/loops/loopKeys';
import { songKeys } from '@/features/library/useSongs';
import {
  FAKE_AUTH_STORAGE_KEY,
  fakeSession,
  fakeSupabase,
  opArgs,
  queryResult,
  resetFakeSupabase,
  type FakeResult,
} from '@/test/fakeSupabase';
import { loopPlayer, usePlayerSnapshot } from '@/test/loopPlayer';
import { settle, signedInAs, testQueryClient, wrapperFor } from '@/test/render';
import { sessionKeys } from './sessionKeys';
import type { PracticeSession } from './sessions';
import type { TrackedRecord } from './sessionTracker';
import type { WholeSong } from './trackerFeed';
import { usePracticeTracker } from './usePracticeTracker';

vi.mock('@/lib/supabase', async () => (await import('@/test/fakeSupabase')).fakeSupabaseModule);

const T0 = Date.parse('2026-11-23T18:00:00.000Z');
const USER = 'user-1';

const ok: FakeResult = { data: null, error: null };
const offline: FakeResult = { data: null, error: { message: 'offline' } };
const fetchMock = vi.fn<typeof fetch>();

/** Every practice_sessions row sent through supabase-js so far. */
const logged = () =>
  queryResult.mock.calls
    .map(([call]) => call)
    .filter((call) => call.table === 'practice_sessions' && opArgs(call, 'upsert'))
    .map((call) => opArgs(call, 'upsert')?.[0] as Record<string, unknown>);

/** Every row sent with keepalive so far. */
const keptAlive = () =>
  fetchMock.mock.calls.map(([, init]) => {
    expect(init).toMatchObject({ keepalive: true });
    return JSON.parse(init?.body as string) as Record<string, unknown>;
  });

function setVisibility(state: 'visible' | 'hidden') {
  Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => state });
  act(() => {
    document.dispatchEvent(new Event('visibilitychange'));
  });
}

/** `pagehide` as the page is left or put in the back/forward cache, `pageshow` as it comes back. */
function firePageEvent(type: 'pagehide' | 'pageshow') {
  act(() => {
    window.dispatchEvent(new Event(type));
  });
}

/** The tracker over a real player, as the song page wires it; the loop is a prop. */
function renderTracker(
  initialLoopId: string | null = 'loop-a',
  { strict = false }: { strict?: boolean } = {},
) {
  const { engine, player } = loopPlayer();
  const queryClient = testQueryClient();
  const hook = renderHook(
    ({ loopId }: { loopId: string | null }) =>
      usePracticeTracker(player, usePlayerSnapshot(player), loopId),
    {
      wrapper: wrapperFor(queryClient, signedInAs(USER)),
      initialProps: { loopId: initialLoopId },
      // Mounts, cleans up and mounts again, as the app does in development.
      reactStrictMode: strict,
    },
  );
  /** Moves the clock; nothing else is on a timer. */
  const seconds = (count: number) => vi.setSystemTime(Date.now() + count * 1000);
  const play = () =>
    act(() => {
      player.play();
      engine.fire('stateChanged', { playing: true });
    });
  const pause = () =>
    act(() => {
      player.pause();
      engine.fire('stateChanged', { playing: false });
    });
  /** Starts playing and lets that many seconds pass, still playing. */
  const playOn = (count: number) => {
    play();
    seconds(count);
  };
  const playFor = (count: number) => {
    playOn(count);
    pause();
  };
  const loopBars5To8 = () =>
    act(() => {
      player.setRange({ startBar: 5, endBar: 8 });
      player.setLooping(true);
    });
  /** The loop reaches its end and wraps, that many times. */
  const finishPasses = (count: number) => {
    for (let pass = 0; pass < count; pass++) act(() => engine.fire('finished', undefined));
  };
  const historyKey = sessionKeys.forLoop(USER, 'loop-a');
  return {
    engine,
    player,
    queryClient,
    hook,
    /** What the hook returns now. */
    tracker: () => hook.result.current,
    seconds,
    play,
    pause,
    playOn,
    playFor,
    loopBars5To8,
    finishPasses,
    /** Loop A's history as an opened, empty one, so a logged session has a cache to join. */
    cacheEmptyHistory: () => queryClient.setQueryData<PracticeSession[]>(historyKey, []),
    cachedHistory: () => queryClient.getQueryData<PracticeSession[]>(historyKey),
    isInvalidated: (queryKey: readonly unknown[]) =>
      queryClient.getQueryState(queryKey)?.isInvalidated,
  };
}

beforeEach(() => {
  resetFakeSupabase();
  queryResult.mockResolvedValue(ok);
  fetchMock.mockReset().mockResolvedValue(new Response(null, { status: 201 }));
  vi.stubGlobal('fetch', fetchMock);
  // Only the clock: TanStack Query and Testing Library keep their real timers.
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(T0);
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  Reflect.deleteProperty(document, 'visibilityState');
});

describe('logging on stop', () => {
  it('times only the requested loop across a pedal detour, even for short intervals', () => {
    const view = renderTracker();
    const target = { kind: 'loop', loopId: 'loop-a' } as const;
    view.playOn(7);
    view.hook.rerender({ loopId: 'loop-b' });
    view.seconds(10);
    expect(view.tracker().eligibleMs(target)).toBe(7000);
    view.hook.rerender({ loopId: 'loop-a' });
    view.seconds(4);
    view.pause();
    expect(view.tracker().eligibleMs(target)).toBe(11000);
    expect(view.tracker().eligibleMs()).toBe(21000);
    expect(logged()).toEqual([]);
  });
  it('a minute of loop practice is one session with its start, duration, speed and passes', async () => {
    const view = renderTracker();
    act(() => view.player.setSpeed(0.855556));
    view.loopBars5To8();
    view.play();
    view.finishPasses(6);
    view.seconds(60);
    view.pause();

    await waitFor(() => expect(view.tracker().lastLogged).not.toBeNull());

    expect(logged()).toEqual([
      {
        id: expect.stringMatching(/^[0-9a-f-]{36}$/) as string,
        user_id: USER,
        loop_id: 'loop-a',
        started_at: '2026-11-23T18:00:00.000Z',
        duration_seconds: 60,
        speed_ratio: 0.855556,
        repeats: 6,
      },
    ]);
    expect(view.tracker().lastLogged).toMatchObject({ durationSeconds: 60 });
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('logs nothing in jam mode', async () => {
    const view = renderTracker(null);

    view.playFor(120);
    await Promise.resolve();

    expect(logged()).toEqual([]);
  });

  it('keeps a stop under 30 seconds and adds the next stretch to it', async () => {
    const view = renderTracker();
    view.playFor(20);
    expect(logged()).toEqual([]);

    view.seconds(300);
    view.playFor(15);

    await waitFor(() => expect(logged()).toHaveLength(1));
    expect(logged()[0]).toMatchObject({
      started_at: '2026-11-23T18:00:00.000Z',
      duration_seconds: 35,
    });
  });

  it('gives each session its own id', async () => {
    const view = renderTracker();
    view.playFor(40);
    view.playFor(50);

    await waitFor(() => expect(logged()).toHaveLength(2));
    expect(logged()[0]!.id).not.toBe(logged()[1]!.id);
    expect(logged().map((row) => row.duration_seconds)).toEqual([40, 50]);
  });

  it('leaves out a count-in, and does not end the session at one', async () => {
    const view = renderTracker();
    act(() => {
      view.player.setCountInBars(1);
      view.player.setCountInMode('every_repeat');
    });
    view.loopBars5To8();
    act(() => view.player.play());
    expect(view.player.getSnapshot().status).toBe('countingIn');
    view.seconds(2);
    act(() => view.engine.fire('stateChanged', { playing: true }));
    view.seconds(20);
    // The pass ends: the service counts in again before the repeat.
    act(() => {
      view.engine.fire('finished', undefined);
      view.engine.fire('stateChanged', { playing: false });
    });
    expect(view.player.getSnapshot().status).toBe('countingIn');
    view.seconds(2);
    act(() => view.engine.fire('stateChanged', { playing: true }));
    view.seconds(20);
    expect(logged()).toEqual([]);

    view.pause();

    await waitFor(() => expect(logged()).toHaveLength(1));
    expect(logged()[0]).toMatchObject({
      started_at: '2026-11-23T18:00:02.000Z',
      duration_seconds: 40,
      repeats: 1,
    });
  });
});

describe('leaving the loop', () => {
  it('for another loop logs the first at the speed it was played at', async () => {
    const view = renderTracker('loop-a');
    act(() => view.player.setSpeed(0.6));
    view.playOn(45);

    // "Play loop" on B: its saved speed and the new loop arrive in one render.
    act(() => {
      view.player.setSpeed(1.1);
      view.hook.rerender({ loopId: 'loop-b' });
    });

    await waitFor(() => expect(logged()).toHaveLength(1));
    expect(logged()[0]).toMatchObject({
      loop_id: 'loop-a',
      duration_seconds: 45,
      speed_ratio: 0.6,
    });

    view.seconds(31);
    view.pause();
    await waitFor(() => expect(logged()).toHaveLength(2));
    expect(logged()[1]).toMatchObject({
      loop_id: 'loop-b',
      duration_seconds: 31,
      speed_ratio: 1.1,
    });
  });

  it('back to the whole song logs it and drops a session that was too short', async () => {
    const view = renderTracker('loop-a');
    view.playOn(10);
    act(() => view.hook.rerender({ loopId: null }));
    view.seconds(60);
    act(() => view.hook.rerender({ loopId: 'loop-a' }));
    view.seconds(31);

    act(() => view.hook.rerender({ loopId: null }));

    await waitFor(() => expect(logged()).toHaveLength(1));
    expect(logged()[0]).toMatchObject({
      started_at: '2026-11-23T18:01:10.000Z',
      duration_seconds: 31,
    });
  });

  it('by leaving the screen logs through the query client, and refreshes what the session moved', async () => {
    const view = renderTracker();
    view.cacheEmptyHistory();
    view.queryClient.setQueryData(loopKeys.practice(USER), []);
    view.playOn(45);

    view.hook.unmount();

    await waitFor(() => expect(logged()).toHaveLength(1));
    expect(logged()[0]).toMatchObject({ loop_id: 'loop-a', duration_seconds: 45 });
    expect(fetchMock).not.toHaveBeenCalled();
    await waitFor(() => expect(view.isInvalidated(loopKeys.practice(USER))).toBe(true));
    expect(view.cachedHistory()).toEqual([
      expect.objectContaining({ loop_id: 'loop-a', duration_seconds: 45 }),
    ]);
  });

  it('by leaving the screen after too little play logs nothing', async () => {
    const view = renderTracker();
    view.playOn(29);

    view.hook.unmount();
    await Promise.resolve();

    expect(logged()).toEqual([]);
  });
});

// Unit 20, batch 5 (17.1): the speed is the tracker's, whichever way the session is sent.
describe('a session with a last try at full speed', () => {
  /** Ten minutes at 80%, then a minute at 100%, still playing. */
  const tenMinutesThenATry = (view: ReturnType<typeof renderTracker>) => {
    act(() => view.player.setSpeed(0.8));
    view.playOn(600);
    act(() => view.player.setSpeed(1));
    view.seconds(60);
  };
  const mostlyAt80 = { loop_id: 'loop-a', duration_seconds: 660, speed_ratio: 0.8 };

  it('is logged at the speed most of it was played at when it is paused', async () => {
    const view = renderTracker();
    tenMinutesThenATry(view);
    view.pause();

    await waitFor(() => expect(logged()).toHaveLength(1));
    expect(logged()[0]).toMatchObject(mostlyAt80);
    expect(view.tracker().lastLogged).toMatchObject({ speedRatio: 0.8 });
  });

  it('is logged the same as the screen goes', async () => {
    const view = renderTracker();
    view.cacheEmptyHistory();
    tenMinutesThenATry(view);

    view.hook.unmount();

    await waitFor(() => expect(logged()).toHaveLength(1));
    expect(logged()[0]).toMatchObject(mostlyAt80);
    expect(view.cachedHistory()).toEqual([expect.objectContaining({ speed_ratio: 0.8 })]);
  });

  it('is logged the same with keepalive from a hidden page, and on pagehide', () => {
    const hidden = renderTracker();
    tenMinutesThenATry(hidden);
    setVisibility('hidden');
    expect(keptAlive()).toEqual([expect.objectContaining(mostlyAt80)]);
    hidden.hook.unmount();
    Reflect.deleteProperty(document, 'visibilityState');
    fetchMock.mockClear();

    vi.setSystemTime(T0);
    const left = renderTracker();
    tenMinutesThenATry(left);
    firePageEvent('pagehide');
    expect(keptAlive()).toEqual([expect.objectContaining(mostlyAt80)]);
  });

  it('is logged at that speed when another loop is chosen, at a third speed, in the same render', async () => {
    const view = renderTracker('loop-a');
    tenMinutesThenATry(view);

    act(() => {
      view.player.setSpeed(0.5);
      view.hook.rerender({ loopId: 'loop-b' });
    });

    await waitFor(() => expect(logged()).toHaveLength(1));
    expect(logged()[0]).toMatchObject(mostlyAt80);
  });

  it('the sitting still ends on the speed it was left at', () => {
    const view = renderTracker();
    tenMinutesThenATry(view);
    view.pause();

    expect(view.tracker().sitting()).toMatchObject({ playedSeconds: 660, endSpeedRatio: 1 });
  });
});

// Unit 20, batch 5 Test: the row is built once, by the tracker, and every way
// out and every later send carries that row, whatever the speed is by then.
describe('the speed of a logged session, window by window', () => {
  /** 40 s at 85 BPM typed at 120 (0.708333, "71%"), then 20 s at 100%, still playing. */
  const mostlyAtATypedBpm = (view: ReturnType<typeof renderTracker>) => {
    act(() => view.player.setSpeed(0.708333));
    view.playOn(40);
    act(() => view.player.setSpeed(1));
    view.seconds(20);
  };
  const withoutId = (row: Record<string, unknown>) =>
    Object.fromEntries(Object.entries(row).filter(([field]) => field !== 'id'));
  const theRow = {
    user_id: USER,
    loop_id: 'loop-a',
    started_at: '2026-11-23T18:00:00.000Z',
    duration_seconds: 60,
    speed_ratio: 0.708333,
    repeats: 0,
  };

  it('the three ways out send the same row, the exact ratio of a typed BPM in it', async () => {
    const paused = renderTracker();
    mostlyAtATypedBpm(paused);
    paused.pause();
    await waitFor(() => expect(logged()).toHaveLength(1));
    const byMutation = withoutId(logged()[0]!);
    paused.hook.unmount();
    queryResult.mockClear();

    vi.setSystemTime(T0);
    const left = renderTracker();
    mostlyAtATypedBpm(left);
    left.hook.unmount();
    await waitFor(() => expect(logged()).toHaveLength(1));
    const unobserved = withoutId(logged()[0]!);
    queryResult.mockClear();

    vi.setSystemTime(T0);
    const hidden = renderTracker();
    mostlyAtATypedBpm(hidden);
    setVisibility('hidden');
    const byKeepalive = withoutId(keptAlive()[0]!);

    expect(byMutation).toEqual(theRow);
    expect(unobserved).toEqual(theRow);
    expect(byKeepalive).toEqual(theRow);
    expect(logged()).toEqual([]);
  });

  it('a keepalive that failed is sent again as the same row, though the speed has changed on the hidden page', async () => {
    let fail!: (error: Error) => void;
    fetchMock.mockReturnValueOnce(new Promise<Response>((_, reject) => (fail = reject)));
    const view = renderTracker();
    mostlyAtATypedBpm(view);
    setVisibility('hidden');
    expect(keptAlive()).toHaveLength(1);

    // A key pressed with the page hidden, the keepalive still unanswered.
    act(() => view.player.setSpeed(0.5));
    await act(async () => fail(new TypeError('Failed to fetch')));

    await waitFor(() => expect(logged()).toHaveLength(1));
    expect(logged()[0]).toEqual(keptAlive()[0]);
    expect(logged()[0]).toMatchObject(theRow);
  });

  it('a log on its way is not touched by a change of speed, which belongs to the next session', async () => {
    const first = heldAnswer();
    queryResult.mockReturnValueOnce(first.promise);
    const view = renderTracker();
    mostlyAtATypedBpm(view);
    view.pause();
    await waitFor(() => expect(logged()).toHaveLength(1));
    const sent = structuredClone(logged()[0]!);

    act(() => view.player.setSpeed(0.9));
    view.playFor(31);
    await waitFor(() => expect(logged()).toHaveLength(2));
    await act(async () => first.answer(ok));

    await waitFor(() => expect(view.tracker().lastLogged).not.toBeNull());
    expect(logged()[0]).toEqual(sent);
    expect(logged()[0]).toMatchObject(theRow);
    // The next one has none of the first's 40 seconds at 71%: it is 31 seconds at 90%.
    expect(logged()[1]).toMatchObject({ duration_seconds: 31, speed_ratio: 0.9 });
  });

  it('"Try again" sends the row that failed, not one at the speed set since', async () => {
    queryResult.mockResolvedValueOnce(offline);
    const view = renderTracker();
    mostlyAtATypedBpm(view);
    view.pause();
    await waitFor(() => expect(view.tracker().unsaved).toHaveLength(1));
    expect(view.tracker().unsaved[0]).toMatchObject({ speedRatio: 0.708333 });

    act(() => view.player.setSpeed(0.5));
    act(() => view.tracker().retryUnsaved());

    await waitFor(() => expect(view.tracker().unsaved).toEqual([]));
    expect(logged()).toHaveLength(2);
    expect(logged()[1]).toEqual(logged()[0]);
    expect(logged()[1]).toMatchObject(theRow);
  });

  it('waits offline in the outbox with that speed, and is logged with it when the connection is back', async () => {
    const view = renderTracker();
    act(() => onlineManager.setOnline(false));
    mostlyAtATypedBpm(view);
    view.pause();

    await waitFor(async () =>
      expect(await outboxEntries(USER)).toEqual([
        expect.objectContaining({
          kind: 'session',
          record: expect.objectContaining({ durationSeconds: 60, speedRatio: 0.708333 }) as unknown,
        }),
      ]),
    );
    await settle();
    expect(logged()).toEqual([]);
    act(() => view.player.setSpeed(0.5));

    act(() => onlineManager.setOnline(true));
    await waitFor(() => expect(logged()).toHaveLength(1));
    expect(logged()[0]).toMatchObject(theRow);
  });

  it('a speed set during the count-in is the speed of what is then played', async () => {
    const view = renderTracker();
    act(() => {
      view.player.setSpeed(0.7);
      view.player.setCountInBars(1);
    });
    act(() => view.player.play());
    expect(view.player.getSnapshot().status).toBe('countingIn');
    view.seconds(1);
    act(() => view.player.setSpeed(0.9));
    view.seconds(1);
    act(() => view.engine.fire('stateChanged', { playing: true }));
    view.seconds(35);
    view.pause();

    await waitFor(() => expect(logged()).toHaveLength(1));
    expect(logged()[0]).toMatchObject({
      started_at: '2026-11-23T18:00:02.000Z',
      duration_seconds: 35,
      speed_ratio: 0.9,
    });
  });

  it('a speed set in the count-in before a repeat takes nothing from the pass before it', async () => {
    const view = renderTracker();
    act(() => {
      view.player.setSpeed(0.7);
      view.player.setCountInBars(1);
      view.player.setCountInMode('every_repeat');
    });
    view.loopBars5To8();
    act(() => view.player.play());
    view.seconds(2);
    act(() => view.engine.fire('stateChanged', { playing: true }));
    view.seconds(20);
    act(() => {
      view.engine.fire('finished', undefined);
      view.engine.fire('stateChanged', { playing: false });
    });
    expect(view.player.getSnapshot().status).toBe('countingIn');
    act(() => view.player.setSpeed(1));
    view.seconds(2);
    act(() => view.engine.fire('stateChanged', { playing: true }));
    view.seconds(15);
    view.pause();

    await waitFor(() => expect(logged()).toHaveLength(1));
    // 20 s at 70%, 15 at 100%; the count-ins are nobody's.
    expect(logged()[0]).toMatchObject({ duration_seconds: 35, speed_ratio: 0.7, repeats: 1 });
  });

  it('a session still under the minimum keeps each go at its own speed across the pauses', async () => {
    const view = renderTracker();
    act(() => view.player.setSpeed(0.6));
    view.playFor(12);
    act(() => view.player.setSpeed(0.75));
    view.seconds(30);
    view.playFor(12);
    act(() => view.player.setSpeed(0.6));
    await settle();
    expect(logged()).toEqual([]);

    view.playFor(12);

    await waitFor(() => expect(logged()).toHaveLength(1));
    expect(logged()[0]).toMatchObject({
      started_at: '2026-11-23T18:00:00.000Z',
      duration_seconds: 36,
      speed_ratio: 0.6,
    });
  });

  it('a session still under the minimum, taken past it on a try at full speed, leaves a hidden page at the speed it mostly had', () => {
    const view = renderTracker();
    act(() => view.player.setSpeed(0.6));
    view.playFor(25);
    act(() => view.player.setSpeed(1));
    view.playOn(6);

    setVisibility('hidden');

    expect(keptAlive()).toEqual([
      expect.objectContaining({ duration_seconds: 31, speed_ratio: 0.6 }),
    ]);
  });

  it('a speed set while the page is hidden has no play time until the page is back', async () => {
    const view = renderTracker();
    act(() => view.player.setSpeed(0.8));
    view.playOn(20);
    // Too short to end: the hidden page keeps it. The player goes on "playing" in the pocket.
    setVisibility('hidden');
    expect(fetchMock).not.toHaveBeenCalled();
    view.seconds(600);
    act(() => view.player.setSpeed(1));
    view.seconds(3000);

    setVisibility('visible');
    view.seconds(15);
    view.pause();

    await waitFor(() => expect(logged()).toHaveLength(1));
    // 20 s at 80% before, 15 at 100% after: none of the hour is anybody's.
    expect(logged()[0]).toMatchObject({ duration_seconds: 35, speed_ratio: 0.8 });
  });

  it('with effects run twice it is still one row at the speed most of it was played at', async () => {
    const view = renderTracker('loop-a', { strict: true });
    mostlyAtATypedBpm(view);
    view.pause();

    await waitFor(() => expect(logged()).toHaveLength(1));
    await settle();
    expect(logged()).toHaveLength(1);
    expect(logged()[0]).toMatchObject(theRow);
  });
});

describe('a page that is hidden or going away', () => {
  it('logs with keepalive when the page is hidden mid-practice, and starts again when it is back', async () => {
    const view = renderTracker();
    view.playOn(40);

    setVisibility('hidden');

    expect(keptAlive()).toEqual([
      expect.objectContaining({ user_id: USER, loop_id: 'loop-a', duration_seconds: 40 }),
    ]);
    expect(logged()).toEqual([]);
    const [, init] = fetchMock.mock.calls[0]!;
    expect(new Headers(init?.headers).get('Authorization')).toBe('Bearer access');

    // An hour in a pocket, the player still saying "playing", counts for nothing.
    view.seconds(3600);
    setVisibility('visible');
    view.seconds(35);
    view.pause();

    await waitFor(() => expect(logged()).toHaveLength(1));
    expect(logged()[0]).toMatchObject({ duration_seconds: 35 });
    expect(logged()[0]!.id).not.toBe(keptAlive()[0]!.id);
  });

  it('logs with keepalive on pagehide, once, whichever of the two events comes first', async () => {
    const view = renderTracker();
    view.playOn(40);

    firePageEvent('pagehide');
    setVisibility('hidden');
    firePageEvent('pagehide');

    expect(keptAlive()).toHaveLength(1);
    expect(keptAlive()[0]).toMatchObject({ loop_id: 'loop-a', duration_seconds: 40 });
    expect(logged()).toEqual([]);
    // This page lived to see the answer: the session shows as logged.
    await waitFor(() => expect(view.tracker().lastLogged).not.toBeNull());
  });

  it('keeps a session that is still too short when the page is only hidden', async () => {
    const view = renderTracker();
    view.playOn(20);
    setVisibility('hidden');
    expect(fetchMock).not.toHaveBeenCalled();

    view.seconds(600);
    setVisibility('visible');
    view.seconds(15);
    view.pause();

    await waitFor(() => expect(logged()).toHaveLength(1));
    expect(logged()[0]).toMatchObject({ duration_seconds: 35 });
  });

  it('counts no passes played to a hidden page under a session still too short to end', async () => {
    const view = renderTracker();
    view.loopBars5To8();
    view.play();
    view.finishPasses(2);
    view.seconds(20);

    // A laptop tab in the background: the loop plays on and wraps.
    setVisibility('hidden');
    view.finishPasses(5);
    view.seconds(600);
    setVisibility('visible');
    view.finishPasses(1);
    view.seconds(15);
    view.pause();

    await waitFor(() => expect(logged()).toHaveLength(1));
    expect(logged()[0]).toMatchObject({ duration_seconds: 35, repeats: 3 });
  });

  it('sends nothing on pagehide after too little play', () => {
    const view = renderTracker();
    view.playOn(29);

    firePageEvent('pagehide');

    expect(fetchMock).not.toHaveBeenCalled();
    expect(logged()).toEqual([]);
  });

  it('sends a keepalive that failed again, the same session, if the page lives on', async () => {
    fetchMock.mockRejectedValue(new TypeError('Failed to fetch'));
    const view = renderTracker();
    view.playOn(40);

    setVisibility('hidden');

    await waitFor(() => expect(logged()).toHaveLength(1));
    expect(logged()[0]!.id).toBe(keptAlive()[0]!.id);
  });
});

describe('a log that fails', () => {
  it('is kept, and Try again sends the same session, which then counts as logged', async () => {
    queryResult.mockResolvedValueOnce(offline);
    const view = renderTracker();
    view.playFor(40);

    await waitFor(() => expect(view.tracker().unsaved).toHaveLength(1));
    expect(view.tracker().lastLogged).toBeNull();

    act(() => view.tracker().retryUnsaved());

    await waitFor(() => expect(view.tracker().unsaved).toEqual([]));
    expect(logged()).toHaveLength(2);
    expect(logged()[1]).toEqual(logged()[0]);
    expect(view.tracker().lastLogged).toMatchObject({ durationSeconds: 40 });
  });

  it('keeps each of several failures, and one retry clears them all', async () => {
    queryResult.mockResolvedValueOnce(offline).mockResolvedValueOnce(offline);
    const view = renderTracker();
    view.playFor(40);
    view.playFor(50);
    await waitFor(() => expect(view.tracker().unsaved).toHaveLength(2));

    act(() => view.tracker().retryUnsaved());

    // Both sends answer for themselves, not only the later one.
    await waitFor(() => expect(view.tracker().unsaved).toEqual([]));
    expect(logged().map((row) => row.duration_seconds)).toEqual([40, 50, 40, 50]);
  });

  it('is not kept when the loop has been deleted: there is nothing to log to', async () => {
    queryResult.mockResolvedValueOnce({
      data: null,
      error: { message: 'violates foreign key constraint', code: '23503' },
    });
    const view = renderTracker();
    view.playFor(40);

    await waitFor(() => expect(logged()).toHaveLength(1));
    await Promise.resolve();

    expect(view.tracker().unsaved).toEqual([]);
    expect(view.tracker().lastLogged).toBeNull();
  });

  it('reads the loops again when the loop has gone (Unit 13), and no other list', async () => {
    queryResult.mockResolvedValueOnce({
      data: null,
      error: { message: 'violates foreign key constraint', code: '23503' },
    });
    const view = renderTracker();
    view.queryClient.setQueryData(loopKeys.practice(USER), []);
    view.queryClient.setQueryData(songKeys.forUser(USER), []);
    view.playFor(40);

    await waitFor(() => expect(view.isInvalidated(loopKeys.practice(USER))).toBe(true));
    expect(view.isInvalidated(songKeys.forUser(USER))).toBe(false);
    expect(view.tracker().lastLogged).toBeNull();
  });
});

/** An answer the test gives when it chooses, to see what happens while a log is on its way. */
function heldAnswer() {
  let answer!: (result: FakeResult) => void;
  const promise = new Promise<FakeResult>((resolve) => (answer = resolve));
  return { promise, answer };
}

describe('while a session log is on its way', () => {
  it('Play again opens a new session with its own id, and each log answers for itself', async () => {
    const first = heldAnswer();
    const second = heldAnswer();
    queryResult.mockReturnValueOnce(first.promise).mockReturnValueOnce(second.promise);
    const view = renderTracker();
    view.playFor(40);
    await waitFor(() => expect(logged()).toHaveLength(1));

    view.playFor(50);
    await waitFor(() => expect(logged()).toHaveLength(2));
    expect(logged()[1]!.id).not.toBe(logged()[0]!.id);
    expect(view.tracker().lastLogged).toBeNull();

    // The later one fails and the earlier one lands: neither takes the other's place.
    await act(async () => second.answer(offline));
    await waitFor(() => expect(view.tracker().unsaved).toHaveLength(1));
    await act(async () => first.answer(ok));

    await waitFor(() => expect(view.tracker().lastLogged).toMatchObject({ durationSeconds: 40 }));
    expect(view.tracker().unsaved).toEqual([
      expect.objectContaining({ id: logged()[1]!.id, durationSeconds: 50 }),
    ]);
  });

  it('leaving the screen lets it finish, and the caches still hear of it', async () => {
    const held = heldAnswer();
    queryResult.mockReturnValueOnce(held.promise);
    const view = renderTracker();
    view.cacheEmptyHistory();
    view.queryClient.setQueryData(loopKeys.practice(USER), []);
    view.queryClient.setQueryData(songKeys.forUser(USER), []);
    view.playFor(40);
    await waitFor(() => expect(logged()).toHaveLength(1));

    view.hook.unmount();
    held.answer(ok);

    await waitFor(() =>
      expect(view.cachedHistory()).toEqual([expect.objectContaining({ duration_seconds: 40 })]),
    );
    expect(view.isInvalidated(loopKeys.practice(USER))).toBe(true);
    expect(view.isInvalidated(songKeys.forUser(USER))).toBe(true);
    // The session that ended was already sent: unmounting sends nothing more.
    expect(logged()).toHaveLength(1);
  });

  it('Try again pressed twice sends the same session twice and keeps it once', async () => {
    queryResult.mockResolvedValueOnce(offline);
    const view = renderTracker();
    view.playFor(40);
    await waitFor(() => expect(view.tracker().unsaved).toHaveLength(1));
    // Both retries fail too.
    queryResult.mockResolvedValueOnce(offline).mockResolvedValueOnce(offline);

    act(() => {
      view.tracker().retryUnsaved();
      view.tracker().retryUnsaved();
    });

    await waitFor(() => expect(logged()).toHaveLength(3));
    expect(new Set(logged().map((row) => row.id)).size).toBe(1);
    await settle();
    expect(view.tracker().unsaved).toHaveLength(1);

    act(() => view.tracker().retryUnsaved());
    await waitFor(() => expect(view.tracker().unsaved).toEqual([]));
    expect(view.tracker().lastLogged).toMatchObject({ durationSeconds: 40 });
  });
});

describe('a keepalive log on a page that lives on', () => {
  it('tells the caches once it is in', async () => {
    const view = renderTracker();
    view.cacheEmptyHistory();
    view.queryClient.setQueryData(loopKeys.practice(USER), []);
    view.playOn(40);

    setVisibility('hidden');

    await waitFor(() =>
      expect(view.cachedHistory()).toEqual([
        expect.objectContaining({ id: keptAlive()[0]!.id, duration_seconds: 40 }),
      ]),
    );
    expect(view.isInvalidated(loopKeys.practice(USER))).toBe(true);
    expect(logged()).toEqual([]);
  });

  it('is dropped quietly when the loop has been deleted: not sent again, not shown, not cached', async () => {
    fetchMock.mockResolvedValue(
      new Response(JSON.stringify({ code: '23503', message: 'violates foreign key constraint' }), {
        status: 409,
      }),
    );
    const view = renderTracker();
    view.cacheEmptyHistory();
    view.playOn(40);

    setVisibility('hidden');

    // The refusal has arrived and been read before anything is said about what did not follow it.
    expect(keptAlive()).toHaveLength(1);
    await settle();
    expect(keptAlive()).toHaveLength(1);
    expect(logged()).toEqual([]);
    expect(view.tracker().lastLogged).toBeNull();
    expect(view.tracker().unsaved).toEqual([]);
    expect(view.cachedHistory()).toEqual([]);
  });

  // Unit 13 Test (09 QA issue 7): the keepalive path reads the loops again too, as the mutation does.
  it('reads the loops again when the loop has gone, so the page stops showing it', async () => {
    fetchMock.mockResolvedValue(
      new Response(JSON.stringify({ code: '23503', message: 'violates foreign key constraint' }), {
        status: 409,
      }),
    );
    const view = renderTracker();
    const forSong = loopKeys.forSong(USER, 'song-1');
    view.queryClient.setQueryData(loopKeys.practice(USER), []);
    view.queryClient.setQueryData(forSong, []);
    view.queryClient.setQueryData(songKeys.forUser(USER), []);
    view.playOn(40);

    setVisibility('hidden');

    await waitFor(() => expect(view.isInvalidated(loopKeys.practice(USER))).toBe(true));
    expect(view.isInvalidated(forSong)).toBe(true);
    expect(view.isInvalidated(songKeys.forUser(USER))).toBe(false);
    expect(keptAlive()).toHaveLength(1);
    expect(logged()).toEqual([]);
  });

  it('any other refusal is sent again through the app, and a second failure is kept for Try again', async () => {
    fetchMock.mockResolvedValue(new Response('{}', { status: 401 }));
    queryResult.mockResolvedValueOnce(offline);
    const view = renderTracker();
    view.playOn(40);

    setVisibility('hidden');

    await waitFor(() => expect(view.tracker().unsaved).toHaveLength(1));
    expect(view.tracker().unsaved[0]!.id).toBe(keptAlive()[0]!.id);
    expect(logged()).toHaveLength(1);
  });
});

describe('a keepalive log still on its way', () => {
  it('counts as an unsent write until it is answered, through its fallback too', async () => {
    let answer!: (response: Response) => void;
    fetchMock.mockReturnValueOnce(new Promise<Response>((resolve) => (answer = resolve)));
    let landLog!: (result: FakeResult) => void;
    queryResult.mockReturnValueOnce(new Promise<FakeResult>((resolve) => (landLog = resolve)));
    const view = renderTracker();
    const unsent = renderHook(() => useHasUnsentWrites(USER), {
      wrapper: wrapperFor(view.queryClient, signedInAs(USER)),
    });
    expect(hasUnsentWrites(view.queryClient, USER)).toBe(false);
    view.playOn(40);

    setVisibility('hidden');
    expect(keptAlive()).toHaveLength(1);
    // Back on show before the keepalive's answer: Sign out must still wait.
    setVisibility('visible');
    expect(hasUnsentWrites(view.queryClient, USER)).toBe(true);
    await waitFor(() => expect(unsent.result.current).toBe(true));

    // It failed: the same record goes through the mutation, still unsent.
    await act(async () => answer(new Response('{}', { status: 401 })));
    await waitFor(() => expect(logged()).toHaveLength(1));
    expect(hasUnsentWrites(view.queryClient, USER)).toBe(true);
    expect(unsent.result.current).toBe(true);

    await act(async () => landLog(ok));
    await waitFor(() => expect(unsent.result.current).toBe(false));
    expect(hasUnsentWrites(view.queryClient, USER)).toBe(false);
  });
});

describe('a keepalive log answered after the screen has gone', () => {
  it('is sent again without the hook when it failed, and the caches hear of it', async () => {
    let refuse!: (response: Response) => void;
    fetchMock.mockReturnValue(new Promise<Response>((resolve) => (refuse = resolve)));
    const view = renderTracker();
    // Collected at once when nothing holds it, so a mutation left in the cache is one that is held.
    view.queryClient.setDefaultOptions({ mutations: { retry: false, gcTime: 10 } });
    view.cacheEmptyHistory();
    view.playOn(40);
    setVisibility('hidden');
    expect(keptAlive()).toHaveLength(1);

    // Back on show, then off to another route before the answer.
    setVisibility('visible');
    view.pause();
    view.hook.unmount();
    refuse(new Response('{}', { status: 401 }));

    await waitFor(() => expect(logged()).toHaveLength(1));
    expect(logged()[0]!.id).toBe(keptAlive()[0]!.id);
    await waitFor(() =>
      expect(view.cachedHistory()).toEqual([expect.objectContaining({ duration_seconds: 40 })]),
    );
    // Run from the cache and collected like any mutation, not held for good by the dead screen's observer.
    await waitFor(() => expect(view.queryClient.getMutationCache().getAll()).toEqual([]));
  });
});

describe('a page that comes back from the back/forward cache', () => {
  it('carries on as a new session after the one pagehide ended', async () => {
    const view = renderTracker();
    view.playOn(40);
    firePageEvent('pagehide');
    expect(keptAlive()).toHaveLength(1);

    // An hour in the cache, then back with the player as it was.
    view.seconds(3600);
    firePageEvent('pageshow');
    view.seconds(35);
    view.pause();

    await waitFor(() => expect(logged()).toHaveLength(1));
    expect(logged()[0]).toMatchObject({
      started_at: '2026-11-23T19:00:40.000Z',
      duration_seconds: 35,
    });
    expect(logged()[0]!.id).not.toBe(keptAlive()[0]!.id);
  });

  it('pagehide while paused drops a short session for good', async () => {
    const view = renderTracker();
    view.playFor(20);
    firePageEvent('pagehide');
    firePageEvent('pageshow');

    view.playFor(15);
    // 15 s on their own, not 35 with what was left behind. The next stop proves the tracker is live.
    expect(fetchMock).not.toHaveBeenCalled();
    expect(logged()).toEqual([]);
    view.playFor(15);

    await waitFor(() => expect(logged()).toHaveLength(1));
    expect(logged()[0]).toMatchObject({
      started_at: '2026-11-23T18:00:20.000Z',
      duration_seconds: 30,
    });
  });
});

describe('with effects run twice (StrictMode)', () => {
  it('logs nothing at mount, and one session for one stretch of practice', async () => {
    const view = renderTracker('loop-a', { strict: true });
    expect(logged()).toEqual([]);
    expect(fetchMock).not.toHaveBeenCalled();

    view.playFor(40);

    await waitFor(() => expect(view.tracker().lastLogged).not.toBeNull());
    expect(logged()).toHaveLength(1);
    expect(logged()[0]).toMatchObject({ duration_seconds: 40 });
  });

  it('counts each pass once', async () => {
    const view = renderTracker('loop-a', { strict: true });
    view.loopBars5To8();
    view.play();
    view.finishPasses(3);
    view.seconds(40);
    view.pause();

    await waitFor(() => expect(logged()).toHaveLength(1));
    expect(logged()[0]).toMatchObject({ repeats: 3 });
  });

  it('sends one keepalive on pagehide, and one log when the screen goes', async () => {
    const hidden = renderTracker('loop-a', { strict: true });
    hidden.playOn(40);
    firePageEvent('pagehide');
    expect(keptAlive()).toHaveLength(1);
    hidden.hook.unmount();
    fetchMock.mockClear();

    const left = renderTracker('loop-a', { strict: true });
    left.playOn(45);
    left.hook.unmount();

    await waitFor(() => expect(logged()).toHaveLength(1));
    expect(logged()[0]).toMatchObject({ duration_seconds: 45 });
    expect(fetchMock).not.toHaveBeenCalled();
  });
});

describe('offline (Unit 11)', () => {
  const goOffline = () => act(() => onlineManager.setOnline(false));
  const goOnline = () => act(() => onlineManager.setOnline(true));
  const queued = async () => (await outboxEntries(USER)).map((entry) => entry.id);
  const dropped: FakeResult = {
    data: null,
    error: { message: 'TypeError: Failed to fetch', code: '' },
  };

  it('a stop offline sends nothing, keeps the session on the device and says it waits; back online it is logged once', async () => {
    const view = renderTracker();
    goOffline();
    view.playFor(45);

    await waitFor(() => expect(view.tracker().waiting).toHaveLength(1));
    const id = view.tracker().waiting[0]!.id;
    await waitFor(async () => expect(await queued()).toEqual([id]));
    await settle();
    expect(logged()).toEqual([]);
    expect(view.tracker().unsaved).toEqual([]);

    goOnline();
    await waitFor(() => expect(view.tracker().lastLogged?.id).toBe(id));
    expect(logged().map((row) => row.id)).toEqual([id]);
    expect(view.tracker().waiting).toEqual([]);
    await waitFor(async () => expect(await queued()).toEqual([]));
  });

  it('a page hidden offline tries no keepalive (it could only fail): the session waits for the connection', async () => {
    const view = renderTracker();
    view.playOn(40);
    goOffline();

    firePageEvent('pagehide');
    setVisibility('hidden');
    await waitFor(async () => expect(await queued()).toHaveLength(1));
    await settle();
    expect(fetchMock).not.toHaveBeenCalled();
    expect(logged()).toEqual([]);

    goOnline();
    await waitFor(() => expect(logged()).toHaveLength(1));
    expect(logged()[0]).toMatchObject({ loop_id: 'loop-a', duration_seconds: 40 });
    expect(fetchMock).not.toHaveBeenCalled();
    await waitFor(async () => expect(await queued()).toEqual([]));
  });

  it('a session waiting offline when the screen goes is still logged, once, when the connection is back', async () => {
    const view = renderTracker();
    view.cacheEmptyHistory();
    goOffline();
    view.playFor(45);
    await waitFor(() => expect(view.tracker().waiting).toHaveLength(1));

    view.hook.unmount();
    // renderHook's unmount takes the QueryClientProvider too; in the app it stays (the
    // signed-in layout), still listening for the connection.
    view.queryClient.mount();
    await settle();
    expect(logged()).toEqual([]);

    goOnline();
    await waitFor(() => expect(logged()).toHaveLength(1));
    await waitFor(() =>
      expect(view.cachedHistory()).toEqual([
        expect.objectContaining({ loop_id: 'loop-a', duration_seconds: 45 }),
      ]),
    );
    await settle();
    expect(logged()).toHaveLength(1);
    view.queryClient.unmount();
  });

  it('is in the outbox before the keepalive leaves, and out of it once the keepalive is in', async () => {
    let answer!: (response: Response) => void;
    fetchMock.mockReturnValueOnce(new Promise<Response>((resolve) => (answer = resolve)));
    const view = renderTracker();
    view.playOn(40);

    firePageEvent('pagehide');
    expect(fetchMock).toHaveBeenCalledTimes(1);
    const id = keptAlive()[0]!.id as string;
    await waitFor(async () => expect(await queued()).toEqual([id]));

    answer(new Response(null, { status: 201 }));
    await waitFor(async () => expect(await queued()).toEqual([]));
    expect(logged()).toEqual([]);
    expect(view.tracker().lastLogged?.id).toBe(id);
  });

  it('a request the connection dropped is sent again by itself, the same session, and never offered as "Try again"', async () => {
    queryResult.mockResolvedValueOnce(dropped).mockResolvedValue(ok);
    const view = renderTracker();
    view.playFor(45);

    await waitFor(() => expect(view.tracker().lastLogged).not.toBeNull(), { timeout: 3000 });
    expect(view.tracker().unsaved).toEqual([]);
    const ids = logged().map((row) => row.id);
    expect(ids).toHaveLength(2);
    expect(ids[0]).toBe(ids[1]);
  });
});

// Unit 20 Test (13.23): supabase-js lost its session (a refresh that found no connection),
// the session still stored. A log must wait, not go out as anon and be dropped as refused.
describe('with no session in memory, one still stored (Unit 20)', () => {
  const queued = async () => (await outboxEntries(USER)).map((entry) => entry.id);
  const permissionDenied: FakeResult = {
    data: null,
    error: { message: 'permission denied for table practice_sessions', code: '42501' },
  };
  const asked = () => fakeSupabase.auth.getSession.mock.calls.length;

  /** The next `tries` sends find no session; after that it is back. */
  function sessionLost(tries = 1) {
    localStorage.setItem(FAKE_AUTH_STORAGE_KEY, JSON.stringify(fakeSession(USER)));
    for (let count = 0; count < tries; count++) {
      fakeSupabase.auth.getSession.mockResolvedValueOnce({
        data: { session: null },
        error: new AuthRetryableFetchError('Failed to fetch', 0),
      });
    }
  }

  it('a stop sends nothing and offers no "Try again"; the session waits on the device and is logged once when the session is back', async () => {
    sessionLost();
    const view = renderTracker();
    const unsent = renderHook(() => useHasUnsentWrites(USER), {
      wrapper: wrapperFor(view.queryClient, signedInAs(USER)),
    });
    view.playFor(45);

    await waitFor(() => expect(asked()).toBe(1));
    await settle();
    expect(logged()).toEqual([]);
    expect(view.tracker().unsaved).toEqual([]);
    expect(view.tracker().waiting).toHaveLength(1);
    const id = view.tracker().waiting[0]!.id;
    expect(await queued()).toEqual([id]);
    // Sign out would empty the device of it.
    expect(hasUnsentWrites(view.queryClient, USER)).toBe(true);
    expect(unsent.result.current).toBe(true);

    await waitFor(() => expect(view.tracker().lastLogged?.id).toBe(id), { timeout: 3000 });
    expect(logged().map((row) => row.id)).toEqual([id]);
    expect(view.tracker().unsaved).toEqual([]);
    expect(view.tracker().waiting).toEqual([]);
    await waitFor(async () => expect(await queued()).toEqual([]));
    await waitFor(() => expect(unsent.result.current).toBe(false));
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('a hidden page: the keepalive with the stale token is refused, and its fallback waits instead of going out as anon', async () => {
    // The token the page holds is the stored, expired one: the server answers 401.
    fetchMock.mockResolvedValue(new Response('{}', { status: 401 }));
    sessionLost();
    const view = renderTracker();
    view.playOn(40);

    setVisibility('hidden');
    await waitFor(() => expect(asked()).toBe(1));
    await settle();
    const id = keptAlive()[0]!.id as string;
    expect(logged()).toEqual([]);
    expect(view.tracker().unsaved).toEqual([]);
    expect(await queued()).toEqual([id]);

    // TanStack Query holds a retry while the page is hidden; in a browser the event
    // reaches the window, where it listens.
    setVisibility('visible');
    act(() => {
      window.dispatchEvent(new Event('visibilitychange'));
    });
    await waitFor(() => expect(logged()).toHaveLength(1), { timeout: 3000 });
    expect(logged()[0]!.id).toBe(id);
    await waitFor(async () => expect(await queued()).toEqual([]));
    expect(view.tracker().unsaved).toEqual([]);
    expect(keptAlive()).toHaveLength(1);
  });

  it('a session that ends as the screen goes is held the same way, and logged once', async () => {
    sessionLost();
    const view = renderTracker();
    view.cacheEmptyHistory();
    view.playOn(45);
    view.hook.unmount();

    await waitFor(() => expect(asked()).toBe(1));
    await settle();
    expect(logged()).toEqual([]);
    expect(await queued()).toHaveLength(1);

    await waitFor(() => expect(logged()).toHaveLength(1), { timeout: 3000 });
    await waitFor(() =>
      expect(view.cachedHistory()).toEqual([expect.objectContaining({ duration_seconds: 45 })]),
    );
    await waitFor(async () => expect(await queued()).toEqual([]));
    await settle();
    expect(logged()).toHaveLength(1);
  });

  it('a 42501 with a session in memory is a real refusal: sent once, kept for "Try again", out of the outbox', async () => {
    localStorage.setItem(FAKE_AUTH_STORAGE_KEY, JSON.stringify(fakeSession(USER)));
    queryResult.mockResolvedValueOnce(permissionDenied);
    const view = renderTracker();
    view.playFor(45);

    await waitFor(() => expect(view.tracker().unsaved).toHaveLength(1));
    expect(logged()).toHaveLength(1);
    expect(view.tracker().waiting).toEqual([]);
    expect(view.tracker().lastLogged).toBeNull();
    await waitFor(async () => expect(await queued()).toEqual([]));
    await settle();
    expect(logged()).toHaveLength(1);
  });
});

// Unit 20 Test (14.6): one session id can be queued again while the removal of its last
// entry is still on its way: a keepalive that failed, its fallback refused, then "Try again"
// pressed twice. The second press's entry must stay this page's, or a replay sends it too.
describe('a session queued again while its last outbox removal is on its way (Unit 20)', () => {
  afterEach(() => vi.restoreAllMocks());

  it('stays claimed by this page: a replay mounted meanwhile sends nothing, and it is logged by its own retry', async () => {
    const refused: FakeResult = { data: null, error: { message: 'nope', code: '23514' } };
    fetchMock.mockResolvedValue(new Response('{}', { status: 401 }));
    queryResult.mockResolvedValueOnce(refused);
    const view = renderTracker();
    view.playOn(40);
    setVisibility('hidden');
    await waitFor(() => expect(view.tracker().unsaved).toHaveLength(1));
    setVisibility('visible');
    const id = keptAlive()[0]!.id as string;
    await waitFor(async () => expect(await outboxEntries(USER)).toEqual([]));

    // First "Try again": refused again. Its row is deleted; the removal hasn't finished.
    const realDelete = offlineDb.outbox.delete.bind(offlineDb.outbox);
    let finishRemoval!: () => void;
    const removalHeld = new Promise<void>((resolve) => (finishRemoval = resolve));
    const deleting = vi.spyOn(offlineDb.outbox, 'delete').mockImplementationOnce(((key: string) =>
      (async () => {
        await realDelete(key);
        await removalHeld;
      })()) as never);
    queryResult.mockResolvedValueOnce(refused);
    act(() => view.tracker().retryUnsaved());
    await waitFor(() => expect(deleting).toHaveBeenCalledWith(id));
    expect(logged()).toHaveLength(2);

    // Second "Try again", before that removal is done: queued again, its answer on its way.
    const second = heldAnswer();
    queryResult.mockReturnValueOnce(second.promise);
    act(() => view.tracker().retryUnsaved());
    await waitFor(() => expect(logged()).toHaveLength(3));
    expect((await outboxEntries(USER)).map((entry) => entry.id)).toEqual([id]);
    await act(async () => finishRemoval());
    await settle();

    renderHook(() => useOutboxReplay(), {
      wrapper: wrapperFor(view.queryClient, signedInAs(USER)),
      reactStrictMode: true,
    });
    await settle();
    expect(logged()).toHaveLength(3);
    expect((await outboxEntries(USER)).map((entry) => entry.id)).toEqual([id]);

    await act(async () => second.answer(ok));
    await waitFor(() => expect(view.tracker().lastLogged?.id).toBe(id));
    await waitFor(async () => expect(await outboxEntries(USER)).toEqual([]));
    expect(logged().map((row) => row.id)).toEqual([id, id, id]);
  });
});

// Copilot review on #37: "Try again" pressed twice sends one session id twice at once. The
// send answered first must leave the outbox row to the one still on its way, whichever of
// the two that is, or a page closed then has nothing to send again.
describe('two sends of one session at once (Unit 20, Copilot review)', () => {
  const refused: FakeResult = { data: null, error: { message: 'nope', code: '23514' } };

  /** A refused session, then "Try again" twice with both answers held: the first and second send. */
  async function twoRetriesOnTheirWay() {
    queryResult.mockResolvedValueOnce(refused);
    const view = renderTracker();
    view.playFor(40);
    await waitFor(() => expect(view.tracker().unsaved).toHaveLength(1));
    const id = view.tracker().unsaved[0]!.id;
    await waitFor(async () => expect(await outboxEntries(USER)).toEqual([]));

    const first = heldAnswer();
    const second = heldAnswer();
    queryResult.mockReturnValueOnce(first.promise).mockReturnValueOnce(second.promise);
    act(() => {
      view.tracker().retryUnsaved();
      view.tracker().retryUnsaved();
    });
    await waitFor(() => expect(logged()).toHaveLength(3));
    expect((await outboxEntries(USER)).map((entry) => entry.id)).toEqual([id]);
    return { view, id, first, second };
  }

  it.each([
    { answeredFirst: 'first', stillOnItsWay: 'second' },
    { answeredFirst: 'second', stillOnItsWay: 'first' },
  ] as const)(
    'the $answeredFirst refused leaves the row for the $stillOnItsWay, which no replay takes and which then lands',
    async ({ answeredFirst, stillOnItsWay }) => {
      const sends = await twoRetriesOnTheirWay();
      const { view, id } = sends;

      await act(async () => sends[answeredFirst].answer(refused));
      await settle();
      // Still on the device, for the send that has no answer yet.
      expect((await outboxEntries(USER)).map((entry) => entry.id)).toEqual([id]);

      // And still this page's: a replay mounted now leaves it to that send.
      renderHook(() => useOutboxReplay(), {
        wrapper: wrapperFor(view.queryClient, signedInAs(USER)),
        reactStrictMode: true,
      });
      await settle();
      expect(logged()).toHaveLength(3);

      await act(async () => sends[stillOnItsWay].answer(ok));
      await waitFor(() => expect(view.tracker().lastLogged?.id).toBe(id));
      await waitFor(async () => expect(await outboxEntries(USER)).toEqual([]));
      expect(view.tracker().unsaved).toEqual([]);
      expect(logged().map((row) => row.id)).toEqual([id, id, id]);
    },
  );
});

// Unit 20 batch 6, QA issue 1: the server ends the session while a loop plays (a speed nudge
// or a read meets the dead token first). The screen unmounts after the sign-out, and the
// practice still in the tracker must wait on the device for its user, not go out as nobody.
describe('a sign-out the server forces while a loop plays (Unit 20 batch 6, QA issue 1)', () => {
  const asNobody: FakeResult = {
    data: null,
    error: { message: 'permission denied for table practice_sessions', code: '42501' },
  };

  /** As auth-js and AuthProvider do it: the session leaves storage and memory, then the caches go. */
  function serverSignsOut(queryClient: ReturnType<typeof testQueryClient>) {
    localStorage.removeItem(FAKE_AUTH_STORAGE_KEY);
    fakeSupabase.auth.getSession.mockResolvedValue({ data: { session: null }, error: null });
    queryClient.clear();
    void clearOfflineData();
  }

  function signedIn() {
    localStorage.setItem(FAKE_AUTH_STORAGE_KEY, JSON.stringify(fakeSession(USER)));
    fakeSupabase.auth.getSession.mockResolvedValue({
      data: { session: fakeSession(USER) },
      error: null,
    });
  }

  it('keeps the session being played in the outbox under its user, sends nothing, and it is logged once when that user signs in again', async () => {
    signedIn();
    // Anything sent while signed out is the server's answer to nobody.
    queryResult.mockImplementation(async () =>
      localStorage.getItem(FAKE_AUTH_STORAGE_KEY) === null ? asNobody : ok,
    );
    const view = renderTracker();
    view.loopBars5To8();
    view.playOn(45);

    serverSignsOut(view.queryClient);
    view.hook.unmount();
    await settle();
    await settle();

    expect(logged()).toEqual([]);
    expect(fetchMock).not.toHaveBeenCalled();
    const kept = await offlineDb.outbox.toArray();
    expect(kept).toEqual([
      expect.objectContaining({
        kind: 'session',
        userId: USER,
        record: expect.objectContaining({ loopId: 'loop-a', durationSeconds: 45 }) as unknown,
      }),
    ]);

    // The same user signs in again on this page: the signed-in layout's replay sends it.
    signedIn();
    const queryClient = testQueryClient();
    renderHook(() => useOutboxReplay(), { wrapper: wrapperFor(queryClient, signedInAs(USER)) });
    await waitFor(() => expect(logged()).toHaveLength(1));
    expect(logged()[0]).toMatchObject({ id: kept[0]!.id, user_id: USER, duration_seconds: 45 });
    await waitFor(async () => expect(await offlineDb.outbox.count()).toBe(0));
    await settle();
    expect(logged()).toHaveLength(1);
  });

  it('is never read for another user who signs in on the page', async () => {
    signedIn();
    const view = renderTracker();
    view.playOn(45);
    serverSignsOut(view.queryClient);
    view.hook.unmount();
    await settle();

    fakeSupabase.auth.getSession.mockResolvedValue({
      data: { session: fakeSession('user-2') },
      error: null,
    });
    renderHook(() => useOutboxReplay(), {
      wrapper: wrapperFor(testQueryClient(), signedInAs('user-2')),
    });
    await settle();
    await settle();
    expect(logged()).toEqual([]);
    expect((await offlineDb.outbox.toArray()).map((entry) => entry.userId)).toEqual([USER]);
  });

  it('a stretch too short to be a session is still dropped, not queued', async () => {
    signedIn();
    const view = renderTracker();
    view.playOn(10);
    serverSignsOut(view.queryClient);
    view.hook.unmount();
    await settle();
    expect(logged()).toEqual([]);
    expect(await offlineDb.outbox.count()).toBe(0);
  });

  it('a keepalive refused before the sign-out, answered after the screen has gone: its fallback sends nothing and the row stays', async () => {
    signedIn();
    let answer!: (response: Response) => void;
    fetchMock.mockReturnValue(new Promise<Response>((resolve) => (answer = resolve)));
    const view = renderTracker();
    view.playOn(45);
    setVisibility('hidden');
    expect(keptAlive()).toHaveLength(1);
    setVisibility('visible');

    serverSignsOut(view.queryClient);
    view.hook.unmount();
    await act(async () => answer(new Response('{}', { status: 401 })));
    await settle();
    await settle();

    expect(logged()).toEqual([]);
    expect((await offlineDb.outbox.toArray()).map((entry) => entry.userId)).toEqual([USER]);
  });
});

describe('the whole song (Unit 21)', () => {
  /** Every song_sessions row sent through supabase-js so far. */
  const songLogged = () =>
    queryResult.mock.calls
      .map(([call]) => call)
      .filter((call) => call.table === 'song_sessions' && opArgs(call, 'upsert'))
      .map((call) => opArgs(call, 'upsert')?.[0] as Record<string, unknown>);

  type Props = { loopId: string | null; wholeSong: WholeSong | null };

  /** The tracker as the play screen wires it: the loop and the whole song are props. */
  function renderPlayScreen(initial: Props, { strict = false }: { strict?: boolean } = {}) {
    const { engine, player } = loopPlayer();
    const queryClient = testQueryClient();
    const hook = renderHook(
      ({ loopId, wholeSong }: Props) =>
        usePracticeTracker(player, usePlayerSnapshot(player), loopId, wholeSong),
      {
        wrapper: wrapperFor(queryClient, signedInAs(USER)),
        initialProps: initial,
        reactStrictMode: strict,
      },
    );
    const seconds = (count: number) => vi.setSystemTime(Date.now() + count * 1000);
    const play = () =>
      act(() => {
        player.play();
        engine.fire('stateChanged', { playing: true });
      });
    const pause = () =>
      act(() => {
        player.pause();
        engine.fire('stateChanged', { playing: false });
      });
    return { hook, player, seconds, play, pause, queryClient };
  }

  const TAB: WholeSong = { songId: 'song-1', recording: null };
  const original = (playing: boolean, rate = 1): WholeSong => ({
    songId: 'song-1',
    recording: { source: 'original', playing, buffering: false, rate },
  });

  it('a mixed step waits through buffering, follows its own hidden video, and excludes every second on the tab', async () => {
    const view = renderPlayScreen({ loopId: null, wholeSong: original(true) }, { strict: true });
    const video = { kind: 'song', songId: TAB.songId, source: 'original' } as const;
    const tab = { ...video, source: 'tab' } as const;
    const elapsed = view.hook.result.current.eligibleMs;
    view.seconds(4);
    view.hook.rerender({
      loopId: null,
      wholeSong: {
        songId: TAB.songId,
        recording: { source: 'original', playing: false, buffering: true, rate: 1 },
      },
    });
    view.seconds(45);
    expect(elapsed(video)).toBe(4000);
    setVisibility('hidden');
    view.hook.rerender({ loopId: null, wholeSong: original(true) });
    view.seconds(7);
    setVisibility('visible');
    expect(elapsed(video)).toBe(11000);
    view.hook.rerender({ loopId: null, wholeSong: TAB });
    view.play();
    view.seconds(34);
    expect(elapsed(video)).toBe(11000);
    expect(elapsed(tab)).toBe(34000);
    setVisibility('hidden');
    view.seconds(90);
    expect(elapsed(tab)).toBe(34000);
    setVisibility('visible');
    view.pause();
    await settle();
    expect(keptAlive()).toEqual([expect.objectContaining({ source: 'tab', duration_seconds: 34 })]);
    expect(songLogged()).toEqual([]);
    expect(logged()).toEqual([]);
  });

  it('a minute of the tab with no loop set logs one tab session of the song', async () => {
    const view = renderPlayScreen({ loopId: null, wholeSong: TAB });
    view.play();
    view.seconds(60);
    view.pause();

    await waitFor(() => expect(songLogged()).toHaveLength(1));
    expect(songLogged()[0]).toEqual({
      id: expect.stringMatching(/^[0-9a-f-]{36}$/) as string,
      user_id: USER,
      song_id: 'song-1',
      source: 'tab',
      started_at: '2026-11-23T18:00:00.000Z',
      duration_seconds: 60,
      speed_ratio: 1,
    });
    expect(logged()).toEqual([]);
  });

  it('a loop, then the whole song: each logged under its own kind', async () => {
    const view = renderPlayScreen({ loopId: 'loop-a', wholeSong: TAB });
    view.play();
    view.seconds(45);
    // Exit loop mid-play: the whole song plays on.
    view.hook.rerender({ loopId: null, wholeSong: TAB });
    view.seconds(40);
    view.pause();

    await waitFor(() => expect(songLogged()).toHaveLength(1));
    expect(logged()).toEqual([
      expect.objectContaining({ loop_id: 'loop-a', duration_seconds: 45 }),
    ]);
    expect(songLogged()[0]).toMatchObject({ source: 'tab', duration_seconds: 40 });
  });

  it("a video's time counts while the page is hidden, and ends with keepalive when it pauses there", async () => {
    const view = renderPlayScreen({ loopId: null, wholeSong: original(false) });
    view.hook.rerender({ loopId: null, wholeSong: original(true, 0.75) });
    view.seconds(60);
    setVisibility('hidden');
    view.seconds(60);
    expect(keptAlive()).toEqual([]);

    view.hook.rerender({ loopId: null, wholeSong: original(false, 0.75) });

    await waitFor(() => expect(keptAlive()).toHaveLength(1));
    expect(keptAlive()[0]).toMatchObject({
      song_id: 'song-1',
      source: 'original',
      duration_seconds: 120,
      speed_ratio: 0.75,
    });
    expect(String(fetchMock.mock.calls[0]![0])).toContain('/rest/v1/song_sessions');
    expect(songLogged()).toEqual([]);
  });

  it('the tab keeps the hidden-page rule: hiding the page ends its session', async () => {
    const view = renderPlayScreen({ loopId: null, wholeSong: TAB });
    view.play();
    view.seconds(40);
    setVisibility('hidden');

    await waitFor(() => expect(keptAlive()).toHaveLength(1));
    expect(keptAlive()[0]).toMatchObject({ source: 'tab', duration_seconds: 40 });
  });

  it('switching source ends one session and opens the next; the tab under a video never counts', async () => {
    const view = renderPlayScreen({ loopId: null, wholeSong: original(true) });
    view.seconds(50);
    view.hook.rerender({
      loopId: null,
      wholeSong: {
        songId: 'song-1',
        recording: { source: 'drumless', playing: true, buffering: false, rate: 1 },
      },
    });
    view.seconds(35);
    view.hook.rerender({ loopId: null, wholeSong: TAB });

    await waitFor(() => expect(songLogged()).toHaveLength(2));
    expect(songLogged().map((row) => [row.source, row.duration_seconds])).toEqual([
      ['original', 50],
      ['drumless', 35],
    ]);
  });

  // 21 Test from here on.

  it.each(['the tab', 'a video'] as const)(
    'under StrictMode, a minute of %s is one session, sent once',
    async (what) => {
      const onTab = what === 'the tab';
      const view = renderPlayScreen(
        { loopId: null, wholeSong: onTab ? TAB : original(false) },
        { strict: true },
      );
      if (onTab) view.play();
      else view.hook.rerender({ loopId: null, wholeSong: original(true) });
      view.seconds(60);
      if (onTab) view.pause();
      else view.hook.rerender({ loopId: null, wholeSong: original(false) });

      await waitFor(() => expect(songLogged()).toHaveLength(1));
      await settle();
      expect(songLogged()).toHaveLength(1);
      expect(songLogged()[0]).toMatchObject({ duration_seconds: 60 });
    },
  );

  it('a video playing through hidden and shown again is one session, sent by the page when it pauses on show', async () => {
    const view = renderPlayScreen({ loopId: null, wholeSong: original(true) });
    view.seconds(30);
    setVisibility('hidden');
    view.seconds(30);
    setVisibility('visible');
    view.seconds(30);
    view.hook.rerender({ loopId: null, wholeSong: original(false) });

    await waitFor(() => expect(songLogged()).toHaveLength(1));
    expect(songLogged()[0]).toMatchObject({ source: 'original', duration_seconds: 90 });
    expect(keptAlive()).toEqual([]);
  });

  it('a page left while its video plays hidden sends the session with keepalive, once', async () => {
    const view = renderPlayScreen({ loopId: null, wholeSong: original(true) });
    view.seconds(40);
    setVisibility('hidden');
    view.seconds(20);
    firePageEvent('pagehide');

    await waitFor(() => expect(keptAlive()).toHaveLength(1));
    expect(keptAlive()[0]).toMatchObject({ source: 'original', duration_seconds: 60 });
    // The screen then goes: nothing is left to send.
    view.hook.unmount();
    await settle();
    expect(keptAlive()).toHaveLength(1);
    expect(songLogged()).toEqual([]);
  });

  it('a loop left set up on the tab under a playing video counts nothing to the loop', async () => {
    const view = renderPlayScreen({ loopId: 'loop-a', wholeSong: original(true) });
    view.seconds(60);
    view.hook.rerender({ loopId: 'loop-a', wholeSong: original(false) });

    await waitFor(() => expect(songLogged()).toHaveLength(1));
    expect(songLogged()[0]).toMatchObject({ source: 'original', duration_seconds: 60 });
    await settle();
    expect(logged()).toEqual([]);
  });

  it('the tab playing on while the source switch goes to a video ends the tab’s session there', async () => {
    const view = renderPlayScreen({ loopId: null, wholeSong: TAB });
    view.play();
    view.seconds(45);
    // The page stops the tab as the switch draws the video; the tracker hears both at once.
    view.hook.rerender({ loopId: null, wholeSong: original(false) });
    view.seconds(30);
    view.pause();

    await waitFor(() => expect(songLogged()).toHaveLength(1));
    await settle();
    expect(songLogged()).toEqual([
      expect.objectContaining({ source: 'tab', duration_seconds: 45 }),
    ]);
  });

  it('a video playing as the screen goes is logged as it goes', async () => {
    const view = renderPlayScreen({ loopId: null, wholeSong: original(true) });
    view.seconds(45);
    view.hook.unmount();

    await waitFor(() => expect(songLogged()).toHaveLength(1));
    expect(songLogged()[0]).toMatchObject({ source: 'original', duration_seconds: 45 });
  });
});

describe('free practice (Unit 23)', () => {
  interface Click {
    bpm: number;
    beatsPerBar: number;
    beatUnit: number;
  }
  const click = (bpm: number, beatsPerBar = 4, beatUnit = 4): Click => ({
    bpm,
    beatsPerBar,
    beatUnit,
  });

  /** Every free_sessions row sent through supabase-js so far. */
  const freeLogged = () =>
    queryResult.mock.calls
      .map(([call]) => call)
      .filter((call) => call.table === 'free_sessions' && opArgs(call, 'upsert'))
      .map((call) => opArgs(call, 'upsert')?.[0] as Record<string, unknown>);

  /** The tracker as the Free practice page wires it: no loop, no song, the click as a prop. */
  function renderFree(
    initial: Click = click(120),
    {
      strict = false,
      countsUntil,
      silent: silentAtFirst = false,
      drill: drillAtFirst,
    }: {
      strict?: boolean;
      countsUntil?: () => number | null;
      silent?: boolean;
      drill?: string;
    } = {},
  ) {
    const { engine, player } = loopPlayer();
    const queryClient = testQueryClient();
    const hook = renderHook(
      ({
        click: now,
        silent = false,
        groove,
        practiceId,
        drill,
      }: {
        click: Click;
        silent?: boolean;
        groove?: string;
        practiceId?: string;
        drill?: string | null;
      }) =>
        usePracticeTracker(player, usePlayerSnapshot(player), null, null, {
          click: now,
          groove,
          silent,
          practiceId,
          drill,
          countsUntil,
        }),
      {
        wrapper: wrapperFor(queryClient, signedInAs(USER)),
        initialProps: { click: initial, silent: silentAtFirst, drill: drillAtFirst } as {
          click: Click;
          groove?: string;
          silent?: boolean;
          practiceId?: string;
          drill?: string | null;
        },
        reactStrictMode: strict,
      },
    );
    /** That long passes; while the click sounds the synth reports its position, as a real one does. */
    const seconds = (count: number) => act(() => engine.runFor(count * 1000));
    /** The clock alone moves and nothing runs: a laptop asleep, a phone whose sound the system took. */
    const asleep = (count: number) => vi.setSystemTime(Date.now() + count * 1000);
    const play = () =>
      act(() => {
        player.play();
        engine.fire('stateChanged', { playing: true });
      });
    const pause = () =>
      act(() => {
        player.pause();
        engine.fire('stateChanged', { playing: false });
      });
    return { engine, player, queryClient, hook, seconds, asleep, play, pause };
  }

  describe('eligible time for a routine', () => {
    it('never reaches zero from an unconfirmed tail or loses the first resumed seconds after Repeat', async () => {
      const view = renderFree();
      const { eligibleMs, startTimer } = view.hook.result.current;
      view.play();
      view.seconds(299);
      view.asleep(2);
      expect(eligibleMs()).toBe(299000);
      const restart = startTimer();
      view.asleep(10);
      expect(eligibleMs() - restart).toBe(0);
      view.seconds(3);
      expect(eligibleMs() - restart).toBe(3000);
      view.pause();
      await waitFor(() => expect(freeLogged()).toHaveLength(1));
      expect(freeLogged()[0]).toMatchObject({ duration_seconds: 302 });
    });

    it('clips a short interval spanning Repeat while preserving the full saved session', async () => {
      const view = renderFree();
      const { eligibleMs, startTimer } = view.hook.result.current;
      view.play();
      view.seconds(30);
      view.asleep(2);
      const restart = startTimer();
      view.asleep(1);
      view.seconds(2);
      expect(eligibleMs() - restart).toBe(3000);
      view.asleep(1);
      view.pause();
      expect(eligibleMs() - restart).toBe(3000);
      await waitFor(() => expect(freeLogged()).toHaveLength(1));
      expect(freeLogged()[0]).toMatchObject({ duration_seconds: 36 });
    });

    it.each([
      ['Repeat pressed while paused', true],
      ['Repeat pressed while it sounded', false],
    ])('counts every second after the clock was set back during a pause: %s', async (_, paused) => {
      const view = renderFree();
      const { eligibleMs, startTimer } = view.hook.result.current;
      view.play();
      view.seconds(31);
      let restart = startTimer();
      view.pause();
      if (paused) restart = startTimer();
      view.asleep(-600);
      view.play();
      view.seconds(40);
      expect(eligibleMs() - restart).toBe(40_000);
      view.pause();
      await waitFor(() => expect(freeLogged()).toHaveLength(2));
      expect(freeLogged()[1]).toMatchObject({ duration_seconds: 40 });
    });

    it('previews only a qualifying free session without splitting it or saving the preview', async () => {
      const view = renderFree();
      const { endingFreeSession, eligibleMs } = view.hook.result.current;
      expect(endingFreeSession()).toBeNull();
      view.hook.rerender({ click: click(100), practiceId: 'doubles' });
      view.play();
      view.seconds(29.875);
      expect(endingFreeSession()).toBeNull();
      view.hook.rerender({ click: click(136, 3, 4), practiceId: 'doubles' });
      view.seconds(0.125);
      const preview = endingFreeSession();
      expect(preview).toMatchObject({
        practice_id: 'doubles',
        duration_seconds: 30,
        bpm: 100,
        last_click_bpm: 136,
        last_click_beats_per_bar: 3,
      });
      expect(view.hook.result.current.endingFreeSession).toBe(endingFreeSession);
      await settle();
      expect(freeLogged()).toHaveLength(0);
      view.seconds(5);
      view.hook.rerender({ click: click(90), practiceId: 'singles' });
      expect(endingFreeSession()).toBeNull();
      view.seconds(1);
      expect(eligibleMs()).toBe(36000);
      await waitFor(() => expect(freeLogged()).toHaveLength(1));
      expect(freeLogged()[0]).toMatchObject({
        id: preview!.id,
        duration_seconds: 35,
        practice_id: 'doubles',
        last_click_bpm: 136,
      });
    });

    it('ignores tab sessions when previewing the free practice that could be saved', () => {
      const view = renderTracker();
      view.playOn(40);
      expect(view.tracker().endingFreeSession()).toBeNull();
    });

    it('keeps exact milliseconds across short pauses, a muted minute and a logged stop without writing at a timer boundary', async () => {
      const view = renderFree(click(120), { strict: true });
      const elapsed = view.hook.result.current.eligibleMs;
      expect(elapsed()).toBe(0);
      view.play();
      view.seconds(3.125);
      view.pause();
      view.seconds(60);
      expect(elapsed()).toBe(3125);
      view.play();
      view.seconds(295.875);
      view.hook.rerender({ click: click(120), silent: true });
      view.seconds(60);
      expect(elapsed()).toBe(299000);
      view.hook.rerender({ click: click(130) });
      view.seconds(1);
      expect(elapsed()).toBe(300000);
      await settle();
      expect(freeLogged()).toHaveLength(0);
      view.seconds(2.625);
      view.pause();
      await waitFor(() => expect(freeLogged()).toHaveLength(1));
      expect(freeLogged()[0]).toMatchObject({ duration_seconds: 303, bpm: 120 });
      expect(view.hook.result.current.eligibleMs).toBe(elapsed);
      expect(elapsed()).toBe(302625);
      view.play();
      view.seconds(1);
      expect(elapsed()).toBe(303625);
    });

    it('includes discarded intervals across a target change and excludes hidden tab time', async () => {
      const view = renderTracker();
      const elapsed = view.tracker().eligibleMs;
      view.playOn(4.25);
      view.hook.rerender({ loopId: 'loop-b' });
      view.seconds(3);
      setVisibility('hidden');
      view.seconds(80);
      expect(elapsed()).toBe(7250);
      setVisibility('visible');
      view.seconds(2);
      view.pause();
      expect(elapsed()).toBe(9250);
      await settle();
      expect(logged()).toHaveLength(0);
      expect(keptAlive()).toHaveLength(0);
    });

    it('uses the same proof and idle cutoffs even while the click runs in the background', () => {
      const view = renderFree(click(100), { countsUntil: () => T0 + 20000 });
      const elapsed = view.hook.result.current.eligibleMs;
      act(() => {
        view.player.setCountInBars(1);
        view.player.play();
      });
      expect(view.player.getSnapshot().status).toBe('countingIn');
      view.seconds(2);
      act(() => view.engine.fire('stateChanged', { playing: true }));
      view.asleep(1);
      expect(elapsed()).toBe(0);
      view.seconds(3);
      expect(elapsed()).toBe(4000);
      setVisibility('hidden');
      view.asleep(10);
      expect(elapsed()).toBe(4000);
      view.seconds(7);
      expect(elapsed()).toBe(8000);
      view.pause();
      expect(elapsed()).toBe(8000);
    });
  });

  it('switches backing at the same BPM and counts only audible parts of the mix', async () => {
    const view = renderFree();
    view.hook.rerender({ click: click(120), groove: 'a' });
    view.play();
    view.seconds(20);
    view.hook.rerender({ click: click(120), groove: 'b' });
    view.seconds(15);
    view.hook.rerender({ click: click(120), groove: 'b', silent: true });
    view.seconds(50);
    view.hook.rerender({ click: click(120), groove: 'b' });
    view.seconds(10);
    view.pause();

    await waitFor(() => expect(freeLogged()).toHaveLength(1));
    expect(freeLogged()[0]).toMatchObject({ groove: 'b', duration_seconds: 45, bpm: 120 });
  });

  it('a minute to the click is one free session, with its start, duration, BPM and meter', async () => {
    const view = renderFree(click(96, 6, 8));
    view.play();
    view.seconds(60);
    view.pause();

    await waitFor(() => expect(freeLogged()).toHaveLength(1));
    expect(freeLogged()).toEqual([
      {
        id: expect.stringMatching(/^[0-9a-f-]{36}$/) as string,
        user_id: USER,
        started_at: '2026-11-23T18:00:00.000Z',
        duration_seconds: 60,
        bpm: 96,
        beats_per_bar: 6,
        beat_unit: 8,
      },
    ]);
    // No loop's and no song's, and nothing went round supabase-js.
    await settle();
    expect(logged()).toEqual([]);
    expect(fetchMock).not.toHaveBeenCalled();
    // Nothing is said of it as it is logged; it is still the last one logged.
    expect(view.hook.result.current.lastLogged).toMatchObject({ kind: 'free', bpm: 96 });
  });

  it('on a drill (Unit 33), the row has its key; another drill mid-click is a session of its own', async () => {
    const view = renderFree(click(92), { drill: 'single-paradiddle' });
    view.play();
    view.seconds(40);
    act(() => view.hook.rerender({ click: click(70), drill: 'flam-tap' }));
    view.seconds(45);
    act(() => view.hook.rerender({ click: click(70), drill: null }));
    view.seconds(50);
    view.pause();

    await waitFor(() => expect(freeLogged()).toHaveLength(3));
    expect(freeLogged()).toMatchObject([
      { drill: 'single-paradiddle', bpm: 92, duration_seconds: 40 },
      { drill: 'flam-tap', bpm: 70, duration_seconds: 45 },
      { bpm: 70, duration_seconds: 50 },
    ]);
    expect(freeLogged()[2]).not.toHaveProperty('drill');
    expect(new Set(freeLogged().map((row) => row.id)).size).toBe(3);
  });

  it('20 seconds logs nothing until it is added to', async () => {
    const view = renderFree();
    view.play();
    view.seconds(20);
    view.pause();
    await settle();
    expect(freeLogged()).toEqual([]);

    view.seconds(100);
    view.play();
    view.seconds(15);
    view.pause();

    await waitFor(() => expect(freeLogged()).toHaveLength(1));
    expect(freeLogged()[0]).toMatchObject({ duration_seconds: 35 });
  });

  it('is logged at the BPM and meter most of it was played at, by the whole BPM that was set', async () => {
    const view = renderFree(click(105));
    view.play();
    view.seconds(60);
    // 105 and 106 are both "88%" of the click score's 120: told apart all the same.
    view.hook.rerender({ click: click(106) });
    view.seconds(10);
    view.hook.rerender({ click: click(106, 3, 4) });
    view.seconds(5);
    view.pause();

    await waitFor(() => expect(freeLogged()).toHaveLength(1));
    expect(freeLogged()[0]).toMatchObject({
      duration_seconds: 75,
      bpm: 105,
      beats_per_bar: 4,
      beat_unit: 4,
    });
  });

  it('keeps counting with the page hidden while the click sounds, and then goes with keepalive', async () => {
    const view = renderFree();
    view.play();
    view.seconds(20);
    setVisibility('hidden');
    view.seconds(40);
    await settle();
    // Hiding the page ended nothing.
    expect(freeLogged()).toEqual([]);
    expect(fetchMock).not.toHaveBeenCalled();

    view.pause();

    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(1));
    expect(String(fetchMock.mock.calls[0]![0])).toContain('/rest/v1/free_sessions');
    expect(keptAlive()).toEqual([expect.objectContaining({ duration_seconds: 60, bpm: 120 })]);
    await settle();
    expect(freeLogged()).toEqual([]);
  });

  it('shown again while it still plays, it is one session sent by the page', async () => {
    const view = renderFree();
    view.play();
    view.seconds(20);
    setVisibility('hidden');
    view.seconds(20);
    setVisibility('visible');
    view.seconds(20);
    view.pause();

    await waitFor(() => expect(freeLogged()).toHaveLength(1));
    expect(freeLogged()[0]).toMatchObject({ duration_seconds: 60 });
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('the page left while it plays sends the session with keepalive, once', async () => {
    const view = renderFree();
    view.play();
    view.seconds(45);
    firePageEvent('pagehide');

    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(1));
    expect(keptAlive()).toEqual([expect.objectContaining({ duration_seconds: 45 })]);
    view.hook.unmount();
    await settle();
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(freeLogged()).toEqual([]);
  });

  it('another route opened while it plays logs it as the screen goes', async () => {
    const view = renderFree();
    view.play();
    view.seconds(45);
    view.hook.unmount();
    view.queryClient.mount();

    await waitFor(() => expect(freeLogged()).toHaveLength(1));
    expect(freeLogged()[0]).toMatchObject({ duration_seconds: 45 });
    view.queryClient.unmount();
  });

  it('counts nothing past the limit the page sets, however late the stop is heard', async () => {
    // The idle stop's deadline, 40 seconds in. The laptop then slept for three hours.
    const view = renderFree(click(120), { countsUntil: () => T0 + 40_000 });
    view.play();
    view.seconds(3 * 60 * 60);
    view.pause();

    await waitFor(() => expect(freeLogged()).toHaveLength(1));
    expect(freeLogged()[0]).toMatchObject({
      started_at: '2026-11-23T18:00:00.000Z',
      duration_seconds: 40,
    });
  });

  it('a limit still ahead, or none, changes nothing', async () => {
    const ahead = renderFree(click(120), { countsUntil: () => T0 + 3_600_000 });
    ahead.play();
    ahead.seconds(50);
    ahead.pause();
    await waitFor(() => expect(freeLogged()).toHaveLength(1));
    expect(freeLogged()[0]).toMatchObject({ duration_seconds: 50 });

    const none = renderFree(click(120), { countsUntil: () => null });
    none.play();
    none.seconds(70);
    none.pause();
    await waitFor(() => expect(freeLogged()).toHaveLength(2));
    expect(freeLogged()[1]).toMatchObject({ duration_seconds: 70 });
  });

  it('under StrictMode a minute is still one session, sent once', async () => {
    const view = renderFree(click(120), { strict: true });
    view.play();
    view.seconds(60);
    view.pause();

    await waitFor(() => expect(freeLogged()).toHaveLength(1));
    await settle();
    expect(freeLogged()).toHaveLength(1);
    expect(freeLogged()[0]).toMatchObject({ duration_seconds: 60 });
  });

  it('offline it waits on the device, holds up Sign out, and is logged once when the connection is back', async () => {
    const view = renderFree();
    act(() => onlineManager.setOnline(false));
    view.play();
    view.seconds(60);
    view.pause();

    await waitFor(() => expect(view.hook.result.current.waiting).toHaveLength(1));
    expect(freeLogged()).toEqual([]);
    await waitFor(async () => expect(await outboxEntries(USER)).toHaveLength(1));
    expect((await outboxEntries(USER))[0]).toMatchObject({
      kind: 'session',
      record: { kind: 'free', durationSeconds: 60, bpm: 120 },
    });
    expect(hasUnsentWrites(view.queryClient, USER)).toBe(true);

    act(() => onlineManager.setOnline(true));

    await waitFor(() => expect(freeLogged()).toHaveLength(1));
    await waitFor(() => expect(view.hook.result.current.waiting).toEqual([]));
    await waitFor(async () => expect(await outboxEntries(USER)).toEqual([]));
    expect(freeLogged()).toHaveLength(1);
  });

  it('a free session an earlier page left in the outbox is sent to free_sessions by the replay', async () => {
    await offlineDb.outbox.put({
      kind: 'session',
      id: 'free-left-over',
      userId: USER,
      queuedAt: T0,
      record: {
        kind: 'free',
        id: 'free-left-over',
        startedAt: '2026-11-22T18:00:00.000Z',
        durationSeconds: 300,
        bpm: 88,
        beatsPerBar: 5,
        beatUnit: 4,
      },
    });
    const queryClient = testQueryClient();
    renderHook(() => useOutboxReplay(), { wrapper: wrapperFor(queryClient, signedInAs(USER)) });

    await waitFor(() => expect(freeLogged()).toHaveLength(1));
    expect(freeLogged()[0]).toEqual({
      id: 'free-left-over',
      user_id: USER,
      started_at: '2026-11-22T18:00:00.000Z',
      duration_seconds: 300,
      bpm: 88,
      beats_per_bar: 5,
      beat_unit: 4,
    });
    await waitFor(async () => expect(await outboxEntries(USER)).toEqual([]));
  });

  it('a drill’s session waits in the outbox while the server has no column for it, and is sent once it has', async () => {
    const record = {
      kind: 'free' as const,
      id: 'drill-left',
      startedAt: '2026-11-22T18:00:00.000Z',
      durationSeconds: 300,
      bpm: 88,
      beatsPerBar: 4,
      beatUnit: 4,
      drill: 'flam-tap',
      lastClick: click(96),
    };
    await offlineDb.outbox.put({
      kind: 'session',
      id: record.id,
      userId: USER,
      queuedAt: T0,
      record,
    });
    let migrated = false;
    const respond = queryResult.getMockImplementation()!;
    queryResult.mockImplementation(async (call) =>
      !migrated && call.table === 'free_sessions' && opArgs(call, 'upsert')
        ? { data: null, error: { code: 'PGRST204', message: 'no drill column' } }
        : respond(call),
    );
    const queryClient = testQueryClient();
    renderHook(() => useOutboxReplay(), { wrapper: wrapperFor(queryClient, signedInAs(USER)) });

    await waitFor(() => expect(freeLogged()).toHaveLength(1));
    await settle();
    expect(await outboxEntries(USER)).toHaveLength(1);

    migrated = true;
    // The next try is a second later, in real time.
    await waitFor(async () => expect(await outboxEntries(USER)).toEqual([]), { timeout: 4000 });
    expect(freeLogged().at(-1)).toMatchObject({ drill: 'flam-tap', last_click_bpm: 96 });
  });

  // 23 Test, round 2 (after the merge with Unit 22): one outbox, every kind of session in it.
  it.each([false, true])(
    'a loop’s, a whole song’s and a free session left by an earlier page are each sent to their own table by the replay, once (StrictMode: %s)',
    async (strict) => {
      const startedAt = '2026-11-22T18:00:00.000Z';
      const left = (record: TrackedRecord, userId = USER): OutboxEntry => ({
        kind: 'session',
        id: record.id,
        userId,
        queuedAt: T0,
        record,
      });
      await offlineDb.outbox.bulkPut([
        // A loop's record as every build has written it: no `kind` at all.
        left({
          id: 'loop-left',
          loopId: 'loop-a',
          startedAt,
          durationSeconds: 120,
          speedRatio: 0.8,
          repeats: 9,
        }),
        left({
          kind: 'free',
          id: 'free-left',
          groove: 'archived-key',
          startedAt,
          durationSeconds: 300,
          bpm: 88,
          beatsPerBar: 5,
          beatUnit: 4,
        }),
        left({
          kind: 'song',
          id: 'song-left',
          songId: 'song-1',
          source: 'original',
          startedAt,
          durationSeconds: 200,
          speedRatio: 1,
        }),
        // Another user's free practice on the same device: not this sign-in's to send.
        left(
          {
            kind: 'free',
            id: 'free-theirs',
            startedAt,
            durationSeconds: 60,
            bpm: 60,
            beatsPerBar: 4,
            beatUnit: 4,
          },
          'user-2',
        ),
      ]);
      const queryClient = testQueryClient();
      renderHook(() => useOutboxReplay(), {
        wrapper: wrapperFor(queryClient, signedInAs(USER)),
        reactStrictMode: strict,
      });

      const sentTo = (table: string) =>
        queryResult.mock.calls
          .map(([call]) => call)
          .filter((call) => call.table === table && opArgs(call, 'upsert'))
          .map((call) => opArgs(call, 'upsert')?.[0] as Record<string, unknown>);
      await waitFor(async () => expect(await outboxEntries(USER)).toEqual([]));
      await settle();

      expect(sentTo('practice_sessions')).toEqual([
        {
          id: 'loop-left',
          user_id: USER,
          loop_id: 'loop-a',
          started_at: '2026-11-22T18:00:00.000Z',
          duration_seconds: 120,
          speed_ratio: 0.8,
          repeats: 9,
        },
      ]);
      expect(sentTo('free_sessions')).toEqual([
        {
          id: 'free-left',
          groove: 'archived-key',
          user_id: USER,
          started_at: '2026-11-22T18:00:00.000Z',
          duration_seconds: 300,
          bpm: 88,
          beats_per_bar: 5,
          beat_unit: 4,
        },
      ]);
      expect(sentTo('song_sessions')).toEqual([
        expect.objectContaining({ id: 'song-left', user_id: USER, source: 'original' }),
      ]);
      // The other user's stays where it is, unsent and unread.
      expect((await offlineDb.outbox.toArray()).map((entry) => entry.id)).toEqual(['free-theirs']);
    },
  );

  describe('what must not be recorded', () => {
    it('a click running at volume 0 counts nothing, and raising it carries the session on', async () => {
      const view = renderFree();
      view.play();
      view.seconds(20);
      view.hook.rerender({ click: click(120), silent: true });
      view.seconds(3600);
      view.hook.rerender({ click: click(120), silent: false });
      view.seconds(15);
      view.pause();

      await waitFor(() => expect(freeLogged()).toHaveLength(1));
      expect(freeLogged()[0]).toMatchObject({
        started_at: '2026-11-23T18:00:00.000Z',
        duration_seconds: 35,
      });
    });

    it('silent from the start to the end, on show or hidden, it is never a session', async () => {
      const view = renderFree(click(120), { silent: true });
      view.play();
      view.seconds(600);
      setVisibility('hidden');
      view.seconds(600);
      setVisibility('visible');
      view.seconds(600);
      view.pause();
      view.hook.unmount();
      await settle();

      expect(freeLogged()).toEqual([]);
      expect(fetchMock).not.toHaveBeenCalled();
      expect(await outboxEntries(USER)).toEqual([]);
    });

    it('a BPM set while it ran silent has none of the session’s time', async () => {
      const view = renderFree(click(100));
      view.play();
      view.seconds(40);
      view.hook.rerender({ click: click(180), silent: true });
      view.seconds(3600);
      view.hook.rerender({ click: click(180), silent: false });
      view.seconds(10);
      view.pause();

      await waitFor(() => expect(freeLogged()).toHaveLength(1));
      expect(freeLogged()[0]).toMatchObject({ duration_seconds: 50, bpm: 100 });
    });

    it('paused with the page hidden for hours, nothing is sent from the hidden page or after', async () => {
      const view = renderFree();
      view.play();
      view.seconds(20);
      view.pause();
      setVisibility('hidden');
      view.seconds(5 * 60 * 60);
      firePageEvent('pagehide');
      await settle();

      expect(freeLogged()).toEqual([]);
      expect(fetchMock).not.toHaveBeenCalled();
    });

    it('the limit holds on every way out: a page left hours late sends only what came before it', async () => {
      const left = renderFree(click(120), { countsUntil: () => T0 + 40_000 });
      left.play();
      left.seconds(3 * 60 * 60);
      firePageEvent('pagehide');
      await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(1));
      expect(keptAlive()).toEqual([expect.objectContaining({ duration_seconds: 40 })]);
    });

    it('and a screen that goes hours late logs only what came before it', async () => {
      const view = renderFree(click(120), { countsUntil: () => T0 + 40_000 });
      view.play();
      view.seconds(3 * 60 * 60);
      view.hook.unmount();
      view.queryClient.mount();

      await waitFor(() => expect(freeLogged()).toHaveLength(1));
      expect(freeLogged()[0]).toMatchObject({ duration_seconds: 40 });
      view.queryClient.unmount();
    });

    it('a limit that falls under the minimum leaves no session, however long the click ran on', async () => {
      const view = renderFree(click(120), { countsUntil: () => T0 + 20_000 });
      view.play();
      view.seconds(3 * 60 * 60);
      view.pause();
      view.hook.unmount();
      await settle();

      expect(freeLogged()).toEqual([]);
      expect(fetchMock).not.toHaveBeenCalled();
    });

    it('a limit that moves on (a press) counts up to where it stands when the stop is heard', async () => {
      let limit = T0 + 40_000;
      const view = renderFree(click(120), { countsUntil: () => limit });
      view.play();
      view.seconds(30);
      // A press 30 seconds in: the hour starts again.
      limit = T0 + 30_000 + 40_000;
      view.seconds(3 * 60 * 60);
      view.pause();

      await waitFor(() => expect(freeLogged()).toHaveLength(1));
      expect(freeLogged()[0]).toMatchObject({ duration_seconds: 70 });
    });
  });

  describe('asleep with the click on (23 QA issue 1): time counts only while the player proves it sounds', () => {
    it('40 seconds of click, half an hour asleep, then Pause: a session of 40 seconds', async () => {
      const view = renderFree();
      view.play();
      view.seconds(40);
      view.asleep(30 * 60);
      view.pause();

      await waitFor(() => expect(freeLogged()).toHaveLength(1));
      expect(freeLogged()[0]).toMatchObject({
        started_at: '2026-11-23T18:00:00.000Z',
        duration_seconds: 40,
      });
    });

    it('five seconds of click and half an hour asleep is no session at all', async () => {
      const view = renderFree();
      view.play();
      view.seconds(5);
      view.asleep(30 * 60);
      view.pause();
      view.hook.unmount();
      await settle();

      expect(freeLogged()).toEqual([]);
      expect(fetchMock).not.toHaveBeenCalled();
    });

    it('the click heard again after the sleep carries the session on: one row, without the sleep', async () => {
      const view = renderFree();
      view.play();
      view.seconds(40);
      view.asleep(30 * 60);
      view.seconds(20);
      view.pause();

      await waitFor(() => expect(freeLogged()).toHaveLength(1));
      expect(freeLogged()[0]).toMatchObject({
        started_at: '2026-11-23T18:00:00.000Z',
        duration_seconds: 60,
      });
      await settle();
      expect(freeLogged()).toHaveLength(1);
    });

    it('asleep while hidden, then hidden still when paused: the keepalive row has no sleep in it', async () => {
      const view = renderFree();
      view.play();
      view.seconds(40);
      setVisibility('hidden');
      view.asleep(30 * 60);
      view.pause();

      await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(1));
      expect(keptAlive()).toEqual([expect.objectContaining({ duration_seconds: 40 })]);
      expect(freeLogged()).toEqual([]);
    });

    it('the page shown again as the first thing after the sleep proves nothing', async () => {
      const view = renderFree();
      view.play();
      view.seconds(40);
      setVisibility('hidden');
      view.asleep(30 * 60);
      // Waking shows the page before the synth has reported anything.
      setVisibility('visible');
      view.pause();

      await waitFor(() => expect(freeLogged()).toHaveLength(1));
      expect(freeLogged()[0]).toMatchObject({ duration_seconds: 40 });
    });

    it('the page left as the first thing after the sleep sends only what was heard', async () => {
      const view = renderFree();
      view.play();
      view.seconds(45);
      view.asleep(30 * 60);
      firePageEvent('pagehide');

      await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(1));
      expect(keptAlive()).toEqual([expect.objectContaining({ duration_seconds: 45 })]);
    });

    it('and so does the screen going', async () => {
      const view = renderFree();
      view.play();
      view.seconds(45);
      view.asleep(30 * 60);
      view.hook.unmount();
      view.queryClient.mount();

      await waitFor(() => expect(freeLogged()).toHaveLength(1));
      expect(freeLogged()[0]).toMatchObject({ duration_seconds: 45 });
      view.queryClient.unmount();
    });

    it('the BPM on show through the sleep takes no share of the session', async () => {
      const view = renderFree(click(100));
      view.play();
      view.seconds(60);
      view.hook.rerender({ click: click(140) });
      view.seconds(10);
      view.asleep(8 * 60 * 60);
      view.pause();

      await waitFor(() => expect(freeLogged()).toHaveLength(1));
      expect(freeLogged()[0]).toMatchObject({ duration_seconds: 70, bpm: 100 });
    });

    it('a BPM set as the first thing after the sleep takes none of it either', async () => {
      const view = renderFree(click(100));
      view.play();
      view.seconds(40);
      view.asleep(30 * 60);
      view.hook.rerender({ click: click(140) });
      view.seconds(10);
      view.pause();

      await waitFor(() => expect(freeLogged()).toHaveLength(1));
      expect(freeLogged()[0]).toMatchObject({ duration_seconds: 50, bpm: 100 });
    });

    it('a background tab is not asleep: ten minutes hidden with the synth reporting is ten minutes', async () => {
      const view = renderFree();
      view.play();
      view.seconds(20);
      setVisibility('hidden');
      // No timer of the page runs in this file (only the clock is faked): the proof
      // comes from the player's own events, as it does under a tab's timer throttling.
      view.seconds(600);
      setVisibility('visible');
      view.pause();

      await waitFor(() => expect(freeLogged()).toHaveLength(1));
      expect(freeLogged()[0]).toMatchObject({ duration_seconds: 620 });
    });

    it('the sleep straddling the limit: 50 minutes heard, asleep past the hour, nothing after it', async () => {
      const view = renderFree(click(120), { countsUntil: () => T0 + 3_600_000 });
      view.play();
      view.seconds(50 * 60);
      view.asleep(30 * 60);
      // Awake at 1 h 20: the click sounds on until the idle stop's timer gets its turn.
      view.seconds(30);
      view.pause();

      await waitFor(() => expect(freeLogged()).toHaveLength(1));
      expect(freeLogged()[0]).toMatchObject({ duration_seconds: 3000 });
    });

    it('asleep inside the limit and heard again up to it: both stretches, capped at the limit', async () => {
      const view = renderFree(click(120), { countsUntil: () => T0 + 3_600_000 });
      view.play();
      view.seconds(10 * 60);
      view.asleep(30 * 60);
      // From minute 40 to the hour is 20 minutes; the click runs on 10 more past it.
      view.seconds(30 * 60);
      view.pause();

      await waitFor(() => expect(freeLogged()).toHaveLength(1));
      expect(freeLogged()[0]).toMatchObject({ duration_seconds: 30 * 60 });
    });

    it('silent through the sleep and after it: the synth’s reports at volume 0 prove nothing', async () => {
      const view = renderFree();
      view.play();
      view.seconds(40);
      view.hook.rerender({ click: click(120), silent: true });
      view.seconds(600);
      view.asleep(30 * 60);
      view.seconds(600);
      view.pause();

      await waitFor(() => expect(freeLogged()).toHaveLength(1));
      expect(freeLogged()[0]).toMatchObject({ duration_seconds: 40 });
    });

    it('with effects run twice (StrictMode) the proofs are heard once and the sleep is still left out', async () => {
      const view = renderFree(click(120), { strict: true });
      view.play();
      view.seconds(40);
      view.asleep(30 * 60);
      view.seconds(20);
      view.pause();

      await waitFor(() => expect(freeLogged()).toHaveLength(1));
      expect(freeLogged()[0]).toMatchObject({ duration_seconds: 60 });
    });

    it('a loop’s screen needs no proof and asks for none: its time is the clock’s, as before', async () => {
      const view = renderTracker();
      view.loopBars5To8();
      view.play();
      // Nothing reported for ten minutes; a loop's page on show is its own evidence.
      view.seconds(600);
      view.pause();

      await waitFor(() => expect(queryResult).toHaveBeenCalled());
      const sent = queryResult.mock.calls
        .map(([call]) => call)
        .filter((call) => call.table === 'practice_sessions' && opArgs(call, 'upsert'))
        .map((call) => opArgs(call, 'upsert')?.[0] as Record<string, unknown>);
      expect(sent).toEqual([expect.objectContaining({ duration_seconds: 600 })]);
    });
  });

  describe('a log that does not get through', () => {
    it('a keepalive from the hidden page that failed is sent again by the page, the same row, once', async () => {
      fetchMock.mockRejectedValue(new TypeError('Failed to fetch'));
      const view = renderFree(click(96, 6, 8));
      view.play();
      view.seconds(20);
      setVisibility('hidden');
      view.seconds(40);
      view.pause();

      await waitFor(() => expect(freeLogged()).toHaveLength(1));
      expect(keptAlive()).toHaveLength(1);
      expect(freeLogged()[0]).toEqual(keptAlive()[0]);
      expect(freeLogged()[0]).toMatchObject({ duration_seconds: 60, bpm: 96, beats_per_bar: 6 });
      await settle();
      expect(freeLogged()).toHaveLength(1);
      await waitFor(async () => expect(await outboxEntries(USER)).toEqual([]));
    });

    it('a refusal is kept for Try again, which sends the row that failed though the click has changed since', async () => {
      queryResult.mockResolvedValueOnce({
        data: null,
        error: { message: 'new row violates a check', code: '23514' },
      });
      const view = renderFree(click(96));
      view.play();
      view.seconds(60);
      view.pause();
      await waitFor(() => expect(view.hook.result.current.unsaved).toHaveLength(1));
      const refused = freeLogged()[0]!;

      view.hook.rerender({ click: click(200, 7, 8) });
      act(() => view.hook.result.current.retryUnsaved());

      await waitFor(() => expect(view.hook.result.current.unsaved).toEqual([]));
      expect(freeLogged()).toHaveLength(2);
      expect(freeLogged()[1]).toEqual(refused);
      expect(freeLogged()[1]).toMatchObject({ bpm: 96, beats_per_bar: 4 });
    });

    it('a request the connection dropped is sent again by itself, the same session', async () => {
      queryResult.mockResolvedValueOnce({
        data: null,
        error: { message: 'TypeError: Failed to fetch', code: '' },
      });
      const view = renderFree();
      view.play();
      view.seconds(60);
      view.pause();

      await waitFor(() => expect(freeLogged()).toHaveLength(2), { timeout: 5000 });
      expect(freeLogged()[1]).toEqual(freeLogged()[0]);
      expect(view.hook.result.current.unsaved).toEqual([]);
      await waitFor(async () => expect(await outboxEntries(USER)).toEqual([]));
    });
  });

  describe('a sign-out the server forces while the click plays', () => {
    function signedIn(userId = USER) {
      localStorage.setItem(FAKE_AUTH_STORAGE_KEY, JSON.stringify(fakeSession(userId)));
      fakeSupabase.auth.getSession.mockResolvedValue({
        data: { session: fakeSession(userId) },
        error: null,
      });
    }
    function serverSignsOut(queryClient: ReturnType<typeof testQueryClient>) {
      localStorage.removeItem(FAKE_AUTH_STORAGE_KEY);
      fakeSupabase.auth.getSession.mockResolvedValue({ data: { session: null }, error: null });
      queryClient.clear();
      void clearOfflineData();
    }

    it('keeps the session on the device under its user, sends nothing, and logs it once when they sign in again', async () => {
      signedIn();
      const view = renderFree(click(132, 5, 4));
      view.play();
      view.seconds(45);

      serverSignsOut(view.queryClient);
      view.hook.unmount();
      await settle();
      await settle();

      expect(freeLogged()).toEqual([]);
      expect(fetchMock).not.toHaveBeenCalled();
      const kept = await offlineDb.outbox.toArray();
      expect(kept).toEqual([
        expect.objectContaining({
          kind: 'session',
          userId: USER,
          record: expect.objectContaining({
            kind: 'free',
            durationSeconds: 45,
            bpm: 132,
            beatsPerBar: 5,
            beatUnit: 4,
          }) as unknown,
        }),
      ]);

      signedIn();
      renderHook(() => useOutboxReplay(), {
        wrapper: wrapperFor(testQueryClient(), signedInAs(USER)),
      });
      await waitFor(() => expect(freeLogged()).toHaveLength(1));
      expect(freeLogged()[0]).toMatchObject({
        id: kept[0]!.id,
        user_id: USER,
        duration_seconds: 45,
        bpm: 132,
      });
      await waitFor(async () => expect(await offlineDb.outbox.count()).toBe(0));
      await settle();
      expect(freeLogged()).toHaveLength(1);
    });

    it('is never sent for another user who signs in on the page', async () => {
      signedIn();
      const view = renderFree();
      view.play();
      view.seconds(45);
      serverSignsOut(view.queryClient);
      view.hook.unmount();
      await settle();

      signedIn('user-2');
      renderHook(() => useOutboxReplay(), {
        wrapper: wrapperFor(testQueryClient(), signedInAs('user-2')),
      });
      await settle();
      await settle();

      expect(freeLogged()).toEqual([]);
      expect((await offlineDb.outbox.toArray()).map((entry) => entry.userId)).toEqual([USER]);
    });
  });

  // 23 Test, round 2. The proof of sound from the other side: what could still be counted
  // with nothing sounding, and what real practice could be lost.
  describe('proof of sound, attacked (23 Test round 2)', () => {
    /** The clock alone moves and the synth reports nothing: the sound is gone, the player says it plays. */
    const unheard = (view: ReturnType<typeof renderFree>, count: number) => view.asleep(count);
    /** A position the engine reports for a move (a seek, a stop, a change of tempo): no samples played. */
    const seekReported = (view: ReturnType<typeof renderFree>) =>
      act(() => view.engine.fire('position', { tick: 0, seek: true }));

    it('the sound gone from the first Play: ten goes of four seconds are no session, and nothing waits on the device', async () => {
      const view = renderFree();
      for (let go = 0; go < 10; go++) {
        view.play();
        unheard(view, 4);
        view.pause();
        unheard(view, 6);
      }
      view.hook.unmount();
      await settle();

      expect(freeLogged()).toEqual([]);
      expect(fetchMock).not.toHaveBeenCalled();
      expect(await outboxEntries(USER)).toEqual([]);
    });

    it('after a sleep with the sound gone, the tempo stepped every four seconds for a minute: the session is what was heard, at the BPM it was heard at', async () => {
      const view = renderFree(click(100));
      view.play();
      view.seconds(40);
      view.asleep(30 * 60);
      for (let press = 0; press < 15; press++) {
        view.hook.rerender({ click: click(101 + press) });
        unheard(view, 4);
      }
      view.pause();

      await waitFor(() => expect(freeLogged()).toHaveLength(1));
      expect(freeLogged()[0]).toMatchObject({ duration_seconds: 40, bpm: 100 });
    });

    it('a change of tempo is reported by the synth as a move, and a move is no proof: the same presses with those reports add nothing', async () => {
      const view = renderFree(click(100));
      view.play();
      view.seconds(40);
      view.asleep(30 * 60);
      for (let press = 0; press < 15; press++) {
        view.hook.rerender({ click: click(101 + press) });
        // alphaTab reports the position it moved to for the new tempo, sound or no sound.
        seekReported(view);
        unheard(view, 4);
      }
      view.pause();

      await waitFor(() => expect(freeLogged()).toHaveLength(1));
      expect(freeLogged()[0]).toMatchObject({ duration_seconds: 40, bpm: 100 });
    });

    it('nor is the move back to the start that a stop reports: Play and Pause with the sound gone, each stop’s report landing first', async () => {
      const view = renderFree();
      for (let go = 0; go < 10; go++) {
        view.play();
        unheard(view, 4);
        // The stop's own report reaches the page before the page has drawn the stop.
        seekReported(view);
        view.pause();
        unheard(view, 6);
      }
      view.hook.unmount();
      await settle();

      expect(freeLogged()).toEqual([]);
      expect(fetchMock).not.toHaveBeenCalled();
    });

    it('with effects run twice (StrictMode) a move is still no proof, and the sound still is', async () => {
      const view = renderFree(click(100), { strict: true });
      view.play();
      view.seconds(40);
      view.asleep(30 * 60);
      for (let press = 0; press < 10; press++) {
        view.hook.rerender({ click: click(101 + press) });
        seekReported(view);
        unheard(view, 4);
      }
      view.seconds(20);
      view.pause();

      await waitFor(() => expect(freeLogged()).toHaveLength(1));
      await settle();
      // Forty seconds at 100, then the last press's stretch once it was heard: its four
      // seconds of trust and twenty of sound at 110. One row, sent once.
      expect(freeLogged()).toEqual([expect.objectContaining({ duration_seconds: 64, bpm: 100 })]);
    });

    it('a move reported while it really sounds changes nothing: a minute with a seek every second is a minute', async () => {
      const view = renderFree();
      view.play();
      for (let second = 0; second < 60; second++) {
        view.seconds(1);
        seekReported(view);
      }
      view.pause();

      await waitFor(() => expect(freeLogged()).toHaveLength(1));
      expect(freeLogged()[0]).toMatchObject({ duration_seconds: 60 });
    });

    it('the volume turned down and up again and again with the sound gone adds nothing', async () => {
      const view = renderFree();
      view.play();
      view.seconds(40);
      view.asleep(30 * 60);
      for (let turn = 0; turn < 12; turn++) {
        view.hook.rerender({ click: click(120), silent: true });
        unheard(view, 1);
        view.hook.rerender({ click: click(120), silent: false });
        unheard(view, 4);
      }
      view.pause();

      await waitFor(() => expect(freeLogged()).toHaveLength(1));
      expect(freeLogged()[0]).toMatchObject({ duration_seconds: 40 });
    });

    it('a stall inside the tolerance keeps its time, and one outside it loses only itself', async () => {
      const view = renderFree();
      view.play();
      view.seconds(20);
      // A metronome sound's rebuild, a busy main thread: nothing reported for four seconds.
      unheard(view, 4);
      view.seconds(20);
      // And for six: longer than anything measured with the click really going.
      unheard(view, 6);
      view.seconds(20);
      view.pause();

      await waitFor(() => expect(freeLogged()).toHaveLength(1));
      expect(freeLogged()[0]).toMatchObject({ duration_seconds: 64 });
    });

    it('three short goes with two sleeps and a pause between them add up to one session of what was heard', async () => {
      const view = renderFree();
      view.play();
      view.seconds(20);
      view.asleep(30 * 60);
      view.seconds(5);
      view.asleep(60 * 60);
      view.pause();
      await settle();
      // 25 seconds heard: nothing yet, however long the clock ran.
      expect(freeLogged()).toEqual([]);

      view.play();
      view.seconds(10);
      view.pause();

      await waitFor(() => expect(freeLogged()).toHaveLength(1));
      expect(freeLogged()[0]).toMatchObject({
        started_at: '2026-11-23T18:00:00.000Z',
        duration_seconds: 35,
      });
    });

    it('hidden as the first thing after the sleep, then the page left: the keepalive row is what was heard', async () => {
      const view = renderFree();
      view.play();
      view.seconds(45);
      view.asleep(30 * 60);
      setVisibility('hidden');
      await settle();
      expect(fetchMock).not.toHaveBeenCalled();
      firePageEvent('pagehide');

      await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(1));
      expect(keptAlive()).toEqual([expect.objectContaining({ duration_seconds: 45 })]);
    });

    it('a sign-out the server forces as the first thing after the sleep keeps only what was heard, for that user', async () => {
      localStorage.setItem(FAKE_AUTH_STORAGE_KEY, JSON.stringify(fakeSession(USER)));
      const view = renderFree(click(132));
      view.play();
      view.seconds(45);
      view.asleep(8 * 60 * 60);

      localStorage.removeItem(FAKE_AUTH_STORAGE_KEY);
      fakeSupabase.auth.getSession.mockResolvedValue({ data: { session: null }, error: null });
      view.queryClient.clear();
      void clearOfflineData();
      view.hook.unmount();
      await settle();
      await settle();

      expect(freeLogged()).toEqual([]);
      expect(fetchMock).not.toHaveBeenCalled();
      expect(await offlineDb.outbox.toArray()).toEqual([
        expect.objectContaining({
          userId: USER,
          record: expect.objectContaining({
            kind: 'free',
            durationSeconds: 45,
            bpm: 132,
          }) as unknown,
        }),
      ]);
    });

    it('a player handed over after the screen opened (alphaTab still loading) is listened to from then on', async () => {
      const { engine, player } = loopPlayer();
      const hook = renderHook(
        ({ ready }: { ready: boolean }) =>
          usePracticeTracker(ready ? player : null, usePlayerSnapshot(player), null, null, {
            click: click(120),
          }),
        {
          wrapper: wrapperFor(testQueryClient(), signedInAs(USER)),
          initialProps: { ready: false },
        },
      );
      hook.rerender({ ready: true });
      act(() => {
        player.play();
        engine.fire('stateChanged', { playing: true });
      });
      act(() => engine.runFor(40_000));
      act(() => {
        player.pause();
        engine.fire('stateChanged', { playing: false });
      });

      await waitFor(() => expect(freeLogged()).toHaveLength(1));
      expect(freeLogged()[0]).toMatchObject({ duration_seconds: 40 });
    });

    describe('loops, the tab and recordings are exactly as before: the clock, whatever the synth reports', () => {
      it('a loop: reports, ten minutes with none, reports again, and all of it is counted', async () => {
        const view = renderTracker();
        view.loopBars5To8();
        view.play();
        act(() => view.engine.runFor(20_000));
        view.seconds(600);
        act(() => view.engine.runFor(20_000));
        view.pause();

        await waitFor(() => expect(logged()).toHaveLength(1));
        expect(logged()[0]).toMatchObject({ duration_seconds: 640 });
      });

      it('a loop’s short goes still add up with nothing reported in any of them', async () => {
        const view = renderTracker();
        view.loopBars5To8();
        for (let go = 0; go < 8; go++) view.playFor(4);

        await waitFor(() => expect(logged()).toHaveLength(1));
        expect(logged()[0]).toMatchObject({ duration_seconds: 32 });
      });

      it('the tab’s whole song: the same', async () => {
        const { engine, player } = loopPlayer();
        const hook = renderHook(
          () =>
            usePracticeTracker(player, usePlayerSnapshot(player), null, {
              songId: 'song-1',
              recording: null,
            }),
          { wrapper: wrapperFor(testQueryClient(), signedInAs(USER)) },
        );
        act(() => {
          player.play();
          engine.fire('stateChanged', { playing: true });
        });
        act(() => engine.runFor(20_000));
        vi.setSystemTime(Date.now() + 600_000);
        act(() => {
          player.pause();
          engine.fire('stateChanged', { playing: false });
        });

        const songRows = () =>
          queryResult.mock.calls
            .map(([call]) => call)
            .filter((call) => call.table === 'song_sessions' && opArgs(call, 'upsert'))
            .map((call) => opArgs(call, 'upsert')?.[0] as Record<string, unknown>);
        await waitFor(() => expect(songRows()).toHaveLength(1));
        expect(songRows()[0]).toMatchObject({ source: 'tab', duration_seconds: 620 });
        hook.unmount();
      });

      it('a recording playing on a hidden page: its time is the video’s say, with the tab’s synth reporting nothing', async () => {
        const { player } = loopPlayer();
        const recording = (playing: boolean): WholeSong => ({
          songId: 'song-1',
          recording: { source: 'original', playing, buffering: false, rate: 1 },
        });
        const hook = renderHook(
          ({ wholeSong }: { wholeSong: WholeSong }) =>
            usePracticeTracker(player, usePlayerSnapshot(player), null, wholeSong),
          {
            wrapper: wrapperFor(testQueryClient(), signedInAs(USER)),
            initialProps: { wholeSong: recording(true) },
          },
        );
        setVisibility('hidden');
        vi.setSystemTime(Date.now() + 600_000);
        hook.rerender({ wholeSong: recording(false) });

        await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(1));
        expect(keptAlive()).toEqual([
          expect.objectContaining({ source: 'original', duration_seconds: 600 }),
        ]);
      });
    });
  });
});
