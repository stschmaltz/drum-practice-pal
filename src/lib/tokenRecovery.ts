/**
 * What a read does when the server refuses its access token (PGRST301,
 * PGRST303), which supabase-js doesn't see coming: it refreshes only a token
 * whose stored expiry is near, so one refused for another reason (a bad
 * signature, a server clock ahead of this one) would be sent again unchanged
 * for ever, under "Your sign-in has run out" with no way on. Queued writes
 * have their own answer (tokenRefresh.ts); this is the one for queries.
 *
 * - The first refusal of a burst refreshes the session, once; every query a
 *   screen is showing that was refused is then read again.
 * - A refresh the server refuses signs this device out, and the guard sends
 *   the user to sign in (RequireAuth). One that only lacked a connection, or
 *   that auth-js threw away because the session changed under it, does not.
 * - No loops: after a refresh, a query refused again within `FRESH_TOKEN_MS`
 *   gets one more read (it may have been sent with the old token) and then
 *   keeps its error until something else reads it.
 *
 * A read sent with no session at all (supabase-js's own refresh failed for the
 * connection, so the request went out as `anon`) comes back 42501, not a token
 * refusal. No refresh is asked for it here: supabase-js is already retrying
 * one. It is read again when that refresh lands (`rereadRefusedQueries`, called
 * by AuthProvider on TOKEN_REFRESHED).
 */
import {
  isAuthApiError,
  isAuthRefreshDiscardedError,
  isAuthRetryableFetchError,
  isAuthSessionMissingError,
} from '@supabase/supabase-js';
import type { Query, QueryClient } from '@tanstack/react-query';
import { isTokenRefusal } from './network';
import { supabase } from './supabase';

/**
 * How long after a refresh a refused token counts as "the new one, or one sent
 * just before it" rather than as a new refusal that earns a refresh of its own.
 */
export const FRESH_TOKEN_MS = 10_000;

/** Postgres's "permission denied": what a request signed with the public key alone gets. */
const PERMISSION_DENIED = '42501';

/** How often a failed read is tried again before its error shows. */
const QUERY_RETRIES = 2;

/**
 * `retry` for every query: twice, except after a token refusal, which the
 * same token would only get again. The refresh below is what reads it again.
 */
export function retryUnlessTokenRefused(failureCount: number, error: unknown): boolean {
  return !isTokenRefusal(error) && failureCount < QUERY_RETRIES;
}

/** Refused for who sent it, not for what it asked: the token, or no token at all. */
function isCredentialRefusal(error: unknown): boolean {
  if (isTokenRefusal(error)) return true;
  return (
    typeof error === 'object' &&
    error !== null &&
    (error as { code?: unknown }).code === PERMISSION_DENIED
  );
}

interface Recovery {
  /** A refresh this module asked for is on its way: later refusals join it. */
  refreshing: boolean;
  /** When the session was last refreshed, by anyone, as far as this page knows. */
  refreshedAt: number | null;
  /** When each query (by hash) was last read again for a refusal. */
  rereadAt: Map<string, number>;
}

const recoveries = new WeakMap<QueryClient, Recovery>();

function recoveryOf(client: QueryClient): Recovery {
  let recovery = recoveries.get(client);
  if (!recovery) {
    recovery = { refreshing: false, refreshedAt: null, rereadAt: new Map() };
    recoveries.set(client, recovery);
  }
  return recovery;
}

/**
 * Reads again one refused query, if a screen is showing it and it isn't being
 * read already. A query nobody shows is read when a screen mounts it.
 */
function reread(client: QueryClient, recovery: Recovery, query: Query): void {
  if (!query.isActive() || query.state.fetchStatus !== 'idle') return;
  recovery.rereadAt.set(query.queryHash, Date.now());
  // Its failure is the query's own state; the query cache's onError hears it too.
  void client.refetchQueries({ queryKey: query.queryKey, exact: true }, { cancelRefetch: false });
}

