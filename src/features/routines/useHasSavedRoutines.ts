import { useQuery } from '@tanstack/react-query';
import { useSignedInUser } from '@/lib/auth';
import { fetchRoutines } from './routinesApi';
import { routineKeys } from './savedRoutine';

/**
 * Whether the account has a routine to start, for the Songs page: false until
 * that is known, and when it can't be read. It is the library's own list, so a
 * device that has opened Songs also holds the plans to play offline.
 */
export function useHasSavedRoutines(): boolean {
  const { id } = useSignedInUser();
  const routines = useQuery({ queryKey: routineKeys.list(id), queryFn: () => fetchRoutines(id) });
  return !!routines.data?.length;
}
