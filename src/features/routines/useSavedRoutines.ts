import { useIsMutating, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useSignedInUser } from '@/lib/auth';
import { isOnline } from '@/lib/network';
import { clearPosition } from './routinePosition';
import {
  routineKeys,
  type RoutineIdentity,
  type RoutineWrite,
  type SavedRoutine,
} from './savedRoutine';
import { deleteRoutine, fetchRoutines, saveRoutine } from './routinesApi';

type Edit = { kind: 'delete'; plan: RoutineIdentity } | { kind: 'save'; plan: RoutineWrite };

export function useSavedRoutines(enabled: boolean) {
  const { id } = useSignedInUser();
  const client = useQueryClient();
  const queryKey = routineKeys.list(id);
  const mutationKey = routineKeys.writes(id);
  const busy = useIsMutating({ mutationKey }) > 0;
  const query = useQuery({ queryKey, queryFn: () => fetchRoutines(id), enabled, staleTime: 0 });
  const write = useMutation({
    mutationKey,
    networkMode: 'always',
    mutationFn: async (edit: Edit) => {
      if (!isOnline()) throw new Error('Offline');
      if (edit.kind === 'save') return saveRoutine(id, edit.plan);
      await deleteRoutine(id, edit.plan);
      return null;
    },
    onSuccess: async (saved, edit) => {
      if (!saved) clearPosition(id, edit.plan.id);
      await client.cancelQueries({ queryKey });
      client.setQueryData<SavedRoutine[] | null>(queryKey, (plans) => {
        if (!plans) return plans;
        const previous = plans.find((p) => p.id === edit.plan.id);
        if (saved && previous && previous.revision > saved.revision) return plans;
        const rest = plans.filter((p) => p.id !== edit.plan.id);
        return saved ? [...rest, saved] : rest;
      });
    },
    onSettled: () => {
      if (client.isMutating({ mutationKey }) === 1) void client.invalidateQueries({ queryKey });
    },
  });
  return { query, write, busy: busy || write.isPending };
}
