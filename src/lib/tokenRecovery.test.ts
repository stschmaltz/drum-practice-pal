import {
  AuthApiError,
  AuthRefreshDiscardedError,
  AuthRetryableFetchError,
} from '@supabase/supabase-js';
import { QueryCache, QueryClient, QueryObserver } from '@tanstack/react-query';
import { fakeSupabase, resetFakeSupabase } from '@/test/fakeSupabase';
import { settle } from '@/test/render';
import {
  FRESH_TOKEN_MS,
  recoverRefusedTokens,
  rereadRefusedQueries,
  retryUnlessTokenRefused,
} from './tokenRecovery';

vi.mock('@/lib/supabase', async () => (await import('@/test/fakeSupabase')).fakeSupabaseModule);

const tokenRefused = { message: 'JWT expired', code: 'PGRST303' };
const sentAsNobody = { message: 'permission denied for table songs', code: '42501' };
const dropped = { message: 'TypeError: Failed to fetch', code: '' };
const refreshed = { data: { session: {}, user: {} }, error: null };
const refreshRefused = {
  data: { session: null, user: null },
  error: new AuthApiError('Invalid Refresh Token', 400, 'refresh_token_not_found'),
};

/** A client wired as the app's is (queryClient.ts), without its retries. */
function clientRecoveringTokens(): QueryClient {
  const client: QueryClient = new QueryClient({
    queryCache: new QueryCache({ onError: recoverRefusedTokens(() => client) }),
    defaultOptions: { queries: { retry: false } },
  });
  return client;
}

/**
 * A query some screen is showing. `answers` are given out in order, the last
 * one for every read after it; an object with a `code` is the server's
 * refusal, and a promise is an answer the test holds.
 */
function shownQuery(client: QueryClient, name: string, answers: unknown[]) {
  let reads = 0;
  const observer = new QueryObserver(client, {
    queryKey: [name],
    queryFn: async () => {
      const answer = answers[Math.min(reads, answers.length - 1)];
      reads += 1;
      if (answer instanceof Promise) return (await answer) as unknown;
      if (typeof answer === 'object' && answer !== null && 'code' in answer) {
        // As unwrap() throws supabase-js's error object.
        throw answer as unknown as Error;
      }
      return answer;
    },
  });
  observer.subscribe(() => {});
  return { reads: () => reads, state: () => observer.getCurrentResult() };
}

beforeEach(resetFakeSupabase);

