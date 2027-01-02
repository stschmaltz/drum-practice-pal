import { expect, it, vi, beforeEach } from 'vitest';
import { freeTarget, observe, proveSounding, type TrackerState } from './sessionTracker';
import { queryResult, opArgs, resetFakeSupabase } from '@/test/fakeSupabase';
import { fetchAllSessions, logSession, logSessionOnExit } from './sessionsApi';
import { freeSessionInsert } from './freeSessions';
vi.mock('@/lib/supabase', async () => (await import('@/test/fakeSupabase')).fakeSupabaseModule);
beforeEach(resetFakeSupabase);
const click = { bpm: 100, beatsPerBar: 4, beatUnit: 4 };
const lastClick = { bpm: 130, beatsPerBar: 6, beatUnit: 8 };
const record = {
  kind: 'free' as const,
  id: 'one',
  startedAt: new Date(0).toISOString(),
  durationSeconds: 540,
  practiceId: 'a',
  ...click,
  lastClick,
};
const step = (
  state: TrackerState,
  now: number,
  practiceId?: string,
  setting = click,
  phase: 'sounding' | 'stopped' = 'sounding',
  naming = false,
) =>
  observe(
    state,
    { now, target: freeTarget(practiceId), phase, speedRatio: 1, click: setting, naming },
    { newId: () => 'one' },
  );
it('attributes the open stretch only when naming and keeps both the longest and last sounding pair', () => {
  const start = step(null, 0).state;
  const named = step(start, 300000, 'a', click, 'sounding', true);
  expect(named.ended).toBeNull();
  const changed = step(named.state, 480000, 'a', lastClick);
  const next = step(changed.state, 540000, 'b', { ...click, bpm: 140 });
  expect(next.ended).toEqual(record);
  expect(next.state?.startedAt).toBe(540000);
  expect(step(next.state, 545000, 'b', click, 'stopped').ended).toBeNull();
  expect(step(start, 300000, 'a').ended).not.toHaveProperty('practiceId');
});
it('does not remember an unproven click change', () => {
  const start = step(null, 0, 'a').state;
  const changed = observe(
    start,
    {
      target: freeTarget('a'),
      now: 60000,
      phase: 'sounding',
      speedRatio: 1,
      click: lastClick,
      needsProof: true,
    },
    { newId: () => '' },
  );
  expect(step(changed.state, 62000, 'a', lastClick, 'stopped').ended).toMatchObject({
    lastClick: click,
    durationSeconds: 60,
  });
  expect(
    step(proveSounding(changed.state, 61000), 62000, 'a', lastClick, 'stopped').ended,
  ).toMatchObject({ lastClick, durationSeconds: 62 });
});
it('retries a deleted practice with the same session id and no reference', async () => {
  const row = freeSessionInsert('user', record);
  expect(row).toMatchObject({
    practice_id: 'a',
    last_click_bpm: 130,
    last_click_beats_per_bar: 6,
    last_click_beat_unit: 8,
  });
  queryResult
    .mockResolvedValueOnce({ error: { code: '23503', message: 'gone' }, data: null })
    .mockResolvedValueOnce({ error: null, data: null });
  expect(await logSession('user', record)).toBe('loggedUnnamed');
  expect(queryResult.mock.calls.map(([call]) => opArgs(call, 'upsert')?.[0])).toEqual([
    row,
    { ...row, practice_id: null },
  ]);
});
it('keeps the exit path idempotent after a remote delete', async () => {
  const fetch = vi
    .fn()
    .mockResolvedValueOnce(new Response(JSON.stringify({ code: '23503' }), { status: 409 }))
    .mockResolvedValueOnce(new Response(null, { status: 201 }));
  vi.stubGlobal('fetch', fetch);
  try {
    expect(await logSessionOnExit('token', 'user', record)).toBe('loggedUnnamed');
    expect(JSON.parse(fetch.mock.calls[1]![1].body)).toMatchObject({
      id: 'one',
      practice_id: null,
    });
  } finally {
    vi.unstubAllGlobals();
  }
});
it('keeps old-schema sessions readable but never swallows a permissions error', async () => {
  let code = '42703';
  queryResult.mockImplementation(async (call) =>
    call.table === 'free_sessions' && String(opArgs(call, 'select')).includes('practice_id')
      ? { data: null, error: { code, message: 'error' } }
      : { data: [], error: null },
  );
  await expect(fetchAllSessions('user')).resolves.toEqual([]);
  code = '42501';
  await expect(fetchAllSessions('user')).rejects.toMatchObject({ code });
});
