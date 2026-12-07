import { useCallback } from 'react';
import {
  useMutation,
  useMutationState,
  useQueryClient,
  type QueryClient,
} from '@tanstack/react-query';
import { sessionKeys } from '@/features/practice/sessionKeys';
import type { AnySession } from '@/features/practice/songSessions';
import { useSignedInUser } from '@/lib/auth';
import { addOutsidePractice, deleteOutsidePractice } from './outsideApi';
import { outsideKeys } from './outsideKeys';
import { outsideSessionOf, type NewOutsidePractice } from './outsideForm';

/**
 * Practice added by hand (Unit 22). Both writes are online only (AGENTS.md,
 * PWA and offline): `networkMode: 'always'`, so offline a press fails at once
 * rather than waiting, and the controls are off with an `OfflineNote`. Neither
 * is optimistic. The entries live in the list of every session
 * (`sessionKeys.every`), which both writes put right on their answer, so the
 * totals move without waiting for a read, and stay right if that read fails.
 */

/**
 * Takes the entry into the cache of every session. A read of that list
 * already on its way is from before the write, so it is cancelled first; the
 * invalidation then reads it again.
 */
async function changeEverySession(
  queryClient: QueryClient,
  userId: string,
  change: (sessions: AnySession[]) => AnySession[],
) {
  const everyKey = sessionKeys.every(userId);
  await queryClient.cancelQueries({ queryKey: everyKey });
  queryClient.setQueryData<AnySession[]>(everyKey, (sessions) => sessions && change(sessions));
  void queryClient.invalidateQueries({ queryKey: everyKey });
}

/**
 * Adds an entry. The id is the form's (`randomUuid()` once per form), part of
 * the variables, so a save pressed again after a lost answer adds nothing
 * (`addOutsidePractice` reads the row back).
 */
export function useAddOutsidePractice() {
  const user = useSignedInUser();
  const queryClient = useQueryClient();
  return useMutation({
    mutationKey: outsideKeys.adds(user.id),
    networkMode: 'always',
    mutationFn: (entry: NewOutsidePractice) => addOutsidePractice(user.id, entry),
    onSuccess: (row) =>
      changeEverySession(queryClient, user.id, (sessions) =>
        sessions.some((session) => session.id === row.id)
          ? sessions
          : [...sessions, outsideSessionOf(row)],
      ),
  });
}

/** Deletes an entry, confirmed inline first. Every number goes back to what it was before it was added. */
export function useDeleteOutsidePractice() {
  const user = useSignedInUser();
  const queryClient = useQueryClient();
  return useMutation({
    mutationKey: outsideKeys.writes(user.id),
    networkMode: 'always',
    mutationFn: (entryId: string) => deleteOutsidePractice(user.id, entryId),
    onSuccess: (_result, entryId) =>
      changeEverySession(queryClient, user.id, (sessions) =>
        sessions.filter((session) => session.id !== entryId),
      ),
  });
}

/**
 * How the adds are going, read from the mutation cache rather than the form's
 * own `useMutation` (22 Review): the nav and Back can't be locked, so a save
 * can outlive its form, and its failure is then said by the page, as
 * `useSongLinkSaves` does for a song's recordings. `saving` while any add is
 * out; `error` while the latest one failed, until `forgetFailure`; `of(id)`
 * the same for the adds of one form's entry, which is how the form reads its
 * own save, so a form drawn again (the page going between empty and full,
 * Copilot on #59) still shows it locked or failed.
 */
export function useOutsideAdds() {
  const user = useSignedInUser();
  const queryClient = useQueryClient();
  // In the order they were sent.
  const adds = useMutationState({
    filters: { mutationKey: outsideKeys.adds(user.id) },
    select: (mutation) => ({
      status: mutation.state.status,
      error: mutation.state.error,
      id: (mutation.state.variables as NewOutsidePractice | undefined)?.id,
    }),
  });
  const latest = adds.at(-1);
  /** The latest add of one entry: pending, or its failure, or neither. */
  const of = (id: string) => {
    const mine = adds.filter((add) => add.id === id).at(-1);
    return {
      saving: mine?.status === 'pending',
      error: mine?.status === 'error' ? mine.error : null,
    };
  };
  /** The failure has been read (Dismiss, or Cancel on the form that showed it): said once more nowhere. */
  const forgetFailure = useCallback(() => {
    const cache = queryClient.getMutationCache();
    for (const mutation of cache.findAll({
      mutationKey: outsideKeys.adds(user.id),
      status: 'error',
    })) {
      cache.remove(mutation);
    }
  }, [queryClient, user.id]);
  return {
    saving: adds.some((add) => add.status === 'pending'),
    error: latest?.status === 'error' ? latest.error : null,
    of,
    forgetFailure,
  };
}
