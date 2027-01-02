import { renderHook, waitFor } from '@testing-library/react';
import { beforeEach, expect, it, vi } from 'vitest';
import { opArgs, queryResult, resetFakeSupabase } from '@/test/fakeSupabase';
import { settle, signedInAs, testQueryClient, wrapperFor } from '@/test/render';
import { freeSessionFromRecord, freeSessionInsert } from './freeSessions';
import { sessionKeys } from './sessionKeys';
import { logSession, logSessionOnExit } from './sessionsApi';
import { freeTarget, isFreeSessionRecord, observe, type TrackerState } from './sessionTracker';
import { trackerFeed } from './trackerFeed';
import { useAllSessions, useGroovesReady } from './useSessions';

vi.mock('@/lib/supabase', async () => (await import('@/test/fakeSupabase')).fakeSupabaseModule);
beforeEach(resetFakeSupabase);

type Stretch = [
  seconds: number,
  groove: string | null,
  bpm: number,
  beats?: number,
  beatUnit?: number,
];

function finish(...stretches: Stretch[]) {
  const target = freeTarget('named');
  const options = { newId: () => 'id' };
  let state: TrackerState = null;
  let now = 0;
  for (const [seconds, groove, bpm, beatsPerBar = 4, beatUnit = 4] of stretches) {
    state = observe(
      state,
      {
        target,
        now,
        phase: 'sounding',
        speedRatio: 1,
        groove,
        click: { bpm, beatsPerBar, beatUnit },
      },
      options,
    ).state;
    now += seconds * 1000;
  }
  const { ended } = observe(state, { target, now, phase: 'stopped', speedRatio: 1 }, options);
  if (!ended || !isFreeSessionRecord(ended)) throw new Error('Expected a free session');
  return ended;
}

it('counts an audible band alone and treats a fully silent mix as a gap', () => {
  const feed = (silent: boolean) =>
    trackerFeed({
      free: { groove: 'a', silent, click: { bpm: 240, beatsPerBar: 4, beatUnit: 4 } },
      loopId: null,
      status: 'playing',
      speedRatio: 240 / 140,
      wholeSong: null,
      pageHidden: true,
    });
  expect(feed(false)).toMatchObject({ groove: 'a', phase: 'sounding', needsProof: true });
  expect(feed(true).phase).toBe('countingIn');
});

it('picks the longest groove first and only then its most-played setting, latest on ties', () => {
  const record = finish([20, 'a', 90], [20, 'a', 95], [30, 'b', 150]);
  expect(record).toMatchObject({ groove: 'a', bpm: 95, durationSeconds: 70 });
  expect(record).not.toHaveProperty('lastClick');
  expect(freeSessionInsert('user', record)).toMatchObject({ groove: 'a', last_click_bpm: null });
  expect(freeSessionFromRecord(record)).toMatchObject({ groove: 'a', last_click_bpm: null });
});

it('splits identical tempo and meter by groove, using the last heard when their totals tie', () => {
  const record = finish([10, 'a', 100], [30, 'b', 100], [20, 'a', 100], [0, 'c', 100]);
  expect(record).toMatchObject({ groove: 'a', bpm: 100, durationSeconds: 60 });
});

it('keeps the latest sounding click alone for recall even when the band wins', () => {
  const record = finish([20, null, 80], [5, null, 110, 6, 8], [25, 'a', 60, 12, 8]);
  expect(record).toMatchObject({
    groove: 'a',
    bpm: 60,
    beatsPerBar: 12,
    beatUnit: 8,
    lastClick: { bpm: 110, beatsPerBar: 6, beatUnit: 8 },
  });
  expect(freeSessionInsert('user', record)).toMatchObject({ groove: 'a', last_click_bpm: 110 });
});

it('gives click alone its own total and preserves the old write shape when it wins', () => {
  const record = finish([12, null, 100], [20, 'a', 240], [8, null, 120]);
  expect(record).toMatchObject({ bpm: 100, lastClick: { bpm: 120 }, durationSeconds: 40 });
  expect(freeSessionInsert('user', record)).not.toHaveProperty('groove');
});

