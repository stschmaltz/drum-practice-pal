import {
  AuthApiError,
  AuthRefreshDiscardedError,
  AuthRetryableFetchError,
  AuthSessionMissingError,
  AuthUnknownError,
} from '@supabase/supabase-js';
import {
  emitAuthEvent,
  FAKE_AUTH_STORAGE_KEY,
  fakeSession,
  fakeSupabase,
  resetFakeSupabase,
} from '@/test/fakeSupabase';
import { failureKind } from './errorCopy';
import { retryNetworkFailures } from './network';
import { currentSignedOutReason } from './signedOutReason';
import {
  SignedOutError,
  TokenRefusedError,
  isSignedOutFailure,
  sendRefreshingToken,
} from './tokenRefresh';

vi.mock('@/lib/supabase', async () => (await import('@/test/fakeSupabase')).fakeSupabaseModule);

const badSignature = { message: 'JWSError JWSInvalidSignature', code: 'PGRST301' };
const expired = { message: 'JWT expired', code: 'PGRST303' };
const refused = { message: 'permission denied', code: '42501' };

beforeEach(resetFakeSupabase);

/** A send that fails with each of `errors` in turn, then answers 'saved'. */
function sendFailing(...errors: unknown[]) {
  const send = vi.fn(async () => {
    const error = errors.shift();
    if (error) throw error;
    return 'saved';
  });
  return send;
}

