import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useSignedInUser } from '@/lib/auth';
import { fetchSettings, updateSettings } from './settingsApi';
import { weekStartFrom } from '@/lib/weekStart';
import type { Settings } from './settingsForm';

/** Keyed by user id, so switching accounts never shows the previous user's cache. */
export const settingsKeys = {
  all: ['settings'] as const,
  forUser: (userId: string) => [...settingsKeys.all, userId] as const,
  /** The settings save, so the sign-out gate can see it pending (unsentWrites.ts). */
  writes: (userId: string) => [...settingsKeys.forUser(userId), 'write'] as const,
};

/**
 * A row cached by a build from before `week_starts_on` has no such field
 * (the persisted cache outlives an update): it reads as Monday, the column's
 * default, until the refetch a restored cache always gets has landed. At
 * module level, so its identity is stable and the query keeps one result.
 */
const withWeekStart = (row: Settings): Settings => ({
  ...row,
  week_starts_on: weekStartFrom(row.week_starts_on),
});

export function useSettings() {
  const user = useSignedInUser();
  return useQuery({
    queryKey: settingsKeys.forUser(user.id),
    queryFn: () => fetchSettings(user.id),
    select: withWeekStart,
  });
}

/**
 * Optimistic: the cache shows the new values at once, rolls back if the write
 * fails, and is refetched either way so it ends up matching the DB.
 */
export function useUpdateSettings() {
  const user = useSignedInUser();
  const queryClient = useQueryClient();
  const queryKey = settingsKeys.forUser(user.id);

  return useMutation({
    mutationKey: settingsKeys.writes(user.id),
    // Online only (Save is off offline), so a dropped connection fails it rather than pausing it.
    networkMode: 'always',
    mutationFn: (changes: Partial<Settings>) => updateSettings(user.id, changes),
    onMutate: async (changes) => {
      // A refetch landing after this would overwrite the optimistic value.
      await queryClient.cancelQueries({ queryKey });
      const previous = queryClient.getQueryData<Settings>(queryKey);
      if (previous) queryClient.setQueryData<Settings>(queryKey, { ...previous, ...changes });
      return { previous };
    },
    onError: (_error, _changes, context) => {
      if (context?.previous) queryClient.setQueryData(queryKey, context.previous);
    },
    onSuccess: (saved) => queryClient.setQueryData(queryKey, saved),
    onSettled: () => queryClient.invalidateQueries({ queryKey }),
  });
}
