/**
 * Why this page was signed out, when it wasn't the user who did it: a known
 * code, set by the one place that forces a sign-out (sessionRefresh.ts) and
 * read by the sign-in page, which maps it to fixed copy. In memory only: it
 * says why the sign-in page appeared under the user's hands, on this page, and
 * a reload or the next sign-in forgets it. Never from the URL.
 *
 * Not set by the user's own sign-out or "Sign out anyway" (useSignOut), nor
 * for a sign-out heard from another tab, which may have been either.
 */
import { useSyncExternalStore } from 'react';

/** `session_ended`: the server refused to refresh the session, so the device signed itself out. */
export type SignedOutReason = 'session_ended';

let reason: SignedOutReason | null = null;
const listeners = new Set<() => void>();

function set(next: SignedOutReason | null) {
  if (reason === next) return;
  reason = next;
  for (const listener of [...listeners]) listener();
}

export function noteSignedOut(why: SignedOutReason): void {
  set(why);
}

/** Signed in again (AuthProvider), or a test's start. */
export function clearSignedOutReason(): void {
  set(null);
}

/** The reason as it stands, for code outside React. */
export function currentSignedOutReason(): SignedOutReason | null {
  return reason;
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export function useSignedOutReason(): SignedOutReason | null {
  return useSyncExternalStore(subscribe, () => reason);
}
