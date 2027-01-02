import {
  skipToken,
  useMutation,
  useQuery,
  useQueryClient,
  type QueryClient,
} from '@tanstack/react-query';
import { practiceKeys } from '@/features/freePractice/freePractices';
import type { Song } from '@/features/library/songForm';
import { songKeys } from '@/features/library/useSongs';
import { loopKeys } from '@/features/loops/loopKeys';
import type { OutboxEntry } from '@/features/offline/offlineDb';
import {
  keepOutboxEntry,
  putOutboxEntry,
  settleHold,
  type OutboxHold,
} from '@/features/offline/outbox';
import { useSignedInAt } from '@/features/offline/useSignedInAt';
import { useSignedInUser } from '@/lib/auth';
import { queuedWriteRetry } from '@/lib/network';
import { isMissingColumn } from '@/lib/postgresCodes';
import { sendRefreshingToken } from '@/lib/tokenRefresh';
import { sessionKeys } from './sessionKeys';
import {
  fetchAllSessions,
  fetchLoopSessions,
  logSession,
  type LogSessionResult,
} from './sessionsApi';
import { freeSessionFromRecord } from './freeSessions';
import { sessionFromRecord, type PracticeSession } from './sessions';
import {
  isFreeSessionRecord,
  isSongSessionRecord,
  type SessionRecord,
  type TrackedRecord,
} from './sessionTracker';
import { songSessionFromRecord, type AnySession } from './songSessions';

/** One loop's practice history, newest first. */
export function useLoopSessions(loopId: string) {
  const user = useSignedInUser();
  return useQuery({
    queryKey: sessionKeys.forLoop(user.id, loopId),
    queryFn: () => fetchLoopSessions(user.id, loopId),
  });
}

/**
 * Every session of the user, loops', whole songs' and free practice's, oldest
 * first: the streak, the Stats page, the badges, and where the Free practice
 * page starts from.
 */
export function useAllSessions() {
  const user = useSignedInUser();
  return useQuery({
    queryKey: sessionKeys.every(user.id),
    queryFn: (context) =>
      fetchAllSessions(user.id, (ready) => {
        if (!context.signal.aborted)
          context.client.setQueryData(sessionKeys.grooves(user.id), ready);
      }),
  });
}

// Even an empty history proves the server accepts the column. Persist that
// fact beside the history so an offline start needs no separate schema probe.
export function useGroovesReady(): boolean | undefined {
  const user = useSignedInUser();
  return useQuery<boolean>({
    queryKey: sessionKeys.grooves(user.id),
    queryFn: skipToken,
  }).data;
}

/**
 * Brings the caches in line with a session that is now in the database,
 * however it got there (the mutation below, or the tracker's keepalive
 * request). A loop's session joins its loop's history if that is cached, and
 * any session joins the list of every session. The server alone knows what
 * else moved: the loop's last_practiced_at or the song's last_played_at, and
 * with them the order of the Songs list's "recently practised". A free
 * session (Unit 23) moves no loop and no song, so it only joins the list.
 */
export function sessionLogged(
  queryClient: QueryClient,
  userId: string,
  record: TrackedRecord,
  result: LogSessionResult = 'logged',
) {
  // The streak and the totals count it at once, as the song overview's practice summary does.
  const everyKey = sessionKeys.every(userId);
  // A remote delete clears the session reference but still invalidates the named list.
  const logged = loggedSession(queryClient, userId, loggedRecord(record, result));
  queryClient.setQueryData<AnySession[]>(everyKey, (sessions) =>
    sessions && !sessions.some((session) => session.id === record.id)
      ? [...sessions, logged]
      : sessions,
  );
  void queryClient.invalidateQueries({ queryKey: everyKey });
  if (isFreeSessionRecord(record)) {
    if (record.practiceId)
      void queryClient.invalidateQueries({ queryKey: practiceKeys.list(userId) });
    return;
  }
  if (!isSongSessionRecord(record)) loopSessionLogged(queryClient, userId, record);
  refreshSongsWhenIdle(queryClient, userId);
}

/** The row a just-logged record will read back as, by its kind. */
function loggedSession(
  queryClient: QueryClient,
  userId: string,
  record: TrackedRecord,
): AnySession {
  if (isFreeSessionRecord(record)) return freeSessionFromRecord(record);
  return isSongSessionRecord(record)
    ? songSessionFromRecord(record, cachedSongTitle(queryClient, userId, record.songId))
    : sessionFromRecord(record);
}

/** The song's name from its row, cached by the screen it was played on; null if it isn't. */
function cachedSongTitle(queryClient: QueryClient, userId: string, songId: string): string | null {
  return queryClient.getQueryData<Song | null>(songKeys.detail(userId, songId))?.title ?? null;
}

/** A loop's session also joins its history, and moves its loop in the lists. */
function loopSessionLogged(queryClient: QueryClient, userId: string, record: SessionRecord) {
  const historyKey = sessionKeys.forLoop(userId, record.loopId);
  queryClient.setQueryData<PracticeSession[]>(historyKey, (sessions) =>
    sessions && !sessions.some((session) => session.id === record.id)
      ? [sessionFromRecord(record), ...sessions]
      : sessions,
  );
  void queryClient.invalidateQueries({ queryKey: historyKey });
  refetchLoopsWhenIdle(queryClient, userId);
}

