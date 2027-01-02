import { act, renderHook, waitFor } from '@testing-library/react';
import Dexie from 'dexie';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { clearOfflineData } from '@/features/offline/offlineData';
import { leftBehind } from '@/features/offline/leftBehind';
import { offlineDb } from '@/features/offline/offlineDb';
import { routineKeys } from '@/features/routines/savedRoutine';
import { type Navigation, VisitContext } from '@/features/routines/visit';
import { dayKeyOf } from '@/features/stats/days';
import { opArgs, queryResult, resetFakeSupabase, type FakeResult } from '@/test/fakeSupabase';
import { loopPlayer, usePlayerSnapshot } from '@/test/loopPlayer';
import { settle, testQueryClient, wrapperFor } from '@/test/render';
import { usePracticeTracker } from './usePracticeTracker';

// Which sessions count a day for a routine (Unit 37b). The write itself is in
// queuedWrites.test.tsx, and the rule for a step in routineDays.test.ts.

vi.mock('@/lib/supabase', async () => (await import('@/test/fakeSupabase')).fakeSupabaseModule);

const ok: FakeResult = { data: null, error: null };
const START = new Date(2026, 10, 23, 23, 59, 0);

const sent = (table: string): Record<string, unknown>[] =>
  queryResult.mock.calls
    .map(([call]) => call)
    .filter((call) => call.table === table)
    .flatMap((call) => (opArgs(call, 'upsert')?.slice(0, 1) ?? []) as Record<string, unknown>[]);
const days = () => sent('routine_days').map((row) => [row.routine_id, row.day]);

const loop = { kind: 'loop', songId: 'song', loopId: 'loop-a' } as const;
/** A step of a run on show; `saved` null for a draft's or the riff's. */
function visitOf(saved: string | null, song: object = loop): Navigation {
  const visit = {
    index: 0,
    steps: [{ id: 'one', label: 'Verse', song }],
    saved: saved === null ? undefined : { id: saved, name: saved, revision: 1, steps: [] },
  };
  return { visit } as unknown as Navigation;
}

function open(
  first: Navigation | null,
  answer: (table: string) => Promise<FakeResult> = () => Promise.resolve(ok),
) {
  queryResult.mockImplementation((call) =>
    opArgs(call, 'upsert') ? answer(call.table) : Promise.resolve({ data: [], error: null }),
  );
  const { engine, player } = loopPlayer();
  const queryClient = testQueryClient();
  // Read as the routines were opened to start one.
  queryClient.setQueryData(routineKeys.days('user-1'), []);
  const Wrapper = wrapperFor(queryClient);
  let visit = first;
  const hook = renderHook(
    ({ loopId }: { loopId: string }) =>
      usePracticeTracker(player, usePlayerSnapshot(player), loopId),
    {
      initialProps: { loopId: 'loop-a' },
      wrapper: ({ children }) => (
        <Wrapper>
          <VisitContext value={visit}>{children}</VisitContext>
        </Wrapper>
      ),
    },
  );
  const play = (seconds: number) => {
    act(() => {
      player.play();
      engine.fire('stateChanged', { playing: true });
    });
    vi.setSystemTime(Date.now() + seconds * 1000);
  };
  /** Stops it, with the step that is on show from then on drawn in the same render. */
  const stop = (next = visit, loopId = 'loop-a') => {
    act(() => {
      visit = next;
      player.pause();
      engine.fire('stateChanged', { playing: false });
      hook.rerender({ loopId });
    });
  };
  return { queryClient, hook, play, stop };
}

beforeEach(() => {
  resetFakeSupabase();
  vi.useFakeTimers({ toFake: ['Date'], now: START });
});
afterEach(async () => {
  vi.useRealTimers();
  await offlineDb.outbox.clear();
  localStorage.clear();
});

it('counts the day its session began, once, however many sessions follow', async () => {
  const page = open(visitOf('morning'));
  page.play(90);
  page.stop();
  await waitFor(() => expect(days()).toEqual([['morning', '2026-11-23']]));
  page.play(45);
  page.stop();
  // Past midnight the second one is another day's, and the third is that day again.
  await waitFor(() => expect(days()).toHaveLength(2));
  page.play(45);
  page.stop();
  await waitFor(() => expect(sent('practice_sessions')).toHaveLength(3));
  await settle();
  expect(days()).toEqual([
    ['morning', '2026-11-23'],
    ['morning', dayKeyOf(new Date())],
  ]);
});