describe('a read refused for its access token', () => {
  it('refreshes the session once and reads again, so the screen recovers by itself', async () => {
    fakeSupabase.auth.refreshSession.mockResolvedValue(refreshed);
    const client = clientRecoveringTokens();
    const songs = shownQuery(client, 'songs', [tokenRefused, ['a song']]);

    await vi.waitFor(() => expect(songs.state().data).toEqual(['a song']));
    expect(fakeSupabase.auth.refreshSession).toHaveBeenCalledTimes(1);
    expect(songs.reads()).toBe(2);
    expect(fakeSupabase.auth.signOut).not.toHaveBeenCalled();
  });

  it('refreshes once for a burst: every query refused together is read again after it', async () => {
    let answer!: (value: typeof refreshed) => void;
    fakeSupabase.auth.refreshSession.mockReturnValue(
      new Promise<typeof refreshed>((resolve) => (answer = resolve)),
    );
    const client = clientRecoveringTokens();
    const queries = ['songs', 'loops', 'settings'].map((name) =>
      shownQuery(client, name, [tokenRefused, name]),
    );
    await vi.waitFor(() => expect(queries.every((q) => q.state().isError)).toBe(true));
    await settle();
    expect(fakeSupabase.auth.refreshSession).toHaveBeenCalledTimes(1);
    // Nothing is read again with the token that was just refused.
    expect(queries.map((q) => q.reads())).toEqual([1, 1, 1]);

    answer(refreshed);
    await vi.waitFor(() =>
      expect(queries.map((q) => q.state().data)).toEqual(['songs', 'loops', 'settings']),
    );
    expect(fakeSupabase.auth.refreshSession).toHaveBeenCalledTimes(1);
  });

  it('does not loop when the new token is refused too: one refresh, one more read, then the error stays', async () => {
    fakeSupabase.auth.refreshSession.mockResolvedValue(refreshed);
    const client = clientRecoveringTokens();
    const songs = shownQuery(client, 'songs', [tokenRefused]);

    await vi.waitFor(() => expect(songs.reads()).toBe(2));
    await settle();
    await settle();
    expect(songs.reads()).toBe(2);
    expect(fakeSupabase.auth.refreshSession).toHaveBeenCalledTimes(1);
    expect(songs.state().isError).toBe(true);
    // A new token refused is not the server refusing to refresh: nobody is signed out for it.
    expect(fakeSupabase.auth.signOut).not.toHaveBeenCalled();
  });

  it('reads once more, without another refresh, a query whose refusal lands after the refresh (sent with the old token)', async () => {
    fakeSupabase.auth.refreshSession.mockResolvedValue(refreshed);
    let refuseLate!: (reason: unknown) => void;
    const late = new Promise((_resolve, reject) => (refuseLate = reject));
    const client = clientRecoveringTokens();
    const songs = shownQuery(client, 'songs', [tokenRefused, ['a song']]);
    const slow = shownQuery(client, 'slow', [late, 'there']);
    await vi.waitFor(() => expect(songs.state().data).toEqual(['a song']));

    refuseLate(tokenRefused);
    await vi.waitFor(() => expect(slow.state().data).toBe('there'));
    expect(slow.reads()).toBe(2);
    expect(fakeSupabase.auth.refreshSession).toHaveBeenCalledTimes(1);
  });

  it('refreshes again for a refusal that comes once the last refresh is no longer fresh', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    try {
      fakeSupabase.auth.refreshSession.mockResolvedValue(refreshed);
      const client = clientRecoveringTokens();
      const songs = shownQuery(client, 'songs', [tokenRefused, 'first', tokenRefused, 'second']);
      await vi.waitFor(() => expect(songs.state().data).toBe('first'));

      vi.setSystemTime(Date.now() + FRESH_TOKEN_MS + 1);
      void client.refetchQueries({ queryKey: ['songs'] });
      await vi.waitFor(() => expect(songs.state().data).toBe('second'));
      expect(fakeSupabase.auth.refreshSession).toHaveBeenCalledTimes(2);
    } finally {
      vi.useRealTimers();
    }
  });

  it('signs out of this device when the server will not refresh the session, so the guard sends the user to sign in', async () => {
    fakeSupabase.auth.refreshSession.mockResolvedValue(refreshRefused);
    const client = clientRecoveringTokens();
    const songs = shownQuery(client, 'songs', [tokenRefused, ['a song']]);

    await vi.waitFor(() =>
      expect(fakeSupabase.auth.signOut).toHaveBeenCalledExactlyOnceWith({ scope: 'local' }),
    );
    await settle();
    expect(songs.reads()).toBe(1);
    expect(fakeSupabase.auth.refreshSession).toHaveBeenCalledTimes(1);
  });

  it('is not a sign-out when the refresh only lacked a connection, and tries again at the next refusal', async () => {
    fakeSupabase.auth.refreshSession.mockResolvedValueOnce({
      data: { session: null, user: null },
      error: new AuthRetryableFetchError('Failed to fetch', 0),
    });
    const client = clientRecoveringTokens();
    const songs = shownQuery(client, 'songs', [tokenRefused, tokenRefused, ['a song']]);
    await vi.waitFor(() => expect(fakeSupabase.auth.refreshSession).toHaveBeenCalledTimes(1));
    await settle();
    expect(fakeSupabase.auth.signOut).not.toHaveBeenCalled();
    expect(songs.reads()).toBe(1);
    expect(songs.state().isError).toBe(true);

    // The connection is back and something reads the query again (focus, reconnect, a screen).
    fakeSupabase.auth.refreshSession.mockResolvedValue(refreshed);
    void client.refetchQueries({ queryKey: ['songs'] });
    await vi.waitFor(() => expect(songs.state().data).toEqual(['a song']));
    expect(fakeSupabase.auth.refreshSession).toHaveBeenCalledTimes(2);
    expect(fakeSupabase.auth.signOut).not.toHaveBeenCalled();
  });

  it('is not a sign-out when the refresh was discarded for a session changed meanwhile (another tab refreshed): it reads again', async () => {
    fakeSupabase.auth.refreshSession.mockResolvedValue({
      data: { session: null, user: null },
      error: new AuthRefreshDiscardedError(),
    });
    const client = clientRecoveringTokens();
    const songs = shownQuery(client, 'songs', [tokenRefused, ['a song']]);
    await vi.waitFor(() => expect(songs.state().data).toEqual(['a song']));
    expect(fakeSupabase.auth.signOut).not.toHaveBeenCalled();
  });

  it('is not a sign-out when the refresh throws something that is no answer from the server', async () => {
    fakeSupabase.auth.refreshSession.mockRejectedValue(new Error('lock timed out'));
    const client = clientRecoveringTokens();
    shownQuery(client, 'songs', [tokenRefused]);
    await vi.waitFor(() => expect(fakeSupabase.auth.refreshSession).toHaveBeenCalledTimes(1));
    await settle();
    expect(fakeSupabase.auth.signOut).not.toHaveBeenCalled();
  });

  it('leaves nothing unhandled when the sign-out itself throws (a subscriber failed)', async () => {
    fakeSupabase.auth.refreshSession.mockResolvedValue(refreshRefused);
    fakeSupabase.auth.signOut.mockRejectedValue(new Error('subscriber threw'));
    const client = clientRecoveringTokens();
    shownQuery(client, 'songs', [tokenRefused]);
    await vi.waitFor(() => expect(fakeSupabase.auth.signOut).toHaveBeenCalledTimes(1));
    // An unhandled rejection here fails the run.
    await settle();
  });

  it('leaves a query no screen is showing to be read when one does', async () => {
    fakeSupabase.auth.refreshSession.mockResolvedValue(refreshed);
    const client = clientRecoveringTokens();
    let reads = 0;
    await client
      .fetchQuery({
        queryKey: ['unwatched'],
        queryFn: async () => {
          reads += 1;
          throw tokenRefused as unknown as Error;
        },
      })
      .catch(() => {});
    await vi.waitFor(() => expect(fakeSupabase.auth.refreshSession).toHaveBeenCalledTimes(1));
    await settle();
    expect(reads).toBe(1);
  });
});

