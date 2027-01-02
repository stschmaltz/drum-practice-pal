import { useEffect, useState } from 'react';
import { useMutation, useMutationState, useQuery, useQueryClient } from '@tanstack/react-query';
import { watchOutbox } from '@/features/offline/outbox';
import { freeSessionFromRecord, type FreeSession } from '@/features/practice/freeSessions';
import { sessionKeys } from '@/features/practice/sessionKeys';
import type { AnySession } from '@/features/practice/songSessions';
import { useSignedInUser } from '@/lib/auth';
import { isOnline } from '@/lib/network';
import { practiceKeys, type FreePractice } from './freePractices';
import { createPractice, deletePractice, fetchPractices, renamePractice } from './freePracticesApi';

export function useFreePractices(enabled = true, { verify = false } = {}) {
  const { id } = useSignedInUser();
  return useQuery({
    queryKey: practiceKeys.list(id),
    queryFn: () => fetchPractices(id),
    enabled,
    ...(verify && { staleTime: 0 }),
  });
}

export function useQueuedPractices() {
  const { id } = useSignedInUser();
  const [saved, setSaved] = useState<{ owner: string; rows: FreeSession[] }>();
  useEffect(
    () =>
      watchOutbox(id, (entries) =>
        setSaved({
          owner: id,
          rows: (entries ?? []).flatMap((entry) =>
            entry.kind === 'session' && entry.record.kind === 'free'
              ? [freeSessionFromRecord(entry.record)]
              : [],
          ),
        }),
      ),
    [id],
  );
  return saved?.owner === id ? saved.rows : [];
}

type Edit =
  { kind: 'create' | 'rename'; id: string; name: string } | { kind: 'delete'; id: string };
function usePracticeWrite() {
  const { id: userId } = useSignedInUser();
  const client = useQueryClient();
  const queryKey = practiceKeys.list(userId);
  const mutationKey = practiceKeys.writes(userId);
  return useMutation({
    mutationKey,
    networkMode: 'always',
    mutationFn: async (edit: Edit) => {
      if (!isOnline()) throw new Error('Offline');
      if (edit.kind === 'delete') {
        await deletePractice(userId, edit.id);
        return null;
      }
      const write = edit.kind === 'create' ? createPractice : renamePractice;
      return write(userId, edit.id, edit.name);
    },
    onSuccess: async (row, edit) => {
      await client.cancelQueries({ queryKey });
      client.setQueryData<FreePractice[] | null>(
        queryKey,
        (list) =>
          list &&
          (row
            ? [row, ...list.filter((p) => p.id !== row.id)]
            : list.filter((p) => p.id !== edit.id)),
      );
      if (edit.kind === 'delete') {
        const every = sessionKeys.every(userId);
        await client.cancelQueries({ queryKey: every });
        client.setQueryData<AnySession[]>(every, (sessions) =>
          sessions?.map((s) =>
            s.kind === 'free' && s.practice_id === edit.id ? { ...s, practice_id: null } : s,
          ),
        );
        void client.invalidateQueries({ queryKey: every });
      }
    },
    onSettled: () => {
      if (client.isMutating({ mutationKey }) === 1) void client.invalidateQueries({ queryKey });
    },
  });
}

export function useEditPractice() {
  const { id: userId } = useSignedInUser();
  const client = useQueryClient();
  const mutationKey = practiceKeys.writes(userId);
  // Navigating away detaches the form's observer. The next picker still needs
  // to know the save is pending, and to show a refusal after it settles.
  const writes = useMutationState({
    filters: { mutationKey },
    select: ({ state }) => ({ status: state.status, error: state.error }),
  });
  const write = usePracticeWrite();
  return {
    mutate: write.mutate,
    isPending: write.isPending || writes.some((write) => write.status === 'pending'),
    /** What the latest write failed with, or null. */
    failure: writes.at(-1)?.error ?? null,
    reset() {
      write.reset();
      const cache = client.getMutationCache();
      for (const failed of cache.findAll({ mutationKey, status: 'error' })) cache.remove(failed);
    },
  };
}

/**
 * Names an exercise for a step of a routine. It answers with the one that has the name,
 * made now or already there. The step says a failure itself, so none is left behind for
 * the picker to show as its own.
 */
export function useNamePractice() {
  const { id: userId } = useSignedInUser();
  const client = useQueryClient();
  const { mutateAsync } = usePracticeWrite();
  return async function name(practice: { id: string; name: string }): Promise<FreePractice> {
    try {
      const row = await mutateAsync({ kind: 'create', ...practice });
      if (!row) throw new Error('No practice');
      return row;
    } catch (error) {
      const cache = client.getMutationCache();
      for (const failed of cache.findAll({
        mutationKey: practiceKeys.writes(userId),
        status: 'error',
      }))
        if ((failed.state.variables as Edit).id === practice.id) cache.remove(failed);
      throw error;
    }
  };
}
