/**
 * Song lists. Every write is online only (AGENTS.md, PWA and offline) and none
 * is optimistic: a form closes on the answer, which puts the cache right.
 */
import { useMutation, useQuery, useQueryClient, type QueryClient } from '@tanstack/react-query';
import { songKeys } from '@/features/library/useSongs';
import { useSignedInUser } from '@/lib/auth';
import { PG } from '@/lib/postgresCodes';
import { listKeys } from './listKeys';
import {
  applyListSave,
  applySongListsSave,
  type ListSave,
  type NamedList,
  type SongListsSave,
} from './listForm';
import { deleteList, fetchLists, saveList, saveSongLists } from './listsApi';

export function useLists() {
  const user = useSignedInUser();
  return useQuery({
    queryKey: listKeys.forUser(user.id),
    queryFn: () => fetchLists(user.id),
  });
}

/** A read already on its way is from before the write, so it goes first. */
async function changeLists(
  queryClient: QueryClient,
  userId: string,
  change: (lists: readonly NamedList[]) => NamedList[],
) {
  const queryKey = listKeys.forUser(userId);
  await queryClient.cancelQueries({ queryKey });
  queryClient.setQueryData<NamedList[]>(queryKey, (lists) => lists && change(lists));
}

/** What the three writes share; each says how it is sent and what it does to the cached lists. */
function useListWrite<T>(
  send: (userId: string, variables: T) => Promise<void>,
  change: (lists: readonly NamedList[], variables: T) => NamedList[],
) {
  const user = useSignedInUser();
  const queryClient = useQueryClient();
  return useMutation({
    mutationKey: listKeys.writes(user.id),
    networkMode: 'always',
    mutationFn: (variables: T) => send(user.id, variables),
    onSuccess: (_result, variables) =>
      changeLists(queryClient, user.id, (lists) => change(lists, variables)),
    onError: (error) => {
      // A song or list deleted on another device: read the songs again, so the form loses it too.
      if ((error as { code?: string }).code === PG.FOREIGN_KEY_VIOLATION) {
        void queryClient.invalidateQueries({ queryKey: songKeys.forUser(user.id) });
      }
    },
    // After a failure too: some of its steps may have got through. Not awaited, so the form
    // closes on the answer.
    onSettled: () => {
      void queryClient.invalidateQueries({ queryKey: listKeys.forUser(user.id) });
    },
  });
}

export const useSaveList = () => useListWrite<ListSave>(saveList, applyListSave);

export const useSaveSongLists = () =>
  useListWrite<SongListsSave>(saveSongLists, applySongListsSave);

export const useDeleteList = () =>
  useListWrite<string>(deleteList, (lists, listId) => lists.filter(({ id }) => id !== listId));
