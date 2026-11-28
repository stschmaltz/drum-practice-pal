/**
 * Whether a refresh asked for a refused read is out (tokenRecovery.ts), for
 * what draws a failed first load (`LoadErrorAlert`). While it is, the failure
 * on show is about to be read again with a new token, or the guard is about to
 * take the user to sign in: either way "Couldn't load… Try again" would be a
 * red alert asking for something the user needn't do, for as long as the
 * refresh's round trip. Import-free, so a component can read it without the
 * Supabase client coming along.
 */
import { useSyncExternalStore } from 'react';

let refreshesOut = 0;
const listeners = new Set<() => void>();

/** Marks one refresh as out; what it returns marks it answered, once. */
export function tokenRecoveryStarted(): () => void {
  refreshesOut += 1;
  notify();
  let ended = false;
  return () => {
    if (ended) return;
    ended = true;
    refreshesOut = Math.max(0, refreshesOut - 1);
    notify();
  };
}

/** For tests: a refresh one test left unanswered isn't out in the next. */
export function resetTokenRecoverySignal(): void {
  refreshesOut = 0;
  notify();
}

function notify() {
  for (const listener of [...listeners]) listener();
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

/** Whether a refused read's refresh is out now. */
export function useRecoveringToken(): boolean {
  return useSyncExternalStore(subscribe, () => refreshesOut > 0);
}
