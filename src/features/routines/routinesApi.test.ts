import { beforeEach, expect, it, vi } from 'vitest';
import { opArgs, queryResult, resetFakeSupabase } from '@/test/fakeSupabase';
import { PAGE_SIZE } from '@/lib/fetchAllPages';
import { fetchRoutines, deleteRoutine, isConflict, ROUTINES_SELECT } from './routinesApi';

vi.mock('@/lib/supabase', async () => (await import('@/test/fakeSupabase')).fakeSupabaseModule);

beforeEach(() => resetFakeSupabase());

it.each(['PGRST205', 'PGRST200', '42P01'])(
  'keeps disposable practice available during rollout (%s)',
  async (code) => {
    queryResult.mockResolvedValueOnce({ data: null, error: { code, message: 'Schema missing' } });
    await expect(fetchRoutines('owner')).resolves.toBeNull();
  },
);

it('does not treat permission errors as an empty library', async () => {
  queryResult.mockResolvedValueOnce({ data: null, error: { code: '42501', message: 'Denied' } });
  await expect(fetchRoutines('owner')).rejects.toMatchObject({ code: '42501' });
});

it('reads every page for the owner, counts a repeated parent once and restores child order', async () => {
  const step = (position: number) => ({
    position,
    id: 's' + position,
    kind: 'click',
    practice_required: false,
    captured_bpm: null,
  });
  const row = (i: number) => ({
    id: 'r' + i,
    revision: 1,
    name: 'Warm up',
    routine_steps: [step(2), step(1)],
  });
  queryResult
    .mockResolvedValueOnce({
      data: Array.from({ length: PAGE_SIZE }, (_, i) => row(i)),
      error: null,
    })
    .mockResolvedValueOnce({ data: [row(PAGE_SIZE - 1), row(PAGE_SIZE)], error: null });
  const plans = await fetchRoutines('owner');
  expect(plans).toHaveLength(PAGE_SIZE + 1);
  expect(plans?.at(-1)?.steps.map((s) => s.id)).toEqual(['s1', 's2']);
  expect(queryResult.mock.calls[1]?.[0].ops).toContainEqual({
    method: 'eq',
    args: ['user_id', 'owner'],
  });
  expect(queryResult.mock.calls[1]?.[0].ops).toContainEqual({
    method: 'range',
    args: [PAGE_SIZE, 2 * PAGE_SIZE - 1],
  });
});

it('reports a stale deletion instead of removing an updated plan', async () => {
  queryResult.mockResolvedValueOnce({ data: [], error: null });
  await expect(
    deleteRoutine('owner', { id: 'r', revision: 2, name: 'Morning' }),
  ).rejects.toMatchObject({ code: 'PT409' });
  expect(queryResult.mock.calls[0]?.[0].ops).toContainEqual({
    method: 'eq',
    args: ['revision', 2],
  });
});

it.each([
  ['PT409', true],
  ['40001', true],
  ['23503', false],
])('reads %s from the save as a competing edit: %s', (code, conflict) => {
  expect(isConflict({ code })).toBe(conflict);
});

it('reads the routines of a schema whose steps cannot be drills yet', async () => {
  const click = { id: 's', position: 0, kind: 'click', label: 'Doubles', captured_bpm: null };
  const row = { id: 'r', revision: 1, name: 'Hands', routine_steps: [click] };
  queryResult
    .mockResolvedValueOnce({ data: null, error: { code: '42703', message: 'missing' } })
    .mockResolvedValueOnce({ data: [row], error: null });
  const plans = await fetchRoutines('owner');
  expect(plans?.[0]?.steps[0]?.label).toBe('Doubles');
  const selects = queryResult.mock.calls.map(([call]) => opArgs(call, 'select')?.[0] as string);
  expect(selects[0]).toBe(ROUTINES_SELECT);
  expect(selects[0]).toContain('drill');
  expect(selects[1]).toBe(ROUTINES_SELECT.replace(',drill', ''));
});
