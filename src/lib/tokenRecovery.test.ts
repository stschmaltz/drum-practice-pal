import {
  AuthApiError,
  AuthRefreshDiscardedError,
  AuthRetryableFetchError,
  AuthSessionMissingError,
  AuthUnknownError,
} from '@supabase/supabase-js';
import { onlineManager, QueryCache, QueryClient, QueryObserver } from '@tanstack/react-query';
import {
  FAKE_AUTH_STORAGE_KEY,
  fakeSession,
  fakeSupabase,
  resetFakeSupabase,
} from '@/test/fakeSupabase';
import { settle } from '@/test/render';
import { queryClient as appQueryClient } from './queryClient';
import {
  FRESH_TOKEN_MS,
  recoverRefusedTokens,
  rereadRefusedQueries,
  retryUnlessTokenRefused,
} from './tokenRecovery';
import { TokenRefusedError, sendRefreshingToken } from './tokenRefresh';

import { currentSignedOutReason } from './signedOutReason';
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

beforeEach(() => {
  resetFakeSupabase();
  // Signed in on this device: a session the server ends is one there is to sign out of
  // (sessionRefresh.ts signs nobody out of a device with no session stored).
  localStorage.setItem(FAKE_AUTH_STORAGE_KEY, JSON.stringify(fakeSession()));
});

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

  // Copilot review on #43: a sign-out that failed with the session still stored is not a
  // sign-out. The user is still signed in, so nothing may say why a sign-in page appeared.
  it('a sign-out that fails with the session still stored notes no reason, and the next refusal tries it again', async () => {
    fakeSupabase.auth.refreshSession.mockResolvedValue(refreshRefused);
    fakeSupabase.auth.signOut.mockRejectedValueOnce(new Error('lock timed out'));
    const client = clientRecoveringTokens();
    const songs = shownQuery(client, 'songs', [tokenRefused]);
    await vi.waitFor(() => expect(fakeSupabase.auth.signOut).toHaveBeenCalledTimes(1));
    await settle();
    expect(songs.state().isError).toBe(true);
    expect(localStorage.getItem(FAKE_AUTH_STORAGE_KEY)).not.toBeNull();
    expect(currentSignedOutReason()).toBeNull();

    fakeSupabase.auth.signOut.mockImplementationOnce(async () => {
      localStorage.removeItem(FAKE_AUTH_STORAGE_KEY);
      return { error: null };
    });
    void client.refetchQueries({ queryKey: ['songs'] });
    await vi.waitFor(() => expect(fakeSupabase.auth.signOut).toHaveBeenCalledTimes(2));
    await settle();
    expect(currentSignedOutReason()).toBe('session_ended');
  });

  // 20 batch 6 Test, "what counts as a refusal": only the auth server's "no" to the session
  // ends it. A rate limit is about the asking, and a page that isn't the auth server's (a
  // gateway, a captive portal) says nothing about the session at all.
  it.each([
    [
      'the auth server is rate limiting (429)',
      new AuthApiError('Request rate limit reached', 429, 'over_request_rate_limit'),
    ],
    [
      "the answer isn't the auth server's (a gateway's or a portal's page)",
      new AuthUnknownError('Unexpected token < in JSON', new Error('not JSON')),
    ],
    // 20 batch 6 Review: the auth server's own answers that say nothing about the session.
    // Copilot review on #43: a 408 with a JSON body is an `AuthApiError` too, and is about
    // the request (it timed out), not the session.
    [
      'the request for the refresh timed out (408)',
      new AuthApiError('Request Timeout', 408, 'request_timeout'),
    ],
    [
      'the auth server had too many refreshes of this session at once (409)',
      new AuthApiError('Too many concurrent token refresh requests', 409, 'conflict'),
    ],
    [
      'the auth server failed (a 5xx auth-js does not count as a dropped connection)',
      new AuthApiError('HTTP Version Not Supported', 505, undefined),
    ],
  ])(
    'is not a sign-out when %s: the error stays, and the next refusal asks again',
    async (_case, error) => {
      fakeSupabase.auth.refreshSession.mockResolvedValueOnce({
        data: { session: null, user: null },
        error,
      });
      const client = clientRecoveringTokens();
      const songs = shownQuery(client, 'songs', [tokenRefused, tokenRefused, ['a song']]);
      await vi.waitFor(() => expect(fakeSupabase.auth.refreshSession).toHaveBeenCalledTimes(1));
      await settle();
      expect(fakeSupabase.auth.signOut).not.toHaveBeenCalled();
      expect(songs.reads()).toBe(1);
      expect(songs.state().isError).toBe(true);

      fakeSupabase.auth.refreshSession.mockResolvedValue(refreshed);
      void client.refetchQueries({ queryKey: ['songs'] });
      await vi.waitFor(() => expect(songs.state().data).toEqual(['a song']));
      expect(fakeSupabase.auth.refreshSession).toHaveBeenCalledTimes(2);
      expect(fakeSupabase.auth.signOut).not.toHaveBeenCalled();
    },
  );

  it('signs out when there is no session left to refresh, so the guard takes over', async () => {
    fakeSupabase.auth.refreshSession.mockResolvedValue({
      data: { session: null, user: null },
      error: new AuthSessionMissingError(),
    });
    const client = clientRecoveringTokens();
    shownQuery(client, 'songs', [tokenRefused]);
    await vi.waitFor(() =>
      expect(fakeSupabase.auth.signOut).toHaveBeenCalledExactlyOnceWith({ scope: 'local' }),
    );
  });

  // 20 batch 6, fixes after Test: a read sent before a sign-out and refused after it. The
  // device is signed out already; a second sign-out would clear the caches again.
  it('signs nobody out a second time when the refused refresh finds no session stored any more', async () => {
    localStorage.removeItem(FAKE_AUTH_STORAGE_KEY);
    fakeSupabase.auth.refreshSession.mockResolvedValue({
      data: { session: null, user: null },
      error: new AuthSessionMissingError(),
    });
    const client = clientRecoveringTokens();
    const songs = shownQuery(client, 'songs', [tokenRefused]);
    await vi.waitFor(() => expect(fakeSupabase.auth.refreshSession).toHaveBeenCalledTimes(1));
    await settle();
    expect(fakeSupabase.auth.signOut).not.toHaveBeenCalled();
    expect(songs.reads()).toBe(1);
  });

  // The beforeEach stores a session for every test; this is the case it would hide. No
  // session stored, and the auth server's own refusal rather than auth-js's "no session":
  // a device whose storage can't be read (auth-js then keeps the session in memory), or a
  // refusal answered after a sign-out. Nobody is signed out, and nothing loops.
  it('with no session stored at all, a refresh the server refuses signs nobody out: the read keeps its error, and "Try again" only asks again', async () => {
    localStorage.removeItem(FAKE_AUTH_STORAGE_KEY);
    fakeSupabase.auth.refreshSession.mockResolvedValue(refreshRefused);
    const client = clientRecoveringTokens();
    const songs = shownQuery(client, 'songs', [tokenRefused]);
    await vi.waitFor(() => expect(fakeSupabase.auth.refreshSession).toHaveBeenCalledTimes(1));
    await settle();
    expect(fakeSupabase.auth.signOut).not.toHaveBeenCalled();
    expect(songs.reads()).toBe(1);
    expect(songs.state().error).toBe(tokenRefused);

    void client.refetchQueries({ queryKey: ['songs'] });
    await vi.waitFor(() => expect(fakeSupabase.auth.refreshSession).toHaveBeenCalledTimes(2));
    await settle();
    expect(fakeSupabase.auth.signOut).not.toHaveBeenCalled();
    expect(songs.reads()).toBe(2);
    expect(songs.state().error).toBe(tokenRefused);
  });

  it('signs out once for a burst the server will not refresh, and a read refused while that sign-out is under way asks for nothing more', async () => {
    let answer!: (value: typeof refreshRefused) => void;
    fakeSupabase.auth.refreshSession.mockReturnValue(
      new Promise<typeof refreshRefused>((resolve) => (answer = resolve)),
    );
    let signedOut!: (value: { error: null }) => void;
    fakeSupabase.auth.signOut.mockReturnValue(
      new Promise<{ error: null }>((resolve) => (signedOut = resolve)),
    );
    const client = clientRecoveringTokens();
    const queries = ['songs', 'loops', 'settings'].map((name) =>
      shownQuery(client, name, [tokenRefused]),
    );
    await vi.waitFor(() => expect(queries.every((q) => q.state().isError)).toBe(true));
    answer(refreshRefused);
    await vi.waitFor(() => expect(fakeSupabase.auth.signOut).toHaveBeenCalledTimes(1));

    void client.refetchQueries({ queryKey: ['songs'] });
    await vi.waitFor(() => expect(queries[0]!.reads()).toBe(2));
    await settle();
    expect(fakeSupabase.auth.refreshSession).toHaveBeenCalledTimes(1);
    expect(fakeSupabase.auth.signOut).toHaveBeenCalledTimes(1);
    signedOut({ error: null });
    await settle();
    expect(queries.map((q) => q.reads())).toEqual([2, 1, 1]);
  });

  // 20 batch 6, fixes after Test: reads and queued writes ask sessionRefresh.ts, so a burst
  // of both ends the session once.
  it('signs out once when a read and a queued write are refused for the same dead session', async () => {
    fakeSupabase.auth.refreshSession.mockResolvedValue(refreshRefused);
    let signedOut!: (value: { error: null }) => void;
    fakeSupabase.auth.signOut.mockReturnValue(
      new Promise<{ error: null }>((resolve) => (signedOut = resolve)),
    );
    const client = clientRecoveringTokens();
    const songs = shownQuery(client, 'songs', [tokenRefused]);
    const write = sendRefreshingToken(async () => {
      throw tokenRefused as unknown as Error;
    }).catch((error: unknown) => error);
    await vi.waitFor(() => expect(fakeSupabase.auth.signOut).toHaveBeenCalledTimes(1));
    await vi.waitFor(() => expect(songs.state().isError).toBe(true));
    await settle();
    // A second write, refused while the sign-out is still out, joins it.
    const later = sendRefreshingToken(async () => {
      throw tokenRefused as unknown as Error;
    }).catch((error: unknown) => error);
    await settle();
    localStorage.removeItem(FAKE_AUTH_STORAGE_KEY);
    signedOut({ error: null });
    expect(await write).toBeInstanceOf(TokenRefusedError);
    expect(await later).toBeInstanceOf(TokenRefusedError);
    expect(fakeSupabase.auth.signOut).toHaveBeenCalledExactlyOnceWith({ scope: 'local' });
    expect(songs.reads()).toBe(1);
  });

  describe('with another tab, or supabase-js itself, refreshing at the same time', () => {
    type RefreshAnswer = { data: unknown; error: Error | null };

    /** A refresh this page asked for, answered when the test says. */
    function heldRefresh() {
      let answer!: (value: RefreshAnswer) => void;
      fakeSupabase.auth.refreshSession.mockReturnValue(
        new Promise<RefreshAnswer>((resolve) => (answer = resolve)),
      );
      return (value: RefreshAnswer) => answer(value);
    }

    it("reads again at the other tab's TOKEN_REFRESHED; this tab's refresh, discarded by auth-js, signs nobody out and reads nothing twice", async () => {
      const answer = heldRefresh();
      const client = clientRecoveringTokens();
      const songs = shownQuery(client, 'songs', [tokenRefused, ['a song']]);
      await vi.waitFor(() => expect(songs.state().isError).toBe(true));

      // AuthProvider, hearing the other tab's refresh while this tab's is still out.
      rereadRefusedQueries(client);
      await vi.waitFor(() => expect(songs.state().data).toEqual(['a song']));

      answer({ data: { session: null, user: null }, error: new AuthRefreshDiscardedError() });
      await settle();
      expect(songs.reads()).toBe(2);
      expect(fakeSupabase.auth.signOut).not.toHaveBeenCalled();
      expect(fakeSupabase.auth.refreshSession).toHaveBeenCalledTimes(1);
    });

    it('reads once per refresh, not twice, when TOKEN_REFRESHED is heard before the refresh answers (auth-js tells its subscribers first)', async () => {
      const answer = heldRefresh();
      const client = clientRecoveringTokens();
      // The new token is refused too: the read after the refresh is the last one.
      const songs = shownQuery(client, 'songs', [tokenRefused]);
      await vi.waitFor(() => expect(songs.state().isError).toBe(true));

      rereadRefusedQueries(client);
      await vi.waitFor(() => expect(songs.reads()).toBe(2));
      await vi.waitFor(() => expect(songs.state().isError).toBe(true));
      answer(refreshed);
      await settle();
      await settle();
      expect(songs.reads()).toBe(2);
      expect(fakeSupabase.auth.refreshSession).toHaveBeenCalledTimes(1);
      expect(fakeSupabase.auth.signOut).not.toHaveBeenCalled();
    });

    it('"Try again" pressed while the refresh is out asks for no second refresh; its read, refused with the old token, is read once more', async () => {
      const answer = heldRefresh();
      const client = clientRecoveringTokens();
      let refuseSecond!: (reason: unknown) => void;
      const second = new Promise((_resolve, reject) => (refuseSecond = reject));
      const songs = shownQuery(client, 'songs', [tokenRefused, second, ['a song']]);
      await vi.waitFor(() => expect(songs.state().isError).toBe(true));

      // The user's own "Try again": sent with the token that was just refused.
      void client.refetchQueries({ queryKey: ['songs'] });
      await vi.waitFor(() => expect(songs.reads()).toBe(2));
      // The refresh lands while that read is still out, so it isn't started again...
      answer(refreshed);
      await settle();
      expect(songs.reads()).toBe(2);
      // ...and when its refusal comes it is read once more, with the new token.
      refuseSecond(tokenRefused);
      await vi.waitFor(() => expect(songs.state().data).toEqual(['a song']));
      expect(songs.reads()).toBe(3);
      expect(fakeSupabase.auth.refreshSession).toHaveBeenCalledTimes(1);
    });
  });

  // Known gap (20 batch 6 Build): after a refresh that found no connection nothing reads the
  // refused queries again by itself. Coming back online is one of the things that does.
  it('a refusal with the connection dropping in the same second keeps its error, signs nobody out, and recovers when the connection is back', async () => {
    fakeSupabase.auth.refreshSession.mockResolvedValueOnce({
      data: { session: null, user: null },
      error: new AuthRetryableFetchError('Failed to fetch', 0),
    });
    const client = clientRecoveringTokens();
    client.mount();
    try {
      const songs = shownQuery(client, 'songs', [tokenRefused, tokenRefused, ['a song']]);
      await vi.waitFor(() => expect(fakeSupabase.auth.refreshSession).toHaveBeenCalledTimes(1));
      onlineManager.setOnline(false);
      await settle();
      // Nothing more happens while the connection is gone: the error is what shows.
      expect(songs.reads()).toBe(1);
      expect(songs.state().isError).toBe(true);
      expect(fakeSupabase.auth.refreshSession).toHaveBeenCalledTimes(1);

      fakeSupabase.auth.refreshSession.mockResolvedValue(refreshed);
      onlineManager.setOnline(true);
      await vi.waitFor(() => expect(songs.state().data).toEqual(['a song']));
      expect(fakeSupabase.auth.refreshSession).toHaveBeenCalledTimes(2);
      expect(fakeSupabase.auth.signOut).not.toHaveBeenCalled();
    } finally {
      client.unmount();
    }
  });

  it("with the app's retries: dropped by the connection, then refused for its token on the retry, it asks for one refresh and recovers", async () => {
    fakeSupabase.auth.refreshSession.mockResolvedValue(refreshed);
    const client: QueryClient = new QueryClient({
      queryCache: new QueryCache({ onError: recoverRefusedTokens(() => client) }),
      defaultOptions: { queries: { retry: retryUnlessTokenRefused, retryDelay: 0 } },
    });
    const songs = shownQuery(client, 'songs', [dropped, tokenRefused, ['a song']]);
    await vi.waitFor(() => expect(songs.state().data).toEqual(['a song']));
    expect(songs.reads()).toBe(3);
    expect(fakeSupabase.auth.refreshSession).toHaveBeenCalledTimes(1);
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

// Known gap (20 batch 6 Build): Storage's refusal of a token carries no PGRST code, so a
// song file's download refused for its token is not this module's. Pinned so a change is seen.
describe('a Storage download refused for its token (known gap)', () => {
  const storageRefusal = Object.assign(new Error('jwt expired'), {
    name: 'StorageApiError',
    status: 400,
    statusCode: '403',
  });

  it('asks for no refresh, and is not read again when the token is refreshed', async () => {
    fakeSupabase.auth.refreshSession.mockResolvedValue(refreshed);
    const client = clientRecoveringTokens();
    let reads = 0;
    const observer = new QueryObserver(client, {
      queryKey: ['song-file'],
      queryFn: async () => {
        reads += 1;
        throw storageRefusal;
      },
    });
    observer.subscribe(() => {});
    await vi.waitFor(() => expect(observer.getCurrentResult().isError).toBe(true));
    await settle();
    expect(fakeSupabase.auth.refreshSession).not.toHaveBeenCalled();

    rereadRefusedQueries(client);
    await settle();
    expect(reads).toBe(1);
    // And it is retried like any other failure, with the same token.
    expect(retryUnlessTokenRefused(0, storageRefusal)).toBe(true);
  });
});

describe("the app's own query client (queryClient.ts)", () => {
  afterEach(() => appQueryClient.clear());

  it('is the one wired to recover: a refused read on it refreshes the session and is read again, with no retry of the refused token', async () => {
    fakeSupabase.auth.refreshSession.mockResolvedValue(refreshed);
    const songs = shownQuery(appQueryClient, 'wired', [tokenRefused, ['a song']]);
    await vi.waitFor(() => expect(songs.state().data).toEqual(['a song']));
    expect(songs.reads()).toBe(2);
    expect(fakeSupabase.auth.refreshSession).toHaveBeenCalledTimes(1);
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
