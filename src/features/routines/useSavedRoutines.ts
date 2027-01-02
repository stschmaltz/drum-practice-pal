import {
  useIsMutating,
  useMutation,
  useMutationState,
  useQuery,
  useQueryClient,
} from '@tanstack/react-query';
import { useSignedInUser } from '@/lib/auth';
import { isOnline } from '@/lib/network';
import { clearPosition } from './routinePosition';
import {
  routineKeys,
  type RoutineIdentity,
  type RoutineWrite,
  type SavedRoutine,
} from './savedRoutine';
import {
  deleteRoutine,
  fetchRoutines,
  isConflict,
  isDrillRefused,
  isTargetGone,
  saveRoutine,
} from './routinesApi';

type Edit = { kind: 'delete'; plan: RoutineIdentity } | { kind: 'save'; plan: RoutineWrite };

/** The one write of a routine, for the library and for a change made while playing. */
export function useRoutineWrite() {
  const { id } = useSignedInUser();
  const client = useQueryClient();
  const queryKey = routineKeys.list(id);
  const mutationKey = routineKeys.writes(id);
  function dismissFailure(planId: string) {
    const cache = client.getMutationCache();
    for (const failed of cache.findAll({ mutationKey, status: 'error' })) {
      if ((failed.state.variables as Edit).plan.id === planId) cache.remove(failed);
    }
  }
  const write = useMutation({
    mutationKey,
    networkMode: 'always',
    onMutate: ({ plan }: Edit) => dismissFailure(plan.id),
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
  return { write, dismissFailure };
}

export function useSavedRoutines(enabled: boolean) {
  const { id } = useSignedInUser();
  const queryKey = routineKeys.list(id);
  const mutationKey = routineKeys.writes(id);
  const { write, dismissFailure } = useRoutineWrite();
  const busy = useIsMutating({ mutationKey }) > 0;
  // A route change detaches the form's callbacks. Keep each failed outcome
  // available to the owner until dismissal or a new attempt on that routine.
  const failures = useMutationState({
    filters: { mutationKey, status: 'error' },
    select: ({ state }) => {
      const edit = state.variables as Edit;
      const { kind, plan } = edit;
      const { error } = state;
      return {
        kind,
        id: plan.id,
        name: plan.name,
        conflict: isConflict(error),
        targetGone: isTargetGone(error),
        drillRefused: edit.kind === 'save' && isDrillRefused(error, edit.plan.steps),
      };
    },
  });
  const query = useQuery({ queryKey, queryFn: () => fetchRoutines(id), enabled, staleTime: 0 });
  return { query, write, failures, dismissFailure, busy: busy || write.isPending };
}
