import { act, renderHook, waitFor } from '@testing-library/react';
import { onlineManager } from '@tanstack/react-query';
import { queryResult, resetFakeSupabase, type FakeResult } from '@/test/fakeSupabase';
import { signedInAs, testQueryClient, wrapperFor } from '@/test/render';
import { settingsKeys } from './useSettings';
import { useWeekStart } from './useWeekStart';

vi.mock('@/lib/supabase', async () => (await import('@/test/fakeSupabase')).fakeSupabaseModule);

const USER = 'user-1';

function renderWeekStart(cached?: unknown) {
  const queryClient = testQueryClient();
  if (cached !== undefined) queryClient.setQueryData(settingsKeys.forUser(USER), cached);
  const hook = renderHook(() => useWeekStart(), {
    wrapper: wrapperFor(queryClient, signedInAs(USER)),
  });
  return { ...hook, queryClient };
}

beforeEach(resetFakeSupabase);

describe('useWeekStart', () => {
  it('is not known while the settings are first read, then is the account’s day', async () => {
    let answer!: (result: FakeResult) => void;
    queryResult.mockReturnValue(new Promise<FakeResult>((resolve) => (answer = resolve)));
    const { result } = renderWeekStart();
    // Not Monday for now and Sunday in a moment: a screen waits rather than count twice.
    expect(result.current).toBeUndefined();

    act(() => answer({ data: { week_starts_on: 0 }, error: null }));
    await waitFor(() => expect(result.current).toBe(0));
  });

  it('is the cached day at once, and the server’s once it is read again', async () => {
    queryResult.mockResolvedValue({ data: { week_starts_on: 6 }, error: null });
    const { result } = renderWeekStart({ week_starts_on: 0 });
    expect(result.current).toBe(0);
    await waitFor(() => expect(result.current).toBe(6));
  });

  it('is Monday for a row cached before the column existed', () => {
    queryResult.mockReturnValue(new Promise<FakeResult>(() => {}));
    const { result } = renderWeekStart({ metronome_on: true });
    expect(result.current).toBe(1);
  });

  it('is Monday when the settings can’t be read: there is nothing to wait for', async () => {
    queryResult.mockResolvedValue({
      data: null,
      error: { message: 'TypeError: Failed to fetch', code: '' },
    });
    const { result } = renderWeekStart();
    expect(result.current).toBeUndefined();
    await waitFor(() => expect(result.current).toBe(1));
  });

  it('is Monday offline with no settings on the device', () => {
    act(() => onlineManager.setOnline(false));
    const { result } = renderWeekStart();
    expect(result.current).toBe(1);
    expect(queryResult).not.toHaveBeenCalled();
  });
});
