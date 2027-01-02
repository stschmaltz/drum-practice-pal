/**
 * The days routines have been practised on, read and written. A queued write
 * (docs/agents/offline.md): kept in the outbox from before it is sent until the server has
 * answered, and safe to send twice. It goes beside the session it came from, never with
 * it, so nothing that happens to it can hold up or lose the practice.
 */
import { useState, useSyncExternalStore } from 'react';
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
  playedFirst,
  playedRoutines,
  routineDayKey,
  type Played,
  type RoutineDay,
  type SavedRoutineDay,
} from './routineDays';
import {
  lastPlayedOf,
  lastPlayedRaw,
  rememberLastPlayed,
  watchLastPlayed,
} from './routinePosition';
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
  rememberLastPlayed(userId, played);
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

/** What the list was last put in order by, kept for as long as it is open. */
interface Held {
  order: readonly string[];
  /** Those that say what they have been played. */
  lines: readonly string[];
  here: readonly string[];
  lastHere: string | null;
  today: string;
}

/**
 * The routines as they are listed, and what each has been played. `checking` until the days
 * have been read afresh, or have had their time. Once the routines have been too
 * (`checkingPlans`), the order and which of them have a line are held for as long as the
 * list is open, so that no late answer moves a button from under a finger. Only practice
 * here, or midnight, puts them in order again. A count already on show is never held.
 *
 * A failed read shows what the device holds, or no counts. It says nothing: they are no
 * part of playing a routine.
 */
export function usePlayedRoutines<T extends Plan>(
  plans: readonly T[],
  checkingPlans = false,
): {
  played: ReadonlyMap<string, Played>;
  order: T[];
  /** The one played last, which heads the list; null with none played. */
  first: T | null;
  checking: boolean;
  loading: boolean;
} {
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
  const lastHere = useSyncExternalStore(watchLastPlayed, lastPlayedRaw);
  // Practised here, whether or not the history read has them yet.
  const ours = [...(sent ?? []), ...waiting];
  const all = playedRoutines(query.data, ours, now);

  const reading = online && query.isFetching;
  const gaveUp = useGaveUpWaiting(reading ? id : null);
  const checking = reading && !gaveUp;

  const today = now.toDateString();
  const here = ours.map(routineDayKey);
  const [held, hold] = useState<Held | null>(null);
  const top = held?.order.find((planId) => plans.some((plan) => plan.id === planId));
  const holds =
    held !== null &&
    held.today === today &&
    held.lastHere === lastHere &&
    here.every((key) => held.here.includes(key)) &&
    // Its only day was refused: it has nothing to be on top for.
    (!top || !held.lines.includes(top) || all.has(top));

  const played = holds ? new Map([...all].filter(([key]) => held.lines.includes(key))) : all;
  const place = (plan: T) => {
    const index = held?.order.indexOf(plan.id) ?? -1;
    // Saved since: after the rest, as a new routine is.
    return index < 0 ? plans.length + (held?.order.length ?? 0) : index;
  };
  const order = holds
    ? [...plans].sort((a, b) => place(a) - place(b))
    : playedFirst(plans, all, lastPlayedOf(lastHere, id));
  // The days can come before the routines they are of.
  const known = plans.length > 0 && !checkingPlans;
  if (known && !checking && !holds)
    hold({ order: order.map((plan) => plan.id), lines: [...all.keys()], here, lastHere, today });
  const first = order[0];
  return {
    played,
    order,
    first: first && played.has(first.id) ? first : null,
    checking: checking && !held,
    loading: checking && !held && query.data === undefined,
  };
}
