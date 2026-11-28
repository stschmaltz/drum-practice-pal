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
import { noteSignedOut } from './signedOutReason';
import { readStoredSession } from './storedSession';
import { supabase } from './supabase';

/**
 * How a refresh ended.
 *
 * - `refreshed`: there is a new token; send again.
 * - `signedOut`: the session is over and this device is signed out of it
 *   (AuthProvider has heard SIGNED_OUT). Final for whatever asked.
 * - `discarded`: auth-js threw its own result away because the stored session
 *   changed meanwhile (another tab refreshed, or signed out). Whatever is
 *   stored now is newer than the token that was refused.
 * - `noConnection`: the auth server wasn't reached. Still signed in.
 * - `unclear`: an answer that says nothing about the session (a rate limit, a
 *   gateway's or a captive portal's page, a lock that timed out). Still signed
 *   in; the next refusal asks again.
 */
export type RefreshOutcome = 'refreshed' | 'signedOut' | 'discarded' | 'noConnection' | 'unclear';

/** The auth server's "too many requests": an answer about the asking, not about the session. */
const RATE_LIMITED = 429;

/**
 * Whether a failed refresh says the session is over: the auth server's own
 * refusal of it, or no session left to refresh. Not a rate limit (20 batch 6
 * Test: a 429 signed the user out of a session the server would still have
 * refreshed a minute later), and not an answer that isn't the auth server's
 * (a gateway's or a captive portal's page, which auth-js reports as unknown).
 */
export function sessionIsOver(error: unknown): boolean {
  if (isAuthSessionMissingError(error)) return true;
  return isAuthApiError(error) && error.status !== RATE_LIMITED;
}

/** The sign-out under way, which every caller that arrives meanwhile joins. */
let signingOut: Promise<void> | null = null;

/** Signs this device out, once however many ask at the same time; AuthProvider hears SIGNED_OUT. */
function signOutOfThisDevice(): Promise<void> {
  signingOut ??= (async () => {
    // Before the sign-out, which is what puts the sign-in page on show: it says why.
    noteSignedOut('session_ended');
    try {
      // Local scope removes the session before it asks the server to revoke it (auth-js
      // 2.119), so the answer changes nothing here: the token it would revoke with is the
      // one just refused.
      await supabase.auth.signOut({ scope: 'local' });
    } catch {
      // A subscriber threw after the session was removed. The device is signed out all the same.
    } finally {
      signingOut = null;
    }
  })();
  return signingOut;
}

/**
 * Refreshes the session and, if the answer says it is over, signs this device
 * out before returning. Never throws.
 *
 * A refusal with no session stored any more is a device signed out already:
 * by auth-js itself (it removes a session whose stored token had expired, and
 * says SIGNED_OUT), or by an earlier call here whose sign-out finished while
 * this caller's request was still out. Nobody is signed out a second time,
 * which would clear the caches and void the outbox's holds again, perhaps
 * under the next sign-in.
 */
export async function refreshSessionOrSignOut(): Promise<RefreshOutcome> {
  if (signingOut) {
    await signingOut;
    return 'signedOut';
  }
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
  if (readStoredSession() !== null) await signOutOfThisDevice();
  return 'signedOut';
}
