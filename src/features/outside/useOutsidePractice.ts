import { useMutation, useQueryClient, type QueryClient } from '@tanstack/react-query';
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
    mutationKey: outsideKeys.writes(user.id),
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