it('counts it when End, Next or leaving the page is what stopped it', async () => {
  for (const next of [null, visitOf('morning', { ...loop, loopId: 'loop-b' })]) {
    queryResult.mockClear();
    const page = open(visitOf('morning'));
    page.play(40);
    page.stop(next, next ? 'loop-b' : 'loop-a');
    await waitFor(() => expect(days()).toHaveLength(1));
    page.hook.unmount();
  }
  queryResult.mockClear();
  const page = open(visitOf('morning'));
  page.play(40);
  page.hook.unmount();
  await waitFor(() => expect(days()).toHaveLength(1));
});

it('counts nothing for too short a go, a draft, the riff, no routine, or another loop than the planned one', async () => {
  const short = open(visitOf('morning'));
  short.play(29);
  short.stop();
  short.hook.unmount();
  await settle();
  expect(sent('practice_sessions')).toEqual([]);
  expect(days()).toEqual([]);

  const other = visitOf('morning', { ...loop, loopId: 'loop-b' });
  for (const visit of [visitOf(null), null, other]) {
    queryResult.mockClear();
    const page = open(visit);
    page.play(60);
    page.stop();
    await waitFor(() => expect(sent('practice_sessions')).toHaveLength(1));
    page.hook.unmount();
    await settle();
    expect(days()).toEqual([]);
  }
});

it('gives a routine only the time played in it, when a short session goes on past its start or its end', async () => {
  const before = open(null);
  before.play(20);
  before.stop(visitOf('morning'));
  before.play(40);
  before.stop();
  await waitFor(() => expect(days()).toHaveLength(1));
  before.hook.unmount();

  queryResult.mockClear();
  const after = open(visitOf('evening'));
  after.play(20);
  after.stop(null);
  after.play(40);
  after.stop();
  await waitFor(() => expect(sent('practice_sessions')).toMatchObject([{ duration_seconds: 60 }]));
  await settle();
  expect(days()).toEqual([]);
});

it('counts the day the routine’s own share began, when the session had been open since the day before', async () => {
  const page = open(null);
  page.play(20);
  page.stop();
  // The page is left open, and the routine is started the next evening.
  vi.setSystemTime(new Date(2026, 10, 24, 19, 0));
  page.stop(visitOf('morning'));
  page.play(40);
  page.stop();
  await waitFor(() => expect(days()).toEqual([['morning', '2026-11-24']]));
  expect(sent('practice_sessions')).toMatchObject([{ duration_seconds: 60 }]);
  page.hook.unmount();

  // Played across midnight, it is the day it began, as its session is.
  queryResult.mockClear();
  vi.setSystemTime(new Date(2026, 10, 24, 23, 59, 30));
  const across = open(visitOf('evening'));
  across.play(20);
  across.stop();
  across.play(40);
  across.stop();
  await waitFor(() => expect(days()).toEqual([['evening', '2026-11-24']]));
});

it('has the session and the day safe on the device before the event that took the page away is over', async () => {
  // The browser never gets to the writes it was asked for.
  const put = vi.spyOn(offlineDb.outbox, 'put');
  put.mockImplementation(() => new Dexie.Promise<string>(() => {}));
  const page = open(visitOf('morning'), () => new Promise<FakeResult>(() => {}));
  page.play(40);
  act(() => void window.dispatchEvent(new Event('pagehide')));
  const kept = leftBehind().map((entry) => entry.kind);
  put.mockRestore();
  expect(kept.sort()).toEqual(['routineDay', 'session']);
  expect(await offlineDb.outbox.count()).toBe(0);
  page.hook.unmount();
});

it('never holds up or loses the session: a day that hangs or is refused changes nothing for it', async () => {
  const answers = [
    () => new Promise<FakeResult>(() => {}),
    () => Promise.resolve({ data: null, error: { message: 'no', code: '42501' } }),
  ];
  for (const answer of answers) {
    queryResult.mockClear();
    const page = open(visitOf('morning'), (table) =>
      table === 'routine_days' ? answer() : Promise.resolve(ok),
    );
    page.play(40);
    page.stop();
    await waitFor(() => expect(days()).toHaveLength(1));
    await waitFor(() => expect(page.hook.result.current.lastLogged).not.toBeNull());
    expect(page.hook.result.current).toMatchObject({ unsaved: [], waiting: [] });
    page.hook.unmount();
  }
});

it('is kept with the session when the server signs the device out mid-loop, and neither is sent', async () => {
  const page = open(visitOf('morning'));
  page.play(40);
  page.queryClient.clear();
  void clearOfflineData();
  page.hook.unmount();
  await waitFor(async () => expect(await offlineDb.outbox.count()).toBe(2));
  await settle();
  const kept = await offlineDb.outbox.toArray();
  expect(kept.map((entry) => [entry.kind, entry.userId]).sort()).toEqual([
    ['routineDay', 'user-1'],
    ['session', 'user-1'],
  ]);
  expect(sent('practice_sessions')).toEqual([]);
  expect(days()).toEqual([]);
});
