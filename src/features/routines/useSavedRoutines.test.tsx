import { QueryClientProvider } from '@tanstack/react-query';
import { act, render, renderHook, screen, waitFor } from '@testing-library/react';
import { beforeEach, expect, it, vi } from 'vitest';
import { AuthContext } from '@/lib/auth';
import { queryResult, resetFakeSupabase, type FakeResult } from '@/test/fakeSupabase';
import { settle, signedInAs, testQueryClient, wrapperFor } from '@/test/render';
import { hasUnsentWrites } from '@/features/offline/unsentWrites';
import { clearPosition, movePositionOn, positionFor, rememberPosition } from './routinePosition';
import { routineKeys } from './savedRoutine';
import { useSavedRoutines } from './useSavedRoutines';

vi.mock('@/lib/supabase', async () => (await import('@/test/fakeSupabase')).fakeSupabaseModule);
beforeEach(() => resetFakeSupabase());

function Library() {
  const { query } = useSavedRoutines(true);
  return <p>{query.data?.map((plan) => plan.name).join(', ')}</p>;
}

it('a late plan read cannot appear under the next account or displace its cache', async () => {
  const client = testQueryClient();
  const view = (owner: string) => (
    <QueryClientProvider client={client}>
      <AuthContext value={signedInAs(owner)}>
        <Library />
      </AuthContext>
    </QueryClientProvider>
  );
  const answer = (name: string) => ({
    data: [{ id: name, name, revision: 1, routine_steps: [] }],
    error: null,
  });
  let resolve!: (result: FakeResult) => void;
  queryResult
    .mockReturnValueOnce(
      new Promise<FakeResult>((done) => {
        resolve = done;
      }),
    )
    .mockResolvedValueOnce(answer('Afternoon practice'));
  const app = render(view('one'));
  await waitFor(() => expect(queryResult).toHaveBeenCalledTimes(1));
  app.rerender(view('two'));
  await screen.findByText('Afternoon practice');
  resolve(answer('Private morning cue'));
  await waitFor(() =>
    expect(client.getQueryData(routineKeys.list('one'))).toMatchObject([
      { name: 'Private morning cue' },
    ]),
  );
  await settle();
  expect(screen.getByText('Afternoon practice')).toBeVisible();
  expect(screen.queryByText('Private morning cue')).toBeNull();
  expect(client.getQueryData(routineKeys.list('two'))).toMatchObject([
    { name: 'Afternoon practice' },
  ]);
});

it('a late delete belongs to its owner and cannot clear the next routine position', async () => {
  const client = testQueryClient();
  const plan = { id: 'first', revision: 3, name: 'Morning' };
  const next = { ...plan, id: 'next' };
  let finish!: (answer: FakeResult) => void;
  queryResult.mockReturnValueOnce(
    new Promise<FakeResult>((done) => {
      finish = done;
    }),
  );
  const { result, unmount } = renderHook(() => useSavedRoutines(false), {
    wrapper: wrapperFor(client, signedInAs('one')),
  });
  try {
    rememberPosition('one', plan, 'old');
    act(() => result.current.write.mutate({ kind: 'delete', plan }));
    await waitFor(() => expect(queryResult).toHaveBeenCalledTimes(1));
    expect(hasUnsentWrites(client, 'one')).toBe(true);
    expect(hasUnsentWrites(client, 'two')).toBe(false);
    unmount();
    rememberPosition('one', next, 'new');
    finish({ data: [{ id: plan.id }], error: null });
    await waitFor(() => expect(client.isMutating()).toBe(0));
    await settle();
    expect(hasUnsentWrites(client, 'one')).toBe(false);
    expect(positionFor('one')).toEqual({ routineId: next.id, revision: 3, stepId: 'new' });
  } finally {
    clearPosition();
  }
});

it('failed writes belong to one account and a retry clears only its own notice', async () => {
  const client = testQueryClient();
  const open = (owner: string) =>
    renderHook(() => useSavedRoutines(false), { wrapper: wrapperFor(client, signedInAs(owner)) });
  const plan = { id: 'first', name: 'Morning', revision: 3 };
  const second = { ...plan, id: 'second', name: 'Evening' };
  queryResult.mockResolvedValue({ data: null, error: { message: 'Refused', code: '42501' } });
  const owner = open('one');
  for (const item of [plan, second]) {
    act(() => owner.result.current.write.mutate({ kind: 'delete', plan: item }));
    await waitFor(() =>
      expect(owner.result.current.failures).toContainEqual(
        expect.objectContaining({ id: item.id }),
      ),
    );
  }
  owner.unmount();
  const other = open('two');
  await settle();
  expect(other.result.current.failures).toEqual([]);
  act(() => other.result.current.dismissFailure(plan.id));
  other.unmount();
  const back = open('one');
  expect(back.result.current.failures.map((f) => f.id)).toEqual(['first', 'second']);
  queryResult.mockResolvedValueOnce({ data: [{ id: plan.id }], error: null });
  act(() => back.result.current.write.mutate({ kind: 'delete', plan }));
  await waitFor(() => expect(back.result.current.write.isSuccess).toBe(true));
  await settle();
  expect(back.result.current.failures.map((f) => f.id)).toEqual(['second']);
});

it('a save moves the remembered place on only for its routine, at the revision it was made from', () => {
  const at = (id: string, revision: number) => ({ id, revision, name: 'Hands' });
  try {
    rememberPosition('one', at('plan', 3), 'step');
    movePositionOn('one', at('other', 3), at('other', 4));
    movePositionOn('two', at('plan', 3), at('plan', 4));
    movePositionOn('one', at('plan', 2), at('plan', 3));
    expect(positionFor('one')).toEqual({ routineId: 'plan', revision: 3, stepId: 'step' });
    movePositionOn('one', at('plan', 3), at('plan', 4));
    expect(positionFor('one')).toEqual({ routineId: 'plan', revision: 4, stepId: 'step' });
  } finally {
    clearPosition();
  }
});