describe('failures that are not the token’s', () => {
  it.each([
    ['a dropped connection', dropped],
    ['a refusal of the read itself', { message: 'no', code: '23514' }],
    ['a read sent as nobody (42501)', sentAsNobody],
  ])('asks for no refresh after %s', async (_case, failure) => {
    const client = clientRecoveringTokens();
    const songs = shownQuery(client, 'songs', [failure]);
    await vi.waitFor(() => expect(songs.state().isError).toBe(true));
    await settle();
    expect(fakeSupabase.auth.refreshSession).not.toHaveBeenCalled();
    expect(fakeSupabase.auth.signOut).not.toHaveBeenCalled();
    expect(songs.reads()).toBe(1);
  });
});

describe('rereadRefusedQueries (the token was refreshed, by anyone)', () => {
  const plainClient = () => new QueryClient({ defaultOptions: { queries: { retry: false } } });

  it('reads again what was refused for the token or sent as nobody, and nothing else', async () => {
    const client = plainClient();
    const expired = shownQuery(client, 'expired', [tokenRefused, 'back']);
    const nobody = shownQuery(client, 'nobody', [sentAsNobody, 'back']);
    const offline = shownQuery(client, 'offline', [dropped, 'back']);
    const fine = shownQuery(client, 'fine', ['there']);
    await vi.waitFor(() => expect(offline.state().isError && nobody.state().isError).toBe(true));
    await vi.waitFor(() => expect(expired.state().isError && fine.state().isSuccess).toBe(true));

    rereadRefusedQueries(client);

    await vi.waitFor(() => expect(expired.state().data).toBe('back'));
    await vi.waitFor(() => expect(nobody.state().data).toBe('back'));
    await settle();
    expect(offline.reads()).toBe(1);
    expect(fine.reads()).toBe(1);
  });

  it('does not start again a read that is already on its way', async () => {
    const client = plainClient();
    let answer!: (value: string) => void;
    const held = new Promise<string>((resolve) => (answer = resolve));
    const songs = shownQuery(client, 'songs', [tokenRefused, held]);
    await vi.waitFor(() => expect(songs.state().isError).toBe(true));

    rereadRefusedQueries(client);
    rereadRefusedQueries(client);
    await settle();
    expect(songs.reads()).toBe(2);
    answer('back');
    await vi.waitFor(() => expect(songs.state().data).toBe('back'));
  });
});

describe('retryUnlessTokenRefused', () => {
  it('tries a failed read twice more, as before', () => {
    expect(retryUnlessTokenRefused(0, dropped)).toBe(true);
    expect(retryUnlessTokenRefused(1, dropped)).toBe(true);
    expect(retryUnlessTokenRefused(2, dropped)).toBe(false);
  });

  it('never sends a refused token again unchanged: the refresh is what reads it again', () => {
    expect(retryUnlessTokenRefused(0, tokenRefused)).toBe(false);
    expect(retryUnlessTokenRefused(0, { message: 'bad JWT', code: 'PGRST301' })).toBe(false);
  });
});
