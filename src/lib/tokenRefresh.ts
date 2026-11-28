/**
 * A queued write and the session it is signed with. Two things can be wrong
 * with the session that are not the server's refusal of the write:
 *
 * - The server refused the access token (PGRST301, PGRST303). supabase-js
 *   refreshes a session only when its stored expiry is near (`__loadSession`
 *   in auth-js 2.119), so a token refused for another reason (a bad signature,
 *   a server clock ahead of this one) would be sent again unchanged at every
 *   retry, and the write would never land or fail. So the write refreshes the
 *   session itself before it goes again, and signs the device out first if
 *   the server says the session is over (see `sendRefreshingToken`).
 * - supabase-js has no session at all, though one is still stored: its refresh
 *   of an expired token failed for the connection. It then signs requests with
 *   the publishable key, so the write would go out as `anon` and come back
 *   42501, which is also what a missing grant says. So the write asks for the
 *   session before it sends, and waits for its retries when there is none.
 *
 * And with no session in memory and none stored the device is signed out: a
 * write still in memory then is sent by nobody, and fails for good.
 */
import { SessionNotLoadedError, isTokenRefusal } from './network';
import { refreshSessionOrSignOut } from './sessionRefresh';
import { readStoredSession } from './storedSession';
import { supabase } from './supabase';

/** The session can't give the write a token the server takes: a refusal, not something to retry. */
export class TokenRefusedError extends Error {
  readonly code = 'token_refused';
  constructor() {
    super('Your sign-in has expired. Sign in again to save this.');
    this.name = 'TokenRefusedError';
  }
}

/**
 * Nobody is signed in on this device to send the write as: it was not sent, or
 * the session it was sent under is over and the device signed out of it. Final
 * for this send like any `TokenRefusedError`, but it is no answer from the
 * server about the write, so the write's outbox row is not this failure's to
 * take (`settleHold` in outbox.ts): it waits for the user's next sign-in.
 */
export class SignedOutError extends TokenRefusedError {
  constructor() {
    super();
    this.name = 'SignedOutError';
  }
}

export function isSignedOutFailure(error: unknown): boolean {
  return error instanceof SignedOutError;
}

/**
 * Whether supabase-js has a session to sign a request with. Asking is also
 * what makes it try the refresh again (`getSession` refreshes an expired
 * token), though not at every ask: auth-js answers with the last failure
 * for a minute after one (`REFRESH_FAILURE_COOLDOWN_MS`), so a held-back write
 * can land up to a minute, plus its own back-off, after the connection is back.
 *
 * The answer's `error` is not read on purpose: whatever it says, the question
 * here is only whether there is a session, and storage is what tells "the
 * refresh found no connection" from "signed out" (see `sendRefreshingToken`).
 */
async function hasSessionInMemory(): Promise<boolean> {
  try {
    const { data } = await supabase.auth.getSession();
    return data.session !== null;
  } catch {
    return false;
  }
}

/**
 * Runs `send`, but only with a session to sign it: with none in memory while
 * one is still stored it sends nothing and throws `SessionNotLoadedError`, a
 * network failure, so the write's retries (`retryNetworkFailures`) wait for
 * the connection. With none stored either the device is signed out: nothing
 * is sent (it could only go out as nobody) and the write fails for good with
 * `SignedOutError`, as the write that met the forced sign-out does. Its outbox
 * row waits for the user: a hold from before the sign-out is void, and one
 * still good (another tab signed out, and this page hasn't heard yet) leaves
 * the row for this failure.
 *
 * On a token refusal it refreshes the session (sessionRefresh.ts) and sends
 * once more at once. What the refresh says decides the rest:
 *
 * - The session is over: the device is signed out before the write fails
 *   (`SignedOutError`, final). The order matters: a write that failed while
 *   still signed in would have its outbox row deleted as answered, and the
 *   practice in it would be gone before anything told the user to sign in.
 *   Signed out first, its hold is void (outbox.ts) and the row waits for the
 *   user's next sign-in.
 * - Anything else that isn't a new token (no connection, a refresh auth-js
 *   discarded because another tab refreshed first, a rate limit, an answer
 *   that isn't the auth server's): the token refusal is left to the retries,
 *   which wait and ask again. None of them says the write was refused.
 * - A new token refused too fails the write, so it never loops.
 */
export async function sendRefreshingToken<T>(send: () => Promise<T>): Promise<T> {
  // Storage is read after the answer, not before: a refresh the server refused
  // removes the stored session while `getSession` is still answering.
  if (!(await hasSessionInMemory())) {
    if (readStoredSession() !== null) throw new SessionNotLoadedError();
    throw new SignedOutError();
  }
  try {
    return await send();
  } catch (error) {
    if (!isTokenRefusal(error)) throw error;
    const outcome = await refreshSessionOrSignOut();
    if (outcome === 'signedOut') throw new SignedOutError();
    if (outcome !== 'refreshed') throw error;
  }
  try {
    return await send();
  } catch (error) {
    if (isTokenRefusal(error)) throw new TokenRefusedError();
    throw error;
  }
}
