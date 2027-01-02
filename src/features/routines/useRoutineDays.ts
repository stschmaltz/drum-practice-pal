/**
 * The days routines have been practised on, read and written. A queued write
 * (docs/agents/offline.md): kept in the outbox from before it is sent until the server has
 * answered, and safe to send twice. It goes beside the session it came from, never with
 * it, so nothing that happens to it can hold up or lose the practice.
 */
import { useState } from 'react';
import {
  skipToken,
  useMutationState,
  useQuery,
  useQueryClient,
  type QueryClient,
} from '@tanstack/react-query';
import type { QueuedRoutineDay } from '@/features/offline/offlineDb';
import {
  keepOutboxEntry,
  putOutboxEntry,
  settleHold,
  type OutboxHold,
} from '@/features/offline/outbox';
import { useGaveUpWaiting } from '@/features/song/useGaveUpWaiting';
import { useToday } from '@/features/stats/useToday';
import { useSignedInUser } from '@/lib/auth';
import { queuedWriteRetry, useOnline } from '@/lib/network';
import { sendRefreshingToken } from '@/lib/tokenRefresh';
import {
  playedLast,
  playedRoutines,
  routineDayKey,
  type Played,
  type RoutineDay,
  type SavedRoutineDay,
} from './routineDays';
import { fetchRoutineDays, saveRoutineDay } from './routinesApi';
import { routineKeys } from './savedRoutine';

const dayEntry = (userId: string, { routineId, day }: RoutineDay): QueuedRoutineDay => ({
  kind: 'routineDay',
  id: routineDayKey({ routineId, day }),
  userId,
  queuedAt: Date.now(),
  routineId,
  day,
});

const isSameDay = (a: RoutineDay) => (b: RoutineDay) => routineDayKey(a) === routineDayKey(b);

function routineDayOptions(queryClient: QueryClient, userId: string, signedInAt: number) {
  const mutationKey = routineKeys.dayWrites(userId);
  const queryKey = routineKeys.days(userId);
  return {
    mutationKey,
    mutationFn: (played: RoutineDay) => sendRefreshingToken(() => saveRoutineDay(userId, played)),
    ...queuedWriteRetry,
    onMutate: async (played: RoutineDay): Promise<OutboxHold> => {
      const queued = putOutboxEntry(dayEntry(userId, played), signedInAt);
      await queued.stored;
      return queued;
    },
    onSuccess: async (kept: boolean, played: RoutineDay) => {
      if (!kept) return;
      // A read already on its way is from before this day.
      await queryClient.cancelQueries({ queryKey });
      // One day is not the history: with that never read, it is kept by itself, and the
      // list can say "Played today" without claiming a count.
      const key = queryClient.getQueryData(queryKey) ? queryKey : routineKeys.daysSent(userId);
      queryClient.setQueryData<SavedRoutineDay[]>(key, (days = []) =>
        days.some(isSameDay(played))
          ? days
          : [...days, { ...played, since: new Date().toISOString() }],
      );
    },
    // Answered either way, or nobody was signed in to send it (`settleHold`).
    onSettled: (
      _kept: boolean | undefined,
      error: Error | null,
      _played: RoutineDay,
      queued: OutboxHold | undefined,
    ) => {
      if (queued) void settleHold(queued, error);
      // 1 is this one, still counted as pending here.
      if (queryClient.isMutating({ mutationKey }) <= 1)
        void queryClient.invalidateQueries({ queryKey });
    },
  };
}

/** Sends a day, from this page or left by an earlier one. Resolves however it went. */
export function sendRoutineDay(
  queryClient: QueryClient,
  userId: string,
  played: RoutineDay,
  signedInAt: number,
): Promise<void> {
  return queryClient
    .getMutationCache()
    .build(queryClient, routineDayOptions(queryClient, userId, signedInAt))
    .execute(played)
    .then(
      () => {},
      () => {},
    );
}

/** A session of a routine has been logged: its day goes too, once, however many there are. */
export function routineDayPractised(
  queryClient: QueryClient,
  userId: string,
  played: RoutineDay,
  signedInAt: number,
): void {
  const same = isSameDay(played);
  const known = [routineKeys.days(userId), routineKeys.daysSent(userId)].flatMap(
    (key) => queryClient.getQueryData<SavedRoutineDay[] | null>(key) ?? [],
  );
  const onItsWay = queryClient
    .getMutationCache()
    .findAll({ mutationKey: routineKeys.dayWrites(userId), status: 'pending' })
    .some(({ state }) => same(state.variables as RoutineDay));
  if (known.some(same) || onItsWay) return;
  void sendRoutineDay(queryClient, userId, played, signedInAt);
}

/** For a session that ended after its user was signed out: kept for their next sign-in. */
export function keepRoutineDayForNextSignIn(userId: string, played: RoutineDay): Promise<void> {
  return keepOutboxEntry(dayEntry(userId, played));
}

interface Plan {
  id: string;
}

/**
 * What each routine has been played, and the one that comes first. `checking` until the days
 * have been read afresh, or have had their time. Once the routines have been too
 * (`checkingPlans`), the order is held for as long as the list is open, so no late answer
 * moves a routine from under a finger. Only a day practised here, or midnight, chooses
 * again. The counts themselves are never held.
 *
 * A failed read shows what the device holds, or no counts. It says nothing: they are no
 * part of playing a routine.
 */
export function usePlayedRoutines<T extends Plan>(
  plans: readonly T[],
  unfinishedId: string | null,
  checkingPlans = false,
): { played: ReadonlyMap<string, Played>; first: T | null; checking: boolean; loading: boolean } {
  const { id } = useSignedInUser();
  const queryClient = useQueryClient();
  const now = useToday();
  const online = useOnline();
  const query = useQuery({
    queryKey: routineKeys.days(id),
    queryFn: () => fetchRoutineDays(id),
    staleTime: 0,
  });
  const waiting = useMutationState(
    {
      filters: { mutationKey: routineKeys.dayWrites(id), status: 'pending' },
      select: ({ state }) => state.variables as RoutineDay,
    },
    queryClient,
  );
  const sent = useQuery<SavedRoutineDay[]>({
    queryKey: routineKeys.daysSent(id),
    queryFn: skipToken,
  }).data;
  // Practised here, whether or not the history read has them yet.
  const ours = [...(sent ?? []), ...waiting];
  const played = playedRoutines(query.data, ours, now);

  const reading = online && query.isFetching;
  const gaveUp = useGaveUpWaiting(reading ? id : null);
  const checking = reading && !gaveUp;

  const today = now.toDateString();
  const here = ours.map(routineDayKey);
  const [held, hold] = useState<{ id: string | null; here: string[]; today: string } | null>(null);
  const holds =
    held !== null &&
    held.today === today &&
    here.every((key) => held.here.includes(key)) &&
    // Deleted, or its only day was refused: there is nothing left to put first.
    (held.id === null || (played.has(held.id) && plans.some((plan) => plan.id === held.id)));
  const first = holds
    ? (plans.find((plan) => plan.id === held.id) ?? null)
    : playedLast(plans, played, unfinishedId);
  // The days can come before the routines they are of.
  const known = plans.length > 0 && !checkingPlans;
  if (known && !checking && !holds) hold({ id: first?.id ?? null, here, today });
  return {
    played,
    first,
    checking: checking && !held,
    loading: checking && !held && query.data === undefined,
  };
}
