import { useLayoutEffect, useRef, useState } from 'react';
import { useLocation } from 'react-router';
import { useIsMutating } from '@tanstack/react-query';
import { useOnline } from '@/lib/network';
import { randomUuid } from '@/lib/randomUuid';
import { useSignedInUser } from '@/lib/auth';
import type { PlayerService } from '@/features/player/PlayerService';
import { useGaveUpWaiting } from '@/features/song/useGaveUpWaiting';
import type { PracticeTracker } from '@/features/practice/usePracticeTracker';
import { freeSessionFromRecord, type FreeSession } from '@/features/practice/freeSessions';
import { isFreeSessionRecord } from '@/features/practice/sessionTracker';
import {
  practiceKeys,
  practiceRows,
  type FreePractice,
} from '@/features/freePractice/freePractices';
import type { PracticeSetting } from '@/features/freePractice/backing';
import { makeRiff } from './riff';
import { clearPosition, positionFor, rememberPosition } from './routinePosition';
import type { RoutineIdentity, RoutineWrite, SavedRoutine } from './savedRoutine';
import { useSavedRoutines } from './useSavedRoutines';
import { useRoutineVisit } from './visit';
import { resolveStep, type PreparedStep, type RoutineStep } from './routine';

interface Inputs {
  openRoutines?: boolean;
  player: PlayerService | null;
  tracker: PracticeTracker;
  currentPracticeId: string | null;
  setting: PracticeSetting;
  list: readonly FreePractice[];
  rows: readonly FreeSession[];
  ready: boolean;
  checkingBacking: boolean;
  /** The first read of the sessions is on its way: empty rows don't mean no history yet. */
  readingHistory: boolean;
  /** The named exercises are still on their way, with none on the device. */
  readingPractices: boolean;
  apply: (practiceId: string | null, setting: PracticeSetting) => void;
}

export interface RoutineRun {
  index: number;
  step: RoutineStep;
  prepared: PreparedStep | null;
  waitingForBacking: boolean;
  /** Not prepared yet: its tempo or backing is in the history still being read. */
  waitingForHistory: boolean;
  startMs: number;
  restart: number;
}

/** A new step can start before the previous click enters the outbox or finishes saving. */
function pendingFreeSessions(tracker: PracticeTracker) {
  const ending = tracker.endingFreeSession();
  const pending = tracker.waiting.filter(isFreeSessionRecord).map(freeSessionFromRecord);
  if (ending) pending.push(ending);
  return pending;
}

// Only an unsaved draft follows practice renames. Saved steps can have custom labels.
function withPracticeNames(draft: readonly RoutineStep[], list: readonly FreePractice[]) {
  return draft.map((step) => {
    const practice = list.find((p) => p.id === step.practiceId);
    return practice ? { ...step, label: practice.name } : step;
  });
}

