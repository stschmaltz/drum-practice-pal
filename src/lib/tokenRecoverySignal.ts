/**
 * Whether a refresh asked for a refused read is out (tokenRecovery.ts), for
 * what draws a failed first load (`LoadErrorAlert`). While it is, the failure
 * on show is about to be read again with a new token, or the guard is about to
 * take the user to sign in: either way "Couldn't load… Try again" would be a
 * red alert asking for something the user needn't do, for as long as the
 * refresh's round trip.
 *
 * Not for ever, though: a refresh that is neither answered nor failed (a
 * connection that carries the refusals and hangs the auth server) would leave
 * "Loading…" with nothing said and nothing to press (20 batch 6, QA after fix
 * round 1). After `RECOVERY_PATIENCE_MS` the wait is over and the alert shows,
 * for as long as that refresh stays out. One timer here, not one per screen.
 *
 * Import-free, so a component can read it without the Supabase client coming
 * along.
 */
import { useSyncExternalStore } from 'react';

/** How long a failed first load is drawn as loading while its refresh is out. */
export const RECOVERY_PATIENCE_MS = 10_000;

let refreshesOut = 0;
/** The refresh out now has been out longer than the wait. */
let overdue = false;
let patience: ReturnType<typeof setTimeout> | null = null;
const listeners = new Set<() => void>();

function stopWaiting() {
  if (patience !== null) clearTimeout(patience);
  patience = null;
}

/** Marks one refresh as out; what it returns marks it answered, once. */
export function tokenRecoveryStarted(): () => void {
  refreshesOut += 1;
  // The wait is the first one's: a refusal that joins a slow refresh starts no new one.
  if (refreshesOut === 1) {
    overdue = false;
    stopWaiting();
    patience = setTimeout(() => {
      patience = null;
      overdue = true;
      notify();
    }, RECOVERY_PATIENCE_MS);
  }
  notify();
  let ended = false;
  return () => {
    if (ended) return;
    ended = true;
    refreshesOut = Math.max(0, refreshesOut - 1);
    if (refreshesOut === 0) {
      overdue = false;
      stopWaiting();
    }
    notify();
  };
}

/** For tests: a refresh one test left unanswered isn't out in the next. */
export function resetTokenRecoverySignal(): void {
  refreshesOut = 0;
  overdue = false;
  stopWaiting();
  notify();
}

function notify() {
  for (const listener of [...listeners]) listener();
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

/** Whether a refused read's refresh is out now, and hasn't been for too long. */
export function useRecoveringToken(): boolean {
  return useSyncExternalStore(subscribe, () => refreshesOut > 0 && !overdue);
}
