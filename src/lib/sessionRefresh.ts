/**
 * Asking for a new access token after the server refused the one in use, and
 * what the answer means. The one place that decides "the session is over" and
 * signs this device out for it: a read (tokenRecovery.ts) and a queued write
 * (tokenRefresh.ts) both ask here, so they can't come to disagree about which
 * failures end a session, and a burst of both signs out once.
 *
 * supabase-js doesn't do this itself: a refresh the server refuses removes the
 * session only when the stored access token has expired by this device's
 * clock (auth-js 2.119). Otherwise the session is kept and nothing is said, so
 * the device would go on sending a token the server has finished with.
 */
import {
  isAuthApiError,
  isAuthRefreshDiscardedError,
  isAuthRetryableFetchError,
  isAuthSessionMissingError,
} from '@supabase/supabase-js';
import { signOutOfDevice } from './deviceSignOut';
import { clearSignedOutReason, noteSignedOut } from './signedOutReason';
import { readStoredSession } from './storedSession';
import { supabase } from './supabase';

/**
 * How a refresh ended.
 *
 * - `refreshed`: there is a new token; send again.
 * - `signedOut`: the session is over and this device is signed out of it: no
 *   session is stored any more, which is checked, not taken from having asked
 *   for the sign-out. Final for whatever asked.
 * - `discarded`: auth-js threw its own result away because the stored session
 *   changed meanwhile (another tab refreshed, or signed out). Whatever is
 *   stored now is newer than the token that was refused.
 * - `noConnection`: the auth server wasn't reached. Still signed in.
 * - `unclear`: an answer that says nothing about the session (a rate limit, a
 *   gateway's or a captive portal's page, a lock that timed out), or a session
 *   the server says is over that this device could not be signed out of (the
 *   sign-out failed with the session still stored). Still signed in; the next
 *   refusal asks again.
 */
export type RefreshOutcome = 'refreshed' | 'signedOut' | 'discarded' | 'noConnection' | 'unclear';

/**
 * The auth server's answers that are about the asking, not about the session:
 * "too many requests", and "too many concurrent token refresh requests on the
 * same session" (a 409 it gives when refreshes of one session collide).
 */
const RATE_LIMITED = 429;
const CONFLICT = 409;

/**
 * Whether a failed refresh says the session is over: the auth server's own
 * refusal of it (a 4xx), or no session left to refresh. Not a rate limit (20
 * batch 6 Test: a 429 signed the user out of a session the server would still
 * have refreshed a minute later) or a conflict, not a failure of the server
 * itself (auth-js counts most 5xx as a dropped connection, not all), and not
 * an answer that isn't the auth server's (a gateway's or a captive portal's
 * page, which auth-js reports as unknown).
 */
export function sessionIsOver(error: unknown): boolean {
  if (isAuthSessionMissingError(error)) return true;
  if (!isAuthApiError(error)) return false;
  const { status } = error;
  return status >= 400 && status < 500 && status !== RATE_LIMITED && status !== CONFLICT;
}

/**
 * The sign-out under way, which every caller that arrives meanwhile joins.
 * Resolves to whether the device is signed out now.
 */
let signingOut: Promise<boolean> | null = null;

/**
 * Signs this device out, once however many ask at the same time, and says
 * whether it is signed out (AuthProvider has heard SIGNED_OUT then).
 *
 * Asked is not done (Copilot review on #43): auth-js can answer an error, or
 * throw, before it has removed the session (a lock that timed out, a session
 * it couldn't read). A caller told "signed out" then fails its write for good
 * while its outbox hold is still good, and the row is deleted with the user
 * still signed in. So the answer is read from storage after the attempt,
 * whichever way that ended: an error with the session gone (the revoke failed,
 * a subscriber threw) is a device signed out all the same.
 */
function signOutOfThisDevice(): Promise<boolean> {
  signingOut ??= (async () => {
    // Before the sign-out, which is what puts the sign-in page on show: it says why.
    noteSignedOut('session_ended');
    try {
      // Answered once the device is signed out, not when the server has been asked to
      // revoke (deviceSignOut.ts): the token it would revoke with is the one just refused,
      // and a request that never answers would leave `signingOut` set for whoever signs
      // in on this page next.
      await signOutOfDevice();
    } catch {
      // Storage, below, says whether it happened.
    } finally {
      signingOut = null;
    }
    const signedOut = readStoredSession() === null;
    // Still signed in: nothing has put the sign-in page on show, and the user's own
    // sign-out later must not be explained as the server's.
    if (!signedOut) clearSignedOutReason();
    return signedOut;
  })();
  return signingOut;
}

/**
 * Refreshes the session and, if the answer says it is over, signs this device
 * out before returning. Never throws. `signedOut` only once the device is: a
 * sign-out that failed is `unclear`, for the caller that started it and for
 * every caller that joined it.
 *
 * A refusal with no session stored any more is a device signed out already:
 * by auth-js itself (it removes a session whose stored token had expired, and
 * says SIGNED_OUT), or by an earlier call here whose sign-out finished while
 * this caller's request was still out. Nobody is signed out a second time,
 * which would clear the caches and void the outbox's holds again, perhaps
 * under the next sign-in.
 */
export async function refreshSessionOrSignOut(): Promise<RefreshOutcome> {
  if (signingOut) return (await signingOut) ? 'signedOut' : 'unclear';
  let error: unknown;
  try {
    ({ error } = await supabase.auth.refreshSession());
  } catch (thrown) {
    // Not an answer from the server (a lock that timed out, storage that failed).
    error = thrown ?? new Error('refresh failed');
  }
  if (!error) return 'refreshed';
  if (isAuthRetryableFetchError(error)) return 'noConnection';
  if (isAuthRefreshDiscardedError(error)) return 'discarded';
  if (!sessionIsOver(error)) return 'unclear';
  // Storage is read after the answer: a refused refresh may have removed the session itself.
  if (readStoredSession() === null) return 'signedOut';
  return (await signOutOfThisDevice()) ? 'signedOut' : 'unclear';
}