/** Changing steps stops playback. Repeating a timed step only resets its clock. */
export function useRoutine({
  openRoutines = false,
  player,
  tracker,
  currentPracticeId,
  setting,
  list,
  rows,
  ready,
  checkingBacking,
  readingHistory,
  readingPractices,
  apply,
}: Inputs) {
  const navigation = useRoutineVisit();
  const visit = navigation?.visit;
  const [draft, setSteps] = useState<readonly RoutineStep[]>(
    visit?.saved ? (visit.draftSteps ?? []) : (visit?.steps ?? []),
  );
  // Trying a saved plan uses its own queue, leaving the unfinished draft intact.
  const [activePlan, setActivePlan] = useState<SavedRoutine | undefined>(
    visit?.saved && visit.index !== null ? { ...visit.saved, steps: visit.steps } : undefined,
  );
  // Closing the panel keeps the draft, including its retry identity after a lost response.
  const previousWrite = useRef<RoutineWrite | null>(visit?.draftEdit?.previousWrite ?? null);
  const [editor, setEditor] = useState<RoutineIdentity | null>(visit?.draftEdit?.editor ?? null);
  // Opening the starter must leave any unfinished draft and its retry identity intact.
  const [riff, setRiff] = useState<RoutineWrite | null>(null);
  const steps =
    riff?.steps ?? activePlan?.steps ?? (editor ? draft : withPracticeNames(draft, list));
  const { key } = useLocation();
  const [entryKey, setEntryKey] = useState(key);
  const [editing, setEditing] = useState(openRoutines);
  const [run, setRun] = useState<RoutineRun | null>(null);
  // Losing the target invalidates preparation until an explicit Retry or replacement,
  // even if a later refetch brings the practice back.
  if (run?.prepared && run.step.practiceId && run.step.practiceId !== currentPracticeId) {
    setRun({ ...run, prepared: null });
  }
  useLayoutEffect(() => {
    if (run && !run.prepared) player?.stopForStep();
  }, [player, run]);

  const trigger = useRef<HTMLButtonElement>(null);
  const restoring = useRef(false);
  const { id } = useSignedInUser();
  const [position, setPosition] = useState(() => positionFor(id));
  const online = useOnline();
  const library = useSavedRoutines(editing || !!position || !!riff);
  // Prefer recent edits from another device. After the wait, the drummer
  // can start the local copy while the read continues in the background.
  const refreshing = online && library.query.isFetching;
  const usingCachedPlans = useGaveUpWaiting(refreshing && library.query.data?.length ? id : null);
  const waitingForPlans = refreshing && !usingCachedPlans;
  // Opening the library unmounts the picker that attaches a new name to the sounding session.
  const savingPractice = useIsMutating({ mutationKey: practiceKeys.writes(id) }) > 0;
  const saving = savingPractice || library.busy;

  // Songs → Routines and the Free practice tab share /practice. Apply a new
  // history entry once, leaving this player's queue, draft and local toggles intact.
  if (key !== entryKey && (!saving || run)) {
    setEntryKey(key);
    if (!run) setEditing(openRoutines);
  }

  useLayoutEffect(() => {
    const update = () => setPosition(positionFor(id));
    window.addEventListener('storage', update);
    return () => window.removeEventListener('storage', update);
  }, [id]);
  function edit(plan: SavedRoutine | null) {
    setSteps(plan?.steps ?? []);
    setEditor(plan ? { id: plan.id, name: plan.name, revision: plan.revision } : null);
  }
  function canStartSaved(plan: SavedRoutine, index: number) {
    return !saving && !waitingForPlans && !!plan.steps[index];
  }
  function startSaved(plan: SavedRoutine, index: number) {
    if (!canStartSaved(plan, index)) return;
    setActivePlan(plan);
    enter(index, undefined, plan.steps, plan);
  }
  useLayoutEffect(() => {
    if (restoring.current && !editing && !run) {
      restoring.current = false;
      trigger.current?.focus();
    }
  }, [editing, run]);

  // Timed from the first step that needs the history, then over for every step until it is
  // read. Offline or after a failed read nothing is waited for: the step goes by what is here.
  const [askedForHistory, setAskedForHistory] = useState(false);
  const gaveUp = useGaveUpWaiting(
    (readingHistory || readingPractices) && askedForHistory ? id : null,
  );
  const historyUnresolved = (readingHistory || readingPractices) && !gaveUp;

  const canStartRiff = !saving && !run;
  function startRiff() {
    if (!canStartRiff) return;
    const plan = makeRiff(randomUuid);
    setRiff(plan);
    enter(0, undefined, plan.steps, undefined, true);
  }

  function close() {
    restoring.current = true;
    setEditing(false);
  }
  function end() {
    player?.stopForStep();
    setRun(null);
    setRiff(null);
    if (activePlan) {
      clearPosition(id, activePlan.id);
      setPosition(positionFor(id));
      setActivePlan(undefined);
    }
    close();
  }

  /** Stops the outgoing source and sets up the step, or returns null when it can't be played. */
  function prepare(step: RoutineStep): PreparedStep | null {
    // The last setting can be in the tracker, mutation queue or database on two quick presses.
    const pending = pendingFreeSessions(tracker);
    const history = practiceRows([...rows], pending);
    const prepared = resolveStep(step, history, setting, ready, currentPracticeId);
    if (prepared) {
      player?.stopForStep();
      if (prepared.setting.groove && prepared.setting.groove.key === setting.groove?.key) {
        // Reusing the engine skips its normal guide reset. Keep a drummer's
        // adjustment between passes, including in an unnamed saved sequence.
        player?.setDrumsMuted(true);
        if (run?.prepared && !run.step.practiceId && !step.practiceId) {
          prepared.setting.bpm = setting.bpm;
          prepared.source = 'Current backing';
        }
      }
      apply(step.practiceId, prepared.setting);
    }
    return prepared;
  }

  function enter(
    index: number,
    replacement?: RoutineStep,
    queue: readonly RoutineStep[] = steps,
    owner = activePlan,
    starter = !!riff,
  ) {
    const step = replacement ?? queue[index];
    // The starter saves an immutable copy, so changing feel cannot change a pending write.
    if (!step || (saving && !starter)) return;
    if (step.song) {
      player?.stopForStep();
      navigation?.move({
        steps: queue,
        saved: owner,
        draftSteps: owner ? draft : undefined,
        draftEdit: editor ? { editor, previousWrite: previousWrite.current } : undefined,
        index,
        replacement,
        pending: pendingFreeSessions(tracker).concat(visit?.pending ?? []),
      });
      return;
    }
    const original = queue[index];
    if (owner && original) rememberPosition(id, owner, original.id);
    const practice = list.find((p) => p.id === step.practiceId);
    // Only a list that has been read can say that a practice is gone.
    const missing = !!step.practiceId && !practice && !(readingPractices && !gaveUp);
    // A backing waits too: the same read says whether backings can be used at all.
    const needsHistory = !step.unavailable && (!!step.practiceId || (!!step.grooveKey && !ready));
    // The starter has no tempo to recall, and waits for its backing by itself (below).
    const waitingForHistory = !starter && !missing && needsHistory && historyUnresolved;
    const startMs = tracker.startTimer();
    const prepared = missing || waitingForHistory ? null : prepare(step);
    if (waitingForHistory) setAskedForHistory(true);
    setEditing(false);
    setRun({
      index,
      step: owner || editor || riff ? step : { ...step, label: practice?.name ?? step.label },
      prepared,
      waitingForBacking: !!step.grooveKey && checkingBacking,
      waitingForHistory,
      startMs,
      restart: 0,
    });
  }

  // The read has answered, failed or had its time. The step object stays the same, so
  // focus stays wherever the drummer has put it meanwhile.
  function resolveWaiting() {
    if (!run?.waitingForHistory || historyUnresolved || saving) return;
    const missing = !!run.step.practiceId && !list.some((p) => p.id === run.step.practiceId);
    setRun({
      ...run,
      prepared: missing ? null : prepare(run.step),
      waitingForHistory: false,
      startMs: tracker.startTimer(),
    });
  }
  useLayoutEffect(() => resolveWaiting());

  // Resolve only the pass still waiting. End clears the run, and Click only
  // replaces it with a prepared step that no longer needs the backing.
  useLayoutEffect(() => {
    if (riff && run?.waitingForBacking && !checkingBacking) enter(run.index, run.step);
  });

  // Arriving from a song is a fresh entry. Resolve the click from current history,
  // including the preceding free session if its save is still in flight.
  const arrived = useRef(false);
  useLayoutEffect(() => {
    if (arrived.current || saving || !visit || visit.index === null) return;
    arrived.current = true;
    enter(visit.index);
  });

  function repeat() {
    if (!run?.prepared || run.step.minutes === null) return;
    setRun({ ...run, startMs: tracker.startTimer(), restart: run.restart + 1 });
  }

  return {
    steps,
    setSteps,
    editing,
    canOpenLibrary: !savingPractice,
    openLibrary: () => {
      if (!savingPractice) setEditing(true);
    },
    trigger,
    riff,
    canStartRiff,
    startRiff,
    saving,
    run,
    enter,
    end,
    close,
    repeat,
    editor,
    setEditor,
    previousWrite,
    edit,
    startSaved,
    canStartSaved,
    waitingForPlans,
    usingCachedPlans,
    library,
    position,
    forgetPosition: () => setPosition(null),
  };
}
