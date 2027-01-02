/**
 * Whether the user has writes the server hasn't answered yet: loop edits and
 * creates and deletes (one mutation key), practice session logs, those sent
 * with `keepalive` from a hidden page included (keepaliveSends.ts), song
 * uploads, edits and deletes, a settings save, a save of a song's links or of a list, a
 * "recording opened" time (Unit 14), a day a routine was played, and every entry in the outbox,
 * which is shared by the user's tabs on this device. Signing out empties the
 * device, the outbox with it, and ends this tab's session mid-request, so it
 * waits until these have gone (SignOutButton). Paused offline or retrying a
 * dropped request, a write is still pending, so this covers both.
 *
 * The outbox is what sees another tab's queued writes (this tab's mutation
 * cache knows only its own) and entries an earlier page left before the
 * replay has sent them. It is read asynchronously, so the press asks
 * `hasUnsentWritesAnywhere`.
 *
 * Where the writes never arrive (a connection that reports online and answers
 * nothing), "Sign out anyway" says what is waiting before it throws it away:
 * `useUnsentSummary`.
 */
import { useEffect, useState, useSyncExternalStore } from 'react';
import { useIsMutating, type QueryClient } from '@tanstack/react-query';
import { practiceKeys } from '@/features/freePractice/freePractices';
import { songKeys } from '@/features/library/useSongs';
import { listKeys } from '@/features/lists/listKeys';
import { loopKeys } from '@/features/loops/loopKeys';
import { outsideKeys } from '@/features/outside/outsideKeys';
import { keepaliveSendsPending, subscribeKeepaliveSends } from '@/features/practice/keepaliveSends';
import { sessionKeys } from '@/features/practice/sessionKeys';
import { songLinkKeys } from '@/features/recordings/songLinkKeys';
import { routineKeys } from '@/features/routines/savedRoutine';
import { settingsKeys } from '@/features/settings/useSettings';
import type { OutboxEntry } from './offlineDb';
import { hasOutboxEntries, watchOutbox, watchOutboxEntries } from './outbox';
import { countUnsent, unsentLines } from './unsentSummary';

const unsentFilters = (userId: string) => [
  { mutationKey: loopKeys.writes(userId) },
  { mutationKey: sessionKeys.logs(userId) },
  { mutationKey: songKeys.writes(userId) },
  { mutationKey: settingsKeys.writes(userId) },
  { mutationKey: practiceKeys.writes(userId) },
  { mutationKey: routineKeys.writes(userId) },
  { mutationKey: routineKeys.dayWrites(userId) },
  { mutationKey: songLinkKeys.writes(userId) },
  { mutationKey: songKeys.plays(userId) },
  { mutationKey: outsideKeys.writes(userId) },
  { mutationKey: listKeys.writes(userId) },
];

/** Whether a mutation's key is one of the user's writes above (TanStack's prefix match). */
function isUnsentWriteKey(key: readonly unknown[] | undefined, userId: string): boolean {
  if (!key) return false;
  return unsentFilters(userId).some(
    ({ mutationKey }) =>
      mutationKey.length <= key.length && mutationKey.every((part, index) => key[index] === part),
  );
}

/** At the press: asked of the mutation cache, not taken from the last render. */
export function hasUnsentWrites(queryClient: QueryClient, userId: string): boolean {
  return (
    keepaliveSendsPending(userId) > 0 ||
    unsentFilters(userId).some((filters) => queryClient.isMutating(filters) > 0)
  );
}

/**
 * At the press, the outbox too. Async, so a caller that acts on the answer
 * asks `hasUnsentWrites` again once it is in: a write may have started meanwhile.
 */
export async function hasUnsentWritesAnywhere(
  queryClient: QueryClient,
  userId: string,
): Promise<boolean> {
  return hasUnsentWrites(queryClient, userId) || (await hasOutboxEntries(userId));
}

/** `hasUnsentWritesAnywhere` for React, for the control's `disabled` and its note. */
export function useHasUnsentWrites(userId: string): boolean {
  // One count over every kind `unsentFilters` lists, so a new kind there is counted here too.
  const pendingWrites = useIsMutating({
    predicate: (mutation) => isUnsentWriteKey(mutation.options.mutationKey, userId),
  });
  const keepalives = useSyncExternalStore(subscribeKeepaliveSends, () =>
    keepaliveSendsPending(userId),
  );
  const outbox = useOutboxHasEntries(userId);
  return pendingWrites + keepalives > 0 || outbox;
}

function useOutboxHasEntries(userId: string): boolean {
  const [hasEntries, setHasEntries] = useState<{ userId: string; value: boolean } | null>(null);
  useEffect(
    () => watchOutboxEntries(userId, (value) => setHasEntries({ userId, value })),
    [userId],
  );
  // Another user's answer, from before a switch of account, says nothing about this one.
  return hasEntries?.userId === userId && hasEntries.value;
}

/**
 * The writes above that have no outbox entry to count: sent at once and never
 * queued (an upload, a song edit or delete, a settings save, a save of a
 * song's recordings, practice added by hand or deleted).
 */
const unqueuedFilters = (userId: string) => [
  { mutationKey: songKeys.writes(userId) },
  { mutationKey: settingsKeys.writes(userId) },
  { mutationKey: practiceKeys.writes(userId) },
  { mutationKey: routineKeys.writes(userId) },
  { mutationKey: songLinkKeys.writes(userId) },
  { mutationKey: outsideKeys.writes(userId) },
  { mutationKey: listKeys.writes(userId) },
];

function isUnqueuedWriteKey(key: readonly unknown[] | undefined, userId: string): boolean {
  if (!key) return false;
  return unqueuedFilters(userId).some(
    ({ mutationKey }) =>
      mutationKey.length <= key.length && mutationKey.every((part, index) => key[index] === part),
  );
}

export interface UnsentSummary {
  /** One line per kind of thing waiting (unsentSummary.ts). */
  lines: string[];
  /**
   * The outbox rows the lines were counted from, which is what "Sign out and
   * lose them" may delete; null when the outbox hasn't been or couldn't be
   * read, and the lines say so without a count.
   */
  listed: string[] | null;
}

/**
 * What the user has waiting, kept up to date while it is on show. Only asked
 * while `useHasUnsentWrites` is true.
 */
export function useUnsentSummary(userId: string): UnsentSummary {
  const [read, setRead] = useState<{ userId: string; entries: OutboxEntry[] | null } | null>(null);
  useEffect(() => watchOutbox(userId, (entries) => setRead({ userId, entries })), [userId]);
  const savesInProgress =
    useIsMutating({
      predicate: (mutation) => isUnqueuedWriteKey(mutation.options.mutationKey, userId),
    }) > 0;
  // Not read yet, or another user's answer: nothing to count from.
  const entries = read?.userId === userId ? read.entries : null;
  return {
    lines: unsentLines(entries === null ? null : countUnsent(entries), savesInProgress),
    listed: entries === null ? null : entries.map((entry) => entry.id),
  };
}