describe('sendRefreshingToken (Copilot review: a token getSession still thinks is good)', () => {
  it('sends once and refreshes nothing when the server takes it', async () => {
    const send = sendFailing();
    await expect(sendRefreshingToken(send)).resolves.toBe('saved');
    expect(send).toHaveBeenCalledTimes(1);
    expect(fakeSupabase.auth.refreshSession).not.toHaveBeenCalled();
  });

  it('leaves a refusal of the write itself alone', async () => {
    const send = sendFailing(refused);
    await expect(sendRefreshingToken(send)).rejects.toBe(refused);
    expect(send).toHaveBeenCalledTimes(1);
    expect(fakeSupabase.auth.refreshSession).not.toHaveBeenCalled();
  });

  it.each([
    ['a bad signature', badSignature],
    ['an expired token', expired],
  ])('%s: refreshes the session, then sends again with the new token', async (_what, error) => {
    const send = sendFailing(error);
    await expect(sendRefreshingToken(send)).resolves.toBe('saved');
    expect(send).toHaveBeenCalledTimes(2);
    expect(fakeSupabase.auth.refreshSession).toHaveBeenCalledTimes(1);
    const refreshed = fakeSupabase.auth.refreshSession.mock.invocationCallOrder[0]!;
    expect(refreshed).toBeGreaterThan(send.mock.invocationCallOrder[0]!);
    expect(refreshed).toBeLessThan(send.mock.invocationCallOrder[1]!);
  });

  it('a refresh that could not reach the server keeps the write queued for the retries', async () => {
    fakeSupabase.auth.refreshSession.mockResolvedValue({
      data: { session: null, user: null },
      error: new AuthRetryableFetchError('Failed to fetch', 0),
    });
    const send = sendFailing(badSignature);
    const failure = await sendRefreshingToken(send).catch((error: unknown) => error);
    expect(send).toHaveBeenCalledTimes(1);
    expect(retryNetworkFailures(1, failure)).toBe(true);
  });

  describe('when the refresh says the session is over (20 batch 6, fixes after Test)', () => {
    const refreshRefused = {
      data: { session: null, user: null },
      error: new AuthApiError('Invalid Refresh Token', 400, 'refresh_token_not_found'),
    };
    const storeSession = () =>
      localStorage.setItem(FAKE_AUTH_STORAGE_KEY, JSON.stringify(fakeSession()));

    it('signs this device out before the write fails, for good: not sent again, not retried', async () => {
      // auth-js keeps the session while the stored token hasn't expired by this device's clock.
      storeSession();
      fakeSupabase.auth.refreshSession.mockResolvedValue(refreshRefused);
      let signedOut = false;
      fakeSupabase.auth.signOut.mockImplementation(async () => {
        localStorage.removeItem(FAKE_AUTH_STORAGE_KEY);
        signedOut = true;
        return { error: null };
      });
      const send = sendFailing(badSignature);
      let signedOutWhenItFailed: boolean | undefined;
      const failure = await sendRefreshingToken(send).catch((error: unknown) => {
        signedOutWhenItFailed = signedOut;
        return error;
      });
      expect(fakeSupabase.auth.signOut).toHaveBeenCalledExactlyOnceWith({ scope: 'local' });
      expect(signedOutWhenItFailed).toBe(true);
      expect(send).toHaveBeenCalledTimes(1);
      expect(retryNetworkFailures(1, failure)).toBe(false);
      expect(failureKind(failure)).toBe('signIn');
      expect(failure).toMatchObject({ message: expect.stringMatching(/sign in again/i) });
    });

    it('waits until the device is signed out before it fails', async () => {
      storeSession();
      fakeSupabase.auth.refreshSession.mockResolvedValue(refreshRefused);
      let finish!: (value: { error: null }) => void;
      fakeSupabase.auth.signOut.mockReturnValue(
        new Promise<{ error: null }>((resolve) => (finish = resolve)),
      );
      let failed = false;
      const sending = sendRefreshingToken(sendFailing(expired)).catch(() => (failed = true));
      await vi.waitFor(() => expect(fakeSupabase.auth.signOut).toHaveBeenCalledTimes(1));
      await Promise.resolve();
      expect(failed).toBe(false);
      finish({ error: null });
      await sending;
      expect(failed).toBe(true);
    });

    // 20 batch 6 Review: auth-js removes the session and says SIGNED_OUT, then awaits the
    // server's revoke with no time limit. The device is signed out by then; a revoke that
    // never answers must not hold the write, or every later refusal on this page, for ever.
    it('does not wait for the server to answer the revoke once the device is signed out, and the next sign-in is not held by it', async () => {
      storeSession();
      fakeSupabase.auth.refreshSession.mockResolvedValue(refreshRefused);
      fakeSupabase.auth.signOut.mockImplementation(() => {
        localStorage.removeItem(FAKE_AUTH_STORAGE_KEY);
        emitAuthEvent('SIGNED_OUT', null);
        // The request to revoke, never answered.
        return new Promise(() => {});
      });
      const failure = await sendRefreshingToken(sendFailing(expired)).catch((e: unknown) => e);
      expect(failure).toBeInstanceOf(SignedOutError);
      expect(fakeSupabase.auth.signOut).toHaveBeenCalledTimes(1);

      // Someone signs in on the same page, and later a token of theirs is refused: it asks
      // for a refresh of its own, and is not left waiting on the old sign-out.
      storeSession();
      fakeSupabase.auth.refreshSession.mockResolvedValue({
        data: { session: null, user: null },
        error: null,
      });
      await expect(sendRefreshingToken(sendFailing(expired))).resolves.toBe('saved');
      expect(fakeSupabase.auth.refreshSession).toHaveBeenCalledTimes(2);
      expect(fakeSupabase.auth.signOut).toHaveBeenCalledTimes(1);
    });

    it('a sign-out that throws after the session was removed (a subscriber did) still leaves the write failed for good', async () => {
      storeSession();
      fakeSupabase.auth.refreshSession.mockResolvedValue(refreshRefused);
      fakeSupabase.auth.signOut.mockImplementation(async () => {
        localStorage.removeItem(FAKE_AUTH_STORAGE_KEY);
        throw new Error('subscriber threw');
      });
      const failure = await sendRefreshingToken(sendFailing(expired)).catch((e: unknown) => e);
      expect(retryNetworkFailures(1, failure)).toBe(false);
      expect(failureKind(failure)).toBe('signIn');
    });

    // Copilot review on #43: asked to sign out is not signed out. auth-js can answer an
    // error, or throw (a lock that timed out), with the session still stored. Said to be
    // "signed out" then, the write failed for good under a hold that was still good, and
    // its outbox row was deleted with the user still signed in.
    describe.each([
      ['rejects', () => Promise.reject(new Error('lock timed out'))],
      ['answers an error', () => Promise.resolve({ error: { message: 'no' } })],
    ])('a sign-out that %s with the session still stored', (_how, failedSignOut) => {
      it('leaves the write to its retries, signed in, with no reason noted for a sign-in page', async () => {
        storeSession();
        fakeSupabase.auth.refreshSession.mockResolvedValue(refreshRefused);
        fakeSupabase.auth.signOut.mockImplementation(failedSignOut);
        const send = sendFailing(expired);
        const failure = await sendRefreshingToken(send).catch((e: unknown) => e);
        expect(fakeSupabase.auth.signOut).toHaveBeenCalledTimes(1);
        expect(failure).toBe(expired);
        expect(retryNetworkFailures(1, failure)).toBe(true);
        expect(localStorage.getItem(FAKE_AUTH_STORAGE_KEY)).not.toBeNull();
        expect(currentSignedOutReason()).toBeNull();
      });

      it('answers the same to a write that joined it, and the next refusal tries the sign-out again', async () => {
        storeSession();
        fakeSupabase.auth.refreshSession.mockResolvedValue(refreshRefused);
        let fail!: () => void;
        const failing = new Promise<void>((resolve) => (fail = resolve));
        fakeSupabase.auth.signOut.mockImplementationOnce(async () => {
          await failing;
          return failedSignOut();
        });
        const first = sendRefreshingToken(sendFailing(expired)).catch((e: unknown) => e);
        await vi.waitFor(() => expect(fakeSupabase.auth.signOut).toHaveBeenCalledTimes(1));
        // Refused while the sign-out is under way: it joins it without a refresh of its own.
        const joined = sendRefreshingToken(sendFailing(expired)).catch((e: unknown) => e);
        await Promise.resolve();
        await Promise.resolve();
        fail();
        for (const failure of await Promise.all([first, joined])) {
          expect(failure).toBe(expired);
          expect(retryNetworkFailures(1, failure)).toBe(true);
        }
        expect(fakeSupabase.auth.signOut).toHaveBeenCalledTimes(1);
        expect(fakeSupabase.auth.refreshSession).toHaveBeenCalledTimes(1);

        // The write's retry: refused again, and this time the sign-out works.
        fakeSupabase.auth.signOut.mockImplementationOnce(async () => {
          localStorage.removeItem(FAKE_AUTH_STORAGE_KEY);
          return { error: null };
        });
        const retried = await sendRefreshingToken(sendFailing(expired)).catch((e: unknown) => e);
        expect(retried).toBeInstanceOf(SignedOutError);
        expect(fakeSupabase.auth.signOut).toHaveBeenCalledTimes(2);
        expect(currentSignedOutReason()).toBe('session_ended');
      });
    });

    it('two writes refused in the same burst sign out once, and both fail for good', async () => {
      storeSession();
      fakeSupabase.auth.refreshSession.mockResolvedValue(refreshRefused);
      let finish!: (value: { error: null }) => void;
      fakeSupabase.auth.signOut.mockReturnValue(
        new Promise<{ error: null }>((resolve) => (finish = resolve)),
      );
      const first = sendRefreshingToken(sendFailing(expired)).catch((e: unknown) => e);
      const second = sendRefreshingToken(sendFailing(expired)).catch((e: unknown) => e);
      await vi.waitFor(() => expect(fakeSupabase.auth.signOut).toHaveBeenCalledTimes(1));
      // A third, refused while the sign-out is still asking the server to revoke.
      const third = sendRefreshingToken(sendFailing(expired)).catch((e: unknown) => e);
      await Promise.resolve();
      await Promise.resolve();
      localStorage.removeItem(FAKE_AUTH_STORAGE_KEY);
      finish({ error: null });
      for (const failure of await Promise.all([first, second, third])) {
        expect(retryNetworkFailures(1, failure)).toBe(false);
      }
      expect(fakeSupabase.auth.signOut).toHaveBeenCalledTimes(1);
    });

    it('a write sent before a sign-out and refused after it signs nobody out again', async () => {
      // Nothing stored: the device was signed out while the request was out.
      fakeSupabase.auth.refreshSession.mockResolvedValue({
        data: { session: null, user: null },
        error: new AuthSessionMissingError(),
      });
      const failure = await sendRefreshingToken(sendFailing(expired)).catch((e: unknown) => e);
      expect(fakeSupabase.auth.signOut).not.toHaveBeenCalled();
      expect(retryNetworkFailures(1, failure)).toBe(false);
    });
  });

  // Known gap, pinned: the refresh worked and the server refuses the new token as well (the
  // API and the auth server disagreeing about a signing key or the time). Nothing says the
  // session is over, so nobody is signed out, and the write is refused for good.
  it('a new token refused too signs nobody out and is final, though a session is stored', async () => {
    localStorage.setItem(FAKE_AUTH_STORAGE_KEY, JSON.stringify(fakeSession()));
    const send = sendFailing(expired, expired, expired);
    const failure = await sendRefreshingToken(send).catch((error: unknown) => error);
    expect(failure).toBeInstanceOf(TokenRefusedError);
    // Signed in and refused: the server has answered, unlike a failure as signed out.
    expect(isSignedOutFailure(failure)).toBe(false);
    expect(send).toHaveBeenCalledTimes(2);
    expect(fakeSupabase.auth.refreshSession).toHaveBeenCalledTimes(1);
    expect(fakeSupabase.auth.signOut).not.toHaveBeenCalled();
    expect(retryNetworkFailures(1, failure)).toBe(false);
  });

  // The case the stored session in the tests above would hide: none stored, and the auth
  // server's own refusal (storage that can't be read, with the session in auth-js's memory).
  it('with no session stored, a refresh the server refuses fails the write for good and signs nobody out', async () => {
    fakeSupabase.auth.refreshSession.mockResolvedValue({
      data: { session: null, user: null },
      error: new AuthApiError('Invalid Refresh Token', 400, 'refresh_token_not_found'),
    });
    const send = sendFailing(expired);
    const failure = await sendRefreshingToken(send).catch((error: unknown) => error);
    expect(failure).toBeInstanceOf(TokenRefusedError);
    expect(send).toHaveBeenCalledTimes(1);
    expect(fakeSupabase.auth.signOut).not.toHaveBeenCalled();
  });

  // Bug 2 of 20 batch 6 Test: none of these says the session is over, or that the write
  // was refused. Each failed the write for good, and its outbox row went with it.
  it.each([
    ['auth-js discarded it because another tab refreshed first', new AuthRefreshDiscardedError()],
    [
      'the auth server is rate limiting (429)',
      new AuthApiError('Request rate limit reached', 429, 'over_request_rate_limit'),
    ],
    ['the answer was not the auth server’s (a gateway’s page)', new AuthUnknownError('<html>', {})],
    // 20 batch 6 Review: the auth server's own answers that are about the asking or about
    // itself, not about the session.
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
    'a refresh that failed because %s keeps the write for the retries, signed in',
    async (_why, error) => {
      localStorage.setItem(FAKE_AUTH_STORAGE_KEY, JSON.stringify(fakeSession()));
      fakeSupabase.auth.refreshSession.mockResolvedValueOnce({
        data: { session: null, user: null },
        error,
      });
      const send = sendFailing(expired, expired);
      const failure = await sendRefreshingToken(send).catch((e: unknown) => e);
      expect(send).toHaveBeenCalledTimes(1);
      expect(failure).toBe(expired);
      expect(retryNetworkFailures(1, failure)).toBe(true);
      expect(fakeSupabase.auth.signOut).not.toHaveBeenCalled();
      // The next try asks again, and lands with the token it gets.
      await expect(sendRefreshingToken(send)).resolves.toBe('saved');
      expect(fakeSupabase.auth.refreshSession).toHaveBeenCalledTimes(2);
    },
  );

  it('a refresh that threw (a lock that timed out) keeps the write for the retries too', async () => {
    fakeSupabase.auth.refreshSession.mockRejectedValueOnce(new Error('lock'));
    const send = sendFailing(expired);
    const failure = await sendRefreshingToken(send).catch((e: unknown) => e);
    expect(retryNetworkFailures(1, failure)).toBe(true);
    expect(fakeSupabase.auth.signOut).not.toHaveBeenCalled();
  });

  it('a new token refused too is a final refusal, so it never loops', async () => {
    const send = sendFailing(badSignature, badSignature);
    const failure = await sendRefreshingToken(send).catch((error: unknown) => error);
    expect(send).toHaveBeenCalledTimes(2);
    expect(fakeSupabase.auth.refreshSession).toHaveBeenCalledTimes(1);
    expect(retryNetworkFailures(1, failure)).toBe(false);
  });

  it('a connection that drops on the second send is still the retries’ to deal with', async () => {
    const dropped = new TypeError('Failed to fetch');
    const send = sendFailing(badSignature, dropped);
    await expect(sendRefreshingToken(send)).rejects.toBe(dropped);
  });
});

describe('sendRefreshingToken with no session in memory (13.23: a write never goes out as anon)', () => {
  /** supabase-js after a refresh that failed for the connection: nothing in memory, the session still stored. */
  const noSession = {
    data: { session: null },
    error: new AuthRetryableFetchError('Failed to fetch', 0),
  };
  const storeSession = () =>
    localStorage.setItem(FAKE_AUTH_STORAGE_KEY, JSON.stringify(fakeSession()));

  it('a session still stored: nothing is sent, and the failure is one the retries wait on', async () => {
    storeSession();
    fakeSupabase.auth.getSession.mockResolvedValue(noSession);
    const send = sendFailing();
    const failure = await sendRefreshingToken(send).catch((error: unknown) => error);
    expect(send).not.toHaveBeenCalled();
    expect(retryNetworkFailures(1, failure)).toBe(true);
    expect(failureKind(failure)).toBe('network');
    expect(fakeSupabase.auth.refreshSession).not.toHaveBeenCalled();
  });

  it('asks again at every try, and sends once the session is back', async () => {
    storeSession();
    fakeSupabase.auth.getSession.mockResolvedValueOnce(noSession);
    const send = sendFailing();
    await expect(sendRefreshingToken(send)).rejects.toBeDefined();
    await expect(sendRefreshingToken(send)).resolves.toBe('saved');
    expect(send).toHaveBeenCalledTimes(1);
    expect(fakeSupabase.auth.getSession).toHaveBeenCalledTimes(2);
  });

  it('a session that could not be read at all is treated the same while one is stored', async () => {
    storeSession();
    fakeSupabase.auth.getSession.mockRejectedValue(new Error('lock'));
    const send = sendFailing();
    const failure = await sendRefreshingToken(send).catch((error: unknown) => error);
    expect(send).not.toHaveBeenCalled();
    expect(retryNetworkFailures(1, failure)).toBe(true);
  });

  // 20 batch 6, QA fix round 1: signed out, a write is sent by nobody. It used to go to the
  // server for its refusal, as `anon`.
  it('no session stored either (signed out): nothing is sent, and the failure is final', async () => {
    fakeSupabase.auth.getSession.mockResolvedValue({ data: { session: null }, error: null });
    const send = sendFailing(refused);
    const failure = await sendRefreshingToken(send).catch((error: unknown) => error);
    expect(send).not.toHaveBeenCalled();
    expect(failure).toBeInstanceOf(SignedOutError);
    expect(retryNetworkFailures(1, failure)).toBe(false);
    expect(fakeSupabase.auth.refreshSession).not.toHaveBeenCalled();
    expect(fakeSupabase.auth.signOut).not.toHaveBeenCalled();
  });

  // Unit 20 Test: the window while getSession() is still answering.
  it('a sign-out the server forced while the session was being asked for: the write fails for good unsent, not held for ever', async () => {
    storeSession();
    let answer!: (result: typeof noSession) => void;
    fakeSupabase.auth.getSession.mockReturnValueOnce(
      new Promise<typeof noSession>((resolve) => (answer = resolve)),
    );
    const send = sendFailing(refused);
    const sending = sendRefreshingToken(send).catch((error: unknown) => error);
    await Promise.resolve();
    expect(send).not.toHaveBeenCalled();

    // The refresh was refused: supabase-js removes the stored session, then answers "none".
    localStorage.removeItem(FAKE_AUTH_STORAGE_KEY);
    answer({ data: { session: null }, error: new AuthApiError('Invalid Refresh Token', 400, 'x') });

    const failure = await sending;
    expect(send).not.toHaveBeenCalled();
    expect(failure).toBeInstanceOf(SignedOutError);
    expect(retryNetworkFailures(1, failure)).toBe(false);
  });

  it('a session stored in a shape that is not one (cleared, or junk) is no session: final, and unsent', async () => {
    localStorage.setItem(FAKE_AUTH_STORAGE_KEY, '{"access_token":"only"}');
    fakeSupabase.auth.getSession.mockResolvedValue(noSession);
    const send = sendFailing(refused);
    await expect(sendRefreshingToken(send)).rejects.toBeInstanceOf(TokenRefusedError);
    expect(send).not.toHaveBeenCalled();
  });

  it('a write held back after its token was refused and the refresh found no connection', async () => {
    storeSession();
    fakeSupabase.auth.refreshSession.mockResolvedValue({
      data: { session: null, user: null },
      error: new AuthRetryableFetchError('Failed to fetch', 0),
    });
    const send = sendFailing(expired);
    // First try: sent, token refused, refresh unreachable. The refusal is left to the retries.
    const first = await sendRefreshingToken(send).catch((error: unknown) => error);
    expect(retryNetworkFailures(1, first)).toBe(true);
    // Second try: supabase-js has dropped the session from memory meanwhile. Nothing more is sent.
    fakeSupabase.auth.getSession.mockResolvedValueOnce(noSession);
    const second = await sendRefreshingToken(send).catch((error: unknown) => error);
    expect(retryNetworkFailures(2, second)).toBe(true);
    expect(send).toHaveBeenCalledTimes(1);
    // Third: the session is back, and the write lands.
    await expect(sendRefreshingToken(send)).resolves.toBe('saved');
    expect(send).toHaveBeenCalledTimes(2);
  });

  it('asks for the session before the send, never after it', async () => {
    const send = sendFailing();
    await sendRefreshingToken(send);
    expect(fakeSupabase.auth.getSession.mock.invocationCallOrder[0]!).toBeLessThan(
      send.mock.invocationCallOrder[0]!,
    );
  });
});