it('sends the same backing on unnamed, retried and keepalive writes', async () => {
  const record = finish([45, 'a', 240]);
  const unnamed = { ...record };
  delete unnamed.practiceId;
  expect(freeSessionInsert('user', unnamed)).toMatchObject({ groove: 'a', bpm: 240 });
  queryResult
    .mockResolvedValueOnce({ data: null, error: { code: '23503', message: 'gone' } })
    .mockResolvedValueOnce({ data: null, error: null });
  expect(await logSession('user', record)).toBe('loggedUnnamed');
  expect(opArgs(queryResult.mock.calls[1]![0], 'upsert')?.[0]).toMatchObject({
    groove: 'a',
    practice_id: null,
  });
  const fetch = vi.fn().mockResolvedValue(new Response(null, { status: 201 }));
  vi.stubGlobal('fetch', fetch);
  try {
    expect(await logSessionOnExit('token', 'user', record)).toBe('logged');
    expect(JSON.parse(fetch.mock.calls[0]![1].body)).toMatchObject({ groove: 'a', bpm: 240 });
  } finally {
    vi.unstubAllGlobals();
  }
});

it('retains named rows without the groove column, then enables backing after a successful refresh', async () => {
  const client = testQueryClient();
  const row = freeSessionFromRecord(finish([45, null, 95]));
  let upgraded = false;
  queryResult.mockImplementation(async (call) => {
    if (call.table !== 'free_sessions') return { data: [], error: null };
    const columns = String(opArgs(call, 'select'));
    if (!columns.includes('practice_id')) throw new Error('Unexpected legacy read');
    if (!upgraded && columns.includes('groove')) {
      return { data: null, error: { code: '42703', message: 'missing' } };
    }
    return { data: upgraded ? [] : [row], error: null };
  });
  const { result } = renderHook(() => ({ sessions: useAllSessions(), ready: useGroovesReady() }), {
    wrapper: wrapperFor(client, signedInAs('user')),
  });
  await waitFor(() => expect(result.current.sessions.data).toEqual([row]));
  expect(result.current.ready).toBe(false);
  upgraded = true;
  await result.current.sessions.refetch();
  await waitFor(() => expect(result.current.ready).toBe(true));
  expect(result.current.sessions.data).toEqual([]);
  expect(client.getQueryData(sessionKeys.grooves('user'))).toBe(true);
  expect(client.getQueryData(sessionKeys.grooves('other'))).toBeUndefined();
  queryResult.mockResolvedValue({ data: null, error: { code: '42501', message: 'denied' } });
  const failed = await result.current.sessions.refetch();
  expect(failed.error).toMatchObject({ code: '42501' });
  expect(client.getQueryData(sessionKeys.grooves('user'))).toBe(true);
});

it('keeps a newer schema result when the old request completes after cancellation', async () => {
  const client = testQueryClient();
  let release!: () => void;
  const pending = new Promise<void>((resolve) => {
    release = resolve;
  });
  let waiting = false;
  let released = false;
  queryResult.mockImplementation(async (call) => {
    if (call.table === 'free_sessions' && !waiting) {
      waiting = true;
      await pending;
      return { data: null, error: { code: '42703', message: 'missing' } };
    }
    // The old read goes on down to a select with no groove in it, still on the old schema.
    if (released && String(opArgs(call, 'select')).includes('groove')) {
      return { data: null, error: { code: '42703', message: 'missing' } };
    }
    return { data: [], error: null };
  });
  const { result } = renderHook(() => ({ sessions: useAllSessions(), ready: useGroovesReady() }), {
    wrapper: wrapperFor(client, signedInAs('user')),
  });
  await waitFor(() => expect(waiting).toBe(true));
  await client.cancelQueries({ queryKey: sessionKeys.every('user') });
  await result.current.sessions.refetch();
  await waitFor(() => expect(result.current.ready).toBe(true));
  released = true;
  release();
  await waitFor(() =>
    expect(
      queryResult.mock.calls.some(
        ([call]) =>
          call.table === 'free_sessions' && !String(opArgs(call, 'select')).includes('groove'),
      ),
    ).toBe(true),
  );
  await settle();
  expect(client.getQueryData(sessionKeys.grooves('user'))).toBe(true);
});
