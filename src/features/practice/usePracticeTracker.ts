import { useCallback, useEffect, useRef, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { offlineGeneration, stillCurrent } from '@/features/offline/offlineData';
import type { OutboxHold } from '@/features/offline/outbox';
import type { PlayerService, PlayerSnapshot } from '@/features/player/PlayerService';
import { routinePractised, type RoutineDay } from '@/features/routines/routineDays';
import {
  keepRoutineDayForNextSignIn,
  routineDayPractised,
} from '@/features/routines/useRoutineDays';
import { usePlannedStep, useRoutineVisit } from '@/features/routines/visit';
import { dayKeyOf } from '@/features/stats/days';
import { useAuth, useSignedInUser } from '@/lib/auth';
import { isOnline } from '@/lib/network';
import { randomUuid } from '@/lib/randomUuid';
import { sessionMinPlaySeconds } from './debugPractice';
import { freeSessionFromRecord } from './freeSessions';
import { startKeepaliveSend } from './keepaliveSends';
import { logSessionOnExit } from './sessionsApi';
import {
  countRepeat,
  type PracticeTarget,
  targetKey,
  sameTarget,
  observe,
  playedMsAt,
  proveSounding,
  recordOnExit,
  type TrackedRecord,
  type TrackerState,
} from './sessionTracker';
import { giveOut, NO_SHARES, ownedBy, ownersOf } from './sessionShares';
import { sittingProgress, tallySitting, type SittingProgress, type SittingTally } from './sittings';
import {
  trackerFeed,
  type FreePractice,
  type TrackerFeedInput,
  type WholeSong,
} from './trackerFeed';
import {
  keepSessionForNextSignIn,
  logSessionUnobserved,
  queueSession,
  sessionLogged,
  loggedRecord,
  sessionTargetGone,
  useLogSession,
} from './useSessions';

/**
 * How a session that ended gets sent. `mutation`: the hook's mutation, for a
 * screen that is staying. `unobserved`: the same mutation without the hook,
 * for a screen that is unmounting inside a living app. `keepalive`: a request
 * the browser finishes by itself, for a page that is hidden or going away.
 */
type SendVia = 'mutation' | 'unobserved' | 'keepalive';

interface Departure {
  /** The page is going away or the screen is unmounting: whatever is open ends here. */
  leaving: boolean;
  via: SendVia;
}

const STAYING: Departure = { leaving: false, via: 'mutation' };

/**
 * The Free practice page's feed (Unit 23): what its click is set to, and the
 * moment past which its sound no longer counts (`countsUntil`, the page's idle
 * stop: a click left running is paused there, and a timer that fires late, on
 * a laptop that slept, must not add the hours in between). Null for no limit.
 * `countsUntil` must keep its identity between renders.
 */
export interface FreePracticeFeed extends FreePractice {
  countsUntil?: () => number | null;
}

/**
 * Logs practice for a player screen: feeds what is being practised (the loop,
 * or on the play screen the whole song from the tab or a recording: Unit 21),
 * whether it sounds and its speed to the session tracker (sessionTracker.ts
 * has the rules, trackerFeed.ts the choice), and sends each session that ends.
 *
 * `wholeSong` is the play screen's: with no loop set its tab is the whole
 * song, and a recording on show is that source, timed from the video's own
 * `playing` (hidden page or not) at its rate. A loop's practice screen leaves
 * it out: "Show whole song" there is still the loop's time.
 *
 * `free` is the Free practice page's (Unit 23): its player's click is free
 * practice, timed with the page hidden too, under the click's BPM and meter.
 * Because nobody is watching then, its time counts only while the player
 * proves it sounds (a drill's too, Unit 33): every position the synth reports is handed to the tracker
 * (`proveSounding`), and a silence between two of them is a gap, so a laptop
 * that slept with the click on has not practised.
 *
 * - While the page is on show a session goes through the usual mutation.
 * - From a hidden page or `pagehide` it goes with `keepalive`, which the
 *   browser finishes after the page has gone. iOS often hides a page without
 *   ever firing `pagehide`, so both are listened to; whichever comes first
 *   ends the session and the other finds nothing left to send.
 * - Every session is put in the device's outbox before it is sent, so one
 *   that never got an answer (offline, a page closed mid-send) is sent again
 *   at the next start (useOutboxReplay). Offline the mutation waits for the
 *   connection (`waiting`) rather than failing, and a keepalive isn't tried.
 * - A send the server refused is kept (`unsaved`) for `retryUnsaved`. Sending
 *   a session again is safe: its id is the row's.
 * - A session that ends after the user has been signed out of the device (the
 *   server ended the session mid-loop, and the screen unmounts for it) is put
 *   in the outbox under the user it was practised by and not sent: the replay
 *   logs it when that user signs in here again (`signedOutSince`).
 *
 * A session played on a saved routine's step also says that routine was practised that day
 * (Unit 37b), in a write of its own, made after the session's and never waited for.
 *
 * It also keeps the sitting on the loop or source that is open (sittings.ts):
 * every session since it was opened, added up. `sitting()` reads it; nothing
 * is said when a session is logged (no Session complete: Shane, 2026-11-27).
 */
export function usePracticeTracker(
  player: PlayerService | null,
  snapshot: Pick<PlayerSnapshot, 'status' | 'speedRatio'>,
  activeLoopId: string | null,
  wholeSong: WholeSong | null = null,
  free: FreePracticeFeed | null = null,
) {
  const auth = useAuth();
  const user = useSignedInUser();
  const queryClient = useQueryClient();
  const { mutateAsync: logSession } = useLogSession();

  const tracker = useRef<TrackerState>(null);
  const confirmedMs = useRef(0);
  // A pedal can leave the requested loop and later return, even within one player.
  const playedByTarget = useRef(new Map<string, number>());
  const timerStartedAt = useRef(-Infinity);
  const [lastLogged, setLastLogged] = useState<TrackedRecord | null>(null);
  const [unsaved, setUnsaved] = useState<TrackedRecord[]>([]);
  // Sent through the mutation and not answered yet: offline, these are waiting for the connection.
  const [waiting, setWaiting] = useState<TrackedRecord[]>([]);
  // The sitting on the loop open now, less the session still open in `tracker`.
  const sittingTally = useRef<SittingTally | null>(null);

  // The routines the open session is practice from. Kept as it is played: End and Next take the
  // step off before the session they stopped is heard to end.
  const shares = useRef(NO_SHARES);
  const saved = useRoutineVisit()?.visit?.saved;
  const plannedStep = usePlannedStep();
  const routineOf = useRef<(target: PracticeTarget) => string | null>(() => null);
  useEffect(() => {
    routineOf.current = (target) => routinePractised(saved, plannedStep, target);
  }, [saved, plannedStep]);

  const { status, speedRatio } = snapshot;
  const userId = user.id;
  // What the page-level listeners read: they outlive the render that set them up.
  const latest = useRef<Omit<TrackerFeedInput, 'pageHidden'>>({
    loopId: activeLoopId,
    status,
    speedRatio,
    wholeSong,
    free,
  });
  // Read at each sync, not kept: the limit moves with every press on the page.
  const countsUntil = free?.countsUntil;
  const latestCountsUntil = useRef(countsUntil);
  useEffect(() => {
    latestCountsUntil.current = countsUntil;
  }, [countsUntil]);
  // Held here because `pagehide` can't wait for anything, the session included.
  const accessToken = useRef(auth.session?.access_token ?? null);
  useEffect(() => {
    accessToken.current = auth.session?.access_token ?? null;
  }, [auth.session]);
  // A keepalive's answer can arrive after the screen has gone (hidden, back, then another route).
  const screenGone = useRef(false);
  // The sign-in this screen opened under (offlineData.ts moves the generation on at every
  // sign-out, before the guard unmounts anything). `userId` above is that sign-in's user:
  // a closure's, so still theirs when the cleanup runs with nobody signed in.
  const signedInAt = useRef(offlineGeneration());
  /** Whether this device has been signed out since the screen opened: nothing may be sent then. */
  const signedOutSince = useCallback(() => !stillCurrent(signedInAt.current), []);

  /**
   * Through the mutation, for a page that is staying. `queued` is the hold of a caller
   * that put the session in the outbox itself: kept until this send has its answer (the
   * mutation takes a hold of its own a moment after it starts), then let go.
   */
  const sendNow = useCallback(
    (record: TrackedRecord, queued?: OutboxHold) => {
      setWaiting((records) => withRecord(records, record));
      // The promise, not mutate()'s callbacks: those only run for the latest call,
      // and two sessions can be on their way at once (a retry of several, say).
      logSession(record)
        .then(
          (result) => {
            setWaiting((records) => withoutRecord(records, record));
            setUnsaved((records) => withoutRecord(records, record));
            if (result !== 'loopGone') setLastLogged(loggedRecord(record, result));
          },
          () => {
            setWaiting((records) => withoutRecord(records, record));
            setUnsaved((records) => withRecord(records, record));
          },
        )
        .finally(() => void queued?.release());
    },
    [logSession],
  );

  /** With `keepalive`, for a page that is hidden or going away. */
  const sendOnExit = useCallback(
    (record: TrackedRecord, token: string, queued: OutboxHold) => {
      // Counted as on its way until its answer is dealt with (keepaliveSends.ts).
      const answered = startKeepaliveSend(userId);
      void logSessionOnExit(token, userId, record).then((result) => {
        try {
          // Only reached when the page lived on: a hidden tab that came back.
          if (result === 'failed') {
            // Signed out meanwhile: a fallback could only go out as nobody. The hold is
            // from before the sign-out, so letting go of it leaves the row for the replay.
            if (signedOutSince()) {
              void queued.release();
              return;
            }
            // The hook's own mutation observer went with the screen; see `unobserved`.
            // Either way the fallback takes over this send's hold on the outbox entry.
            if (screenGone.current) {
              void logSessionUnobserved(queryClient, userId, record, signedInAt.current).then(
                queued.release,
              );
            } else {
              sendNow(record, queued);
            }
            return;
          }
          void queued.release();
          if (result !== 'loopGone') {
            const saved = loggedRecord(record, result);
            sessionLogged(queryClient, userId, record, result);
            setLastLogged(saved);
          } else {
            sessionTargetGone(queryClient, userId, record);
          }
        } finally {
          // After the fallback has started: it is pending in the mutation cache from its
          // first synchronous step, so the record is never counted by neither.
          answered();
        }
      });
    },
    [queryClient, sendNow, signedOutSince, userId],
  );

  const send = useCallback(
    (record: TrackedRecord, via: SendVia) => {
      // The user was signed out before this session ended (the screen is unmounting for
      // it): kept under their id for their next sign-in, and sent by nobody until then.
      if (signedOutSince()) {
        void keepSessionForNextSignIn(userId, record);
        return;
      }
      // Kept on the device first, started here in the same task: a page going away may
      // run nothing after this handler, and the next start sends what it finds.
      // Whichever way it goes, that send lets this hold go once it has its answer.
      const queued = queueSession(userId, record, signedInAt.current);
      const token = accessToken.current;
      if (via === 'unobserved') {
        void logSessionUnobserved(queryClient, userId, record, signedInAt.current).then(
          queued.release,
        );
      } else if (via === 'keepalive' && token !== null && isOnline()) {
        sendOnExit(record, token, queued);
      } else {
        // Also with no token to build a keepalive request with, and offline, where a
        // keepalive can only fail: the mutation waits for the connection instead.
        sendNow(record, queued);
      }
    },
    [queryClient, sendNow, sendOnExit, signedOutSince, userId],
  );

  /** The same rule that logged the session counts its routine's day, whatever becomes of either write. */
  const countRoutineDay = useCallback(
    (played: RoutineDay) => {
      if (signedOutSince()) void keepRoutineDayForNextSignIn(userId, played);
      else routineDayPractised(queryClient, userId, played, signedInAt.current);
    },
    [queryClient, signedOutSince, userId],
  );

  /**
   * The tracker's clock: never past the limit the screen set (free practice's idle
   * stop). What sounded after it isn't practice, however late the tracker hears of it.
   */
  const trackerNow = useCallback(() => {
    const limit = latestCountsUntil.current?.() ?? null;
    return limit === null ? Date.now() : Math.min(Date.now(), limit);
  }, []);

  /** Shows the tracker where things stand now, and sends the session that ended, if one did. */
  const sync = useCallback(
    ({ leaving, via }: Departure) => {
      const hidden = document.visibilityState === 'hidden';
      const now = trackerNow();
      const feed = trackerFeed({ ...latest.current, pageHidden: hidden });
      const minPlaySeconds = sessionMinPlaySeconds();
      const played = giveOut(shares.current, tracker.current, now);
      const step = observe(
        tracker.current,
        { ...feed, now, target: leaving ? null : feed.target },
        { newId: randomUuid, minPlaySeconds },
      );
      const owner = step.state && routineOf.current(step.state.target);
      shares.current = ownedBy(played, step.state, owner, now);
      // Free practice accrues on sample reports below. Other sources count
      // through the stop, even if the resulting session is too short to save.
      const previous = tracker.current;
      if (previous && previous.target.kind !== 'free' && previous.id !== step.state?.id) {
        const elapsed = playedMsAt(previous, now);
        confirmedMs.current += elapsed;
        const key = targetKey(previous.target);
        playedByTarget.current.set(key, (playedByTarget.current.get(key) ?? 0) + elapsed);
      }
      // Repeat's cutoff only clips the stretch it was pressed in. Kept past that, a clock set
      // back during a pause would hold the countdown still while the practice counts.
      if (previous?.playingSince !== step.state?.playingSince) timerStartedAt.current = -Infinity;
      tracker.current = step.state;
      // What is really open, also as the page is left: a page that comes back from the
      // back/forward cache carries its sitting on, though its session ended.
      sittingTally.current = tallySitting(
        sittingTally.current,
        { now, target: feed.target, speedRatio: feed.speedRatio },
        step.ended,
      );
      if (!step.ended) return;
      // A hidden page may never run another line, so nothing sent from it can wait for an answer.
      send(step.ended, hidden ? 'keepalive' : via);
      // The day a routine's own share began, as a session's is the day it did (`sessionDay`).
      for (const { owner: routineId, since } of ownersOf(played, minPlaySeconds))
        countRoutineDay({ routineId, day: dayKeyOf(new Date(since)) });
    },
    [countRoutineDay, send, trackerNow],
  );

  // Every change the tracker cares about. The loop and the speed arrive in one
  // render when "Play loop" switches loops, so the tracker sees them together;
  // so do a source switch and the video's state. `wholeSong` is a new object at every
  // render of the screen, so the effect depends on its fields and builds it again.
  const songId = wholeSong?.songId ?? null;
  const recording = wholeSong?.recording ?? null;
  const recordingSource = recording?.source ?? null;
  const recordingPlaying = recording?.playing ?? false;
  const recordingBuffering = recording?.buffering ?? false;
  const recordingRate = recording?.rate ?? 1;
  const isFree = free !== null;
  const clickBpm = free?.click.bpm ?? 0;
  const clickBeatsPerBar = free?.click.beatsPerBar ?? 0;
  const clickBeatUnit = free?.click.beatUnit ?? 0;
  const practiceId = free?.practiceId ?? null;
  const naming = free?.naming ?? false;
  const groove = free?.groove ?? null;
  const silent = free?.silent ?? false;
  const drill = free?.drill ?? null;
  useEffect(() => {
    latest.current = {
      loopId: activeLoopId,
      status,
      speedRatio,
      free: isFree
        ? {
            click: { bpm: clickBpm, beatsPerBar: clickBeatsPerBar, beatUnit: clickBeatUnit },
            groove,
            silent,
            practiceId,
            naming,
            drill,
          }
        : null,
      wholeSong:
        songId === null
          ? null
          : {
              songId,
              recording:
                recordingSource === null
                  ? null
                  : {
                      source: recordingSource,
                      playing: recordingPlaying,
                      buffering: recordingBuffering,
                      rate: recordingRate,
                    },
            },
    };
    sync(STAYING);
  }, [
    activeLoopId,
    status,
    speedRatio,
    songId,
    recordingSource,
    recordingPlaying,
    recordingBuffering,
    recordingRate,
    isFree,
    clickBpm,
    clickBeatsPerBar,
    clickBeatUnit,
    groove,
    silent,
    practiceId,
    naming,
    drill,
    sync,
  ]);

  useEffect(() => {
    if (!player) return;
    return player.on('loopWrapped', () => {
      // Like its time, a pass played to a hidden page isn't practice: on a laptop the
      // loop plays on in a background tab, under a session still too short to have ended.
      if (document.visibilityState === 'hidden') return;
      tracker.current = countRepeat(tracker.current);
    });
  }, [player]);

  // Free practice's proof of sound. The synth reports a position only for samples it
  // has played, from its audio thread and its worker by messages, never from a timer:
  // so they keep coming in a background tab, whose timers are throttled, and stop when
  // the machine sleeps or the system takes the sound away. Straight from the player,
  // not through a render: a hidden page may draw nothing for minutes.
  useEffect(() => {
    if (!player || !isFree) return;
    return player.on('position', ({ seek }) => {
      // The synth also reports where it moved to (a change of tempo, a stop's return to
      // the start), sound or no sound: only a position for samples played is proof.
      if (seek) return;
      const previous = tracker.current;
      const heard = proveSounding(previous, trackerNow());
      // Only a proof can advance a free countdown. After a stall, proveSounding
      // moves playingSince past the gap. Repeat can also cut into this interval.
      if (
        previous?.provenAt !== undefined &&
        heard?.playingSince != null &&
        heard.provenAt !== undefined
      ) {
        const from = Math.max(previous.provenAt, heard.playingSince, timerStartedAt.current);
        confirmedMs.current += Math.max(0, heard.provenAt - from);
      }
      tracker.current = heard;
    });
  }, [player, isFree, trackerNow]);

  // Through a ref, so the listeners below are set up once: their cleanup ends
  // the open session, which must only happen when the screen really goes.
  const latestSync = useRef(sync);
  useEffect(() => {
    latestSync.current = sync;
  }, [sync]);

  useEffect(() => {
    const onVisibilityChange = () => latestSync.current(STAYING);
    const onPageHide = () => latestSync.current({ leaving: true, via: 'keepalive' });
    // Back from the back/forward cache, the player still there: carry on as a new session.
    const onPageShow = () => latestSync.current(STAYING);
    screenGone.current = false;
    document.addEventListener('visibilitychange', onVisibilityChange);
    window.addEventListener('pagehide', onPageHide);
    window.addEventListener('pageshow', onPageShow);
    return () => {
      document.removeEventListener('visibilitychange', onVisibilityChange);
      window.removeEventListener('pagehide', onPageHide);
      window.removeEventListener('pageshow', onPageShow);
      // The screen is unmounting (another route, or another song): the app
      // lives on, but this hook's mutation observer is going with the screen.
      latestSync.current({ leaving: true, via: 'unobserved' });
      screenGone.current = true;
    };
  }, []);

  const retryUnsaved = useCallback(() => {
    for (const record of unsaved) sendNow(record);
  }, [sendNow, unsaved]);

  /**
   * The sitting on the loop or source open now, read at the call: a screen
   * that shows it re-renders on a timer. Null with nothing practised, and
   * before it has been heard of.
   */
  const sitting = useCallback(
    (): SittingProgress | null =>
      sittingProgress(sittingTally.current, tracker.current, Date.now()),
    [],
  );

  /** Read the countdown's total without borrowing time a later stall could retract. */
  const eligibleMs = useCallback(
    (only?: PracticeTarget) => {
      const session = tracker.current;
      const prior = only ? (playedByTarget.current.get(targetKey(only)) ?? 0) : confirmedMs.current;
      if (!session || session.target.kind === 'free' || (only && !sameTarget(session.target, only)))
        return prior;
      return prior + playedMsAt(session, trackerNow());
    },
    [trackerNow],
  );

  /** Mark the next step's baseline without splitting or changing the open session. */
  const startTimer = useCallback(() => {
    timerStartedAt.current = trackerNow();
    return eligibleMs();
  }, [eligibleMs, trackerNow]);

  /** Recall on a step change needn't wait for the departing practice's write. */
  const endingFreeSession = useCallback(() => {
    const session = tracker.current;
    if (session?.target.kind !== 'free') return null;
    const record = recordOnExit(session, trackerNow(), sessionMinPlaySeconds());
    return record?.kind === 'free' ? freeSessionFromRecord(record) : null;
  }, [trackerNow]);

  return {
    startTimer,
    eligibleMs,
    endingFreeSession,
    lastLogged,
    unsaved,
    waiting,
    retryUnsaved,
    sitting,
  };
}

// Both give back the same array when nothing changes, so the state update renders nothing.
function withRecord(records: TrackedRecord[], record: TrackedRecord): TrackedRecord[] {
  return records.some((kept) => kept.id === record.id) ? records : [...records, record];
}

function withoutRecord(records: TrackedRecord[], record: TrackedRecord): TrackedRecord[] {
  return records.some((kept) => kept.id === record.id)
    ? records.filter((kept) => kept.id !== record.id)
    : records;
}

export type PracticeTracker = ReturnType<typeof usePracticeTracker>;