/**
 * The session has a new token: reads again every query on show whose last
 * answer was a refusal of the old one, or of no token at all. Called after this
 * module's own refresh, and by AuthProvider for every other (supabase-js's
 * timer, a queued write's, another tab's).
 */
export function rereadRefusedQueries(client: QueryClient): void {
  const recovery = recoveryOf(client);
  recovery.refreshedAt = Date.now();
  const refused = client
    .getQueryCache()
    .findAll({ predicate: (query) => isCredentialRefusal(query.state.error) });
  for (const query of refused) reread(client, recovery, query);
}

/** The server refused to refresh: this device is signed out, and AuthProvider hears SIGNED_OUT. */
async function signOutOfThisDevice(): Promise<void> {
  try {
    // Local scope removes the session before it asks the server to revoke it (auth-js
    // 2.119), so the answer changes nothing here: the token it would revoke with is the
    // one just refused.
    await supabase.auth.signOut({ scope: 'local' });
  } catch {
    // A subscriber threw after the session was removed. The device is signed out all the same.
  }
}

/** The auth server's "too many requests": an answer about the asking, not about the session. */
const RATE_LIMITED = 429;

/**
 * Whether a failed refresh says the session is over: the auth server's own
 * refusal of it, or no session left to refresh. Not a rate limit (20 batch 6
 * Test: a 429 signed the user out of a session the server would still have
 * refreshed a minute later), and not an answer that isn't the auth server's
 * (a gateway's or a captive portal's page, which auth-js reports as unknown).
 */
function sessionIsOver(error: unknown): boolean {
  if (isAuthSessionMissingError(error)) return true;
  return isAuthApiError(error) && error.status !== RATE_LIMITED;
}

async function refreshOnce(client: QueryClient, recovery: Recovery): Promise<void> {
  const startedAt = Date.now();
  let error: unknown;
  try {
    ({ error } = await supabase.auth.refreshSession());
  } catch (thrown) {
    // Not an answer from the server (a lock that timed out, storage that failed).
    error = thrown ?? new Error('refresh failed');
  }
  if (error) {
    // No connection: the user is still signed in. The next refusal asks again.
    if (isAuthRetryableFetchError(error)) return;
    // auth-js dropped its own result because the stored session changed meanwhile (another
    // tab refreshed, or signed out): whatever is stored now is newer than what was refused.
    if (isAuthRefreshDiscardedError(error)) {
      rereadRefusedQueries(client);
      return;
    }
    // Only the server's "no" to the session is a sign-out; anything else is left alone,
    // and the next refusal asks again.
    if (sessionIsOver(error)) await signOutOfThisDevice();
    return;
  }
  // AuthProvider has done it already if TOKEN_REFRESHED arrived first.
  if (recovery.refreshedAt === null || recovery.refreshedAt < startedAt) {
    rereadRefusedQueries(client);
  }
}

/**
 * The query cache's `onError` (queryClient.ts). `getClient` because the cache
 * is made before the client that owns it.
 */
export function recoverRefusedTokens(
  getClient: () => QueryClient,
): (error: unknown, query: Query<unknown, unknown, unknown>) => void {
  return (error, anyQuery) => {
    if (!isTokenRefusal(error)) return;
    const query = anyQuery as unknown as Query;
    const client = getClient();
    const recovery = recoveryOf(client);
    // One refresh per burst: when it ends, everything refused is read again.
    if (recovery.refreshing) return;

    const { refreshedAt } = recovery;
    if (refreshedAt !== null && Date.now() - refreshedAt < FRESH_TOKEN_MS) {
      // Read again since that refresh and refused again: the new token is no better. Stop.
      if ((recovery.rereadAt.get(query.queryHash) ?? -Infinity) >= refreshedAt) return;
      // Sent before the refresh and answered after it. Once the cache has finished with
      // this failure, not inside its handling of it.
      queueMicrotask(() => reread(client, recovery, query));
      return;
    }

    recovery.refreshing = true;
    void refreshOnce(client, recovery).finally(() => {
      recovery.refreshing = false;
    });
  };
}