// The Songs list's "recently practised" order moved with the session. Left to a song write
// or a "recording opened" write still pending, which reads the list once it settles.
function refreshSongsWhenIdle(queryClient: QueryClient, userId: string) {
  const pending =
    queryClient.isMutating({ mutationKey: songKeys.writes(userId) }) +
    queryClient.isMutating({ mutationKey: songKeys.plays(userId) });
  if (pending === 0) {
    void queryClient.invalidateQueries({ queryKey: songKeys.forUser(userId) });
  }
}

/**
 * A session refused because its loop (or its song) is gone, deleted on
 * another device: nothing to log, but the lists still show it, and the song
 * page would go on looping it. Read them again. Free practice has nothing
 * that could be gone, and nothing to read again.
 */
export function sessionTargetGone(queryClient: QueryClient, userId: string, record: TrackedRecord) {
  if (isFreeSessionRecord(record)) return;
  if (isSongSessionRecord(record)) refreshSongsWhenIdle(queryClient, userId);
  else refetchLoopsWhenIdle(queryClient, userId);
}

// A refetch while a write is pending would put the old row over its optimistic
// value; that write refetches when it settles (invalidateWhenIdle), so leave it to it.
function refetchLoopsWhenIdle(queryClient: QueryClient, userId: string) {
  if (queryClient.isMutating({ mutationKey: loopKeys.writes(userId) }) === 0) {
    void queryClient.invalidateQueries({ queryKey: loopKeys.forUser(userId) });
  }
}

/**
 * Keeps a session on this device until the server has it (outbox.ts), so
 * practice done offline, or on a page closed before its log got through, is
 * logged at the next start. Called before every send, whichever way it goes;
 * the caller releases the hold it gets once that send has its answer.
 * `signedInAt`: the sign-in the session was practised under (outbox.ts).
 */
export function queueSession(
  userId: string,
  record: TrackedRecord,
  signedInAt: number,
): OutboxHold {
  return putOutboxEntry(sessionEntry(userId, record), signedInAt);
}

/**
 * Keeps a session on this device without sending it: for one that ended after
 * `userId` was signed out of the device (the server ended the session
 * mid-loop). It waits in the outbox under that user and is logged by the
 * replay when they sign in here again; sent now it could only go as nobody.
 */
export function keepSessionForNextSignIn(userId: string, record: TrackedRecord): Promise<void> {
  return keepOutboxEntry(sessionEntry(userId, record));
}

function sessionEntry(userId: string, record: TrackedRecord): OutboxEntry {
  return { kind: 'session', id: record.id, userId, queuedAt: Date.now(), record };
}

export function loggedRecord(record: TrackedRecord, result: LogSessionResult): TrackedRecord {
  if (result !== 'loggedUnnamed' || !isFreeSessionRecord(record)) return record;
  const saved = { ...record };
  delete saved.practiceId;
  return saved;
}

/**
 * One definition of the write, for the hook, for a send after the screen has
 * gone and for the replay of sessions an earlier page left unsent. Offline it
 * waits (TanStack Query pauses it) and goes when the connection is back; a
 * request the connection dropped is tried again, so only the server's refusal
 * fails it.
 */
function logSessionOptions(queryClient: QueryClient, userId: string, signedInAt: number) {
  return {
    mutationKey: sessionKeys.logs(userId),
    mutationFn: (record: TrackedRecord) => sendRefreshingToken(() => logSession(userId, record)),
    onMutate: async (record: TrackedRecord): Promise<OutboxHold> => {
      const queued = queueSession(userId, record, signedInAt);
      await queued.stored;
      return queued;
    },
    ...queuedWriteRetry,
    // A queued named or backed write can meet the old schema while a release propagates.
    retry: (count: number, error: Error) =>
      queuedWriteRetry.retry(count, error) || isMissingColumn(error),
    onSuccess: (result: LogSessionResult, record: TrackedRecord) => {
      if (result !== 'loopGone') sessionLogged(queryClient, userId, record, result);
      else sessionTargetGone(queryClient, userId, record);
    },
    // Answered either way: logged, its loop gone, or refused (it would be refused again).
    // Not answered at all with nobody signed in to send it: then the row stays (`settleHold`).
    // Only this send's hold: another send of the same session (a second "Try again") may
    // still be on its way, and the row is its copy too.
    onSettled: (
      _result: LogSessionResult | undefined,
      error: Error | null,
      _record: TrackedRecord,
      queued: OutboxHold | undefined,
    ) => queued && settleHold(queued, error),
  };
}

/**
 * Logs one tracked session. Not optimistic: nothing on screen waits for it.
 * Safe to send again with the same record (its id is the row's), which is how
 * a failed log is retried.
 */
export function useLogSession() {
  const user = useSignedInUser();
  const queryClient = useQueryClient();
  const signedInAt = useSignedInAt();
  return useMutation(logSessionOptions(queryClient, user.id, signedInAt));
}

/**
 * The same mutation, run from the cache with no component behind it: for the
 * session that ends as the song page unmounts, when the hook's own observer is
 * on its way out. Resolves to whether it went through; there is nobody left to
 * show a failure to, so it doesn't reject. `signedInAt` is the sign-in the
 * session was picked up under: the screen's, or the replay's read.
 */
export async function logSessionUnobserved(
  queryClient: QueryClient,
  userId: string,
  record: TrackedRecord,
  signedInAt: number,
): Promise<boolean> {
  const mutation = queryClient
    .getMutationCache()
    .build(queryClient, logSessionOptions(queryClient, userId, signedInAt));
  try {
    await mutation.execute(record);
    return true;
  } catch {
    return false;
  }
}
