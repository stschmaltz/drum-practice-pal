import { useLayoutEffect, useRef, useState } from 'react';
import { useLocation } from 'react-router';
import { useIsMutating } from '@tanstack/react-query';
import { useOnline } from '@/lib/network';
import { randomUuid } from '@/lib/randomUuid';
import { useSignedInUser } from '@/lib/auth';
import { isRunning, type PlayerService } from '@/features/player/PlayerService';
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
import { clearPosition, positionFor } from './routinePosition';
import type { RoutineIdentity, RoutineWrite, SavedRoutine } from './savedRoutine';
import { keptSteps, latestPlan, playedSteps } from './stepChanges';
import { applyEdit, type StepEdit } from './stepEdit';
import { useSavedRoutines } from './useSavedRoutines';
import { useStepChanges } from './useStepChanges';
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
  /** Puts a name on the unnamed click already sounding, in place, as New does. */
  nameCurrent: (practiceId: string) => void;
}

export interface RoutineRun {
  index: number;
  /** The history entry it is open on, where there is a history to keep it. */
  place: string | null;
  step: RoutineStep;
  /** Counts the steps opened. New words on a step are not another one. */
  entry: number;
  /** A drill opened while an exercise is made for it, which the run takes up when it comes. */
  awaitsName: boolean;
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
    const practice = !step.ownLabel && list.find((p) => p.id === step.practiceId);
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
  nameCurrent,
}: Inputs) {
  const navigation = useRoutineVisit();
  const visit = navigation?.visit;
  const live = navigation?.live;
  const { store, snapshot: changes } = useStepChanges();
  // The draft a run was started over, or is being run itself, comes back with the page.
  const [came] = useState(() => {
    const left = navigation?.left;
    if (left || !live) return { steps: left?.steps ?? [], draftEdit: left?.draftEdit };
    const steps = live.saved || live.riff ? live.draftSteps : keptSteps(live.steps, changes);
    return { steps: steps ?? [], draftEdit: live.draftEdit };
  });
  const [draft, setDraft] = useState<readonly RoutineStep[]>(came.steps);
  // Trying a saved plan uses its own queue, leaving the unfinished draft intact.
  const [activePlan, setActivePlan] = useState<SavedRoutine | undefined>(
    visit?.saved ? { ...visit.saved, steps: visit.steps } : undefined,
  );
  // Closing the panel keeps the draft, including its retry identity after a lost response.
  const previousWrite = useRef<RoutineWrite | null>(came.draftEdit?.previousWrite ?? null);
  const [editor, setEditor] = useState<RoutineIdentity | null>(came.draftEdit?.editor ?? null);
  // Opening the starter must leave any unfinished draft and its retry identity intact.
  const [riff, setRiff] = useState<RoutineWrite | null>(visit?.riff ?? null);
  /** The plan as it stands, without what was changed while playing it. */
  function planned(now = store.getSnapshot()) {
    const owner = activePlan && latestPlan(activePlan, now);
    return {
      owner,
      steps: riff?.steps ?? owner?.steps ?? (editor ? draft : withPracticeNames(draft, list)),
    };
  }
  const { key } = useLocation();
  const [entryKey, setEntryKey] = useState(key);
  const [editing, setEditing] = useState(
    navigation?.atHome ? !!live?.fromLibrary : openRoutines && !navigation?.left,
  );
  const [run, setRun] = useState<RoutineRun | null>(null);
  // Only in the run: what a run left by another page had changed is no part of a draft.
  const plannedSteps = planned(changes).steps;
  const steps = run ? playedSteps(plannedSteps, changes) : plannedSteps;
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
  const saves = useSavedRoutines(editing || !!position || !!riff);
  // A change made while playing may have another save to follow the one that is out.
  const library = { ...saves, busy: saves.busy || changes.busy };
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
    // The end of a run has said already what the page shows.
    if (!run && !navigation?.left) setEditing(openRoutines);
  }

  useLayoutEffect(() => {
    const update = () => setPosition(positionFor(id));
    window.addEventListener('storage', update);
    return () => window.removeEventListener('storage', update);
  }, [id]);
  // A save that lands after its run was left moves the remembered place on with it.
  const savedRevision = changes.plan?.revision;
  useLayoutEffect(() => setPosition(positionFor(id)), [id, savedRevision]);
  // A write can be answered after this page has gone: its draft is then nobody's to clear.
  const gone = useRef(false);
  useLayoutEffect(() => {
    gone.current = false;
    return () => void (gone.current = true);
  }, []);
  function setSteps(steps: readonly RoutineStep[]) {
    navigation?.dropDraft();
    setDraft(steps);
  }
  function edit(plan: SavedRoutine | null) {
    if (gone.current) return;
    setSteps(plan?.steps ?? []);
    setEditor(plan ? { id: plan.id, name: plan.name, revision: plan.revision } : null);
  }
  /** Saved or deleted from the library, a routine has to be started again. */
  const forgetRun = (planId: string) => navigation?.forget(planId) ?? false;
  function canStartSaved(plan: SavedRoutine, index: number) {
    return !saving && !waitingForPlans && !!plan.steps[index];
  }
  function startSaved(plan: SavedRoutine, index: number) {
    if (!canStartSaved(plan, index)) return;
    setActivePlan(plan);
    store.start(plan);
    enter(index, undefined, { steps: plan.steps, owner: plan });
  }
  /** Resume: the run still in memory, with what was changed in it, before a fresh start. */
  function resume(plan: SavedRoutine, index: number) {
    if (!canStartSaved(plan, index)) return;
    if (live?.saved?.id === plan.id && live.index === index) reopen();
    else startSaved(plan, index);
  }
  function reopen(followed = false) {
    if (!live || (saving && !followed)) return;
    const owner = live.saved && { ...live.saved, steps: live.steps };
    setActivePlan(owner);
    setRiff(live.riff ?? null);
    const plan = owner && latestPlan(owner, store.getSnapshot());
    const again = { steps: plan?.steps ?? live.steps, owner: plan, starter: !!live.riff };
    enter(live.index, undefined, { ...again, again: true }, followed);
  }
  function startDraft() {
    if (saving) return;
    store.start(null);
    enter(0, undefined, {
      steps: editor ? draft : withPracticeNames(draft, list),
    });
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
    store.start(null);
    enter(0, undefined, { steps: plan.steps, starter: true, riff: plan });
  }

  function close() {
    restoring.current = true;
    setEditing(false);
  }
  /** Takes the run off the page. An unsaved draft keeps what was changed in it. */
  function putAway() {
    player?.stopForStep();
    const kept = riff || activePlan ? draft : keptSteps(draft, store.getSnapshot());
    setDraft(kept);
    setRun(null);
    setRiff(null);
    setActivePlan(undefined);
    return kept;
  }
  function end() {
    const ended = activePlan;
    const kept = putAway();
    if (ended) clearPosition(id, ended.id);
    store.start(null);
    navigation?.finish(kept);
    setPosition(positionFor(id));
    close();
  }
  /** Back from the first step: to where the run was started, which can go on from here. */
  function stepOut() {
    putAway();
    setPosition(positionFor(id));
    if (live?.fromLibrary) setEditing(true);
    else close();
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

  /** An exercise is being made for the step, since what it plays was asked for from now on. */
  function awaitsName({ id, practiceId }: RoutineStep) {
    const { kept, once } = store.getSnapshot();
    const create = kept[id]?.create;
    return !practiceId && !!create && (!once[id] || once[id].create?.id === create.id);
  }

  function enter(
    index: number,
    /** Recovery's way on, for this pass: the same step without what it lacks. */
    replacement?: RoutineStep,
    /** A run that begins with this press, which no render has seen yet. */
    begun?: {
      steps: readonly RoutineStep[];
      owner?: SavedRoutine;
      starter?: boolean;
      riff?: RoutineWrite;
      /** The run in memory, gone back to. */
      again?: boolean;
    },
    /** The browser is already there: Back, Forward, or a song's screen that led here. */
    followed = false,
  ) {
    const now = store.getSnapshot();
    const { steps: plan, owner } = begun ?? planned(now);
    const starter = begun ? !!begun.starter : !!riff;
    const queue = playedSteps(plan, now);
    const step = replacement ?? queue[index];
    // No run waits for a save: one can only begin with none out, and a change made in it
    // must leave Next, Previous and End alive while it travels.
    if (!step) return;
    if (step.song) player?.stopForStep();
    let entry = visit?.entry;
    if (begun && !begun.again)
      entry = navigation?.begin({
        steps: plan,
        saved: owner,
        riff: begun.riff,
        draftEdit: editor ? { editor, previousWrite: previousWrite.current } : undefined,
        index,
        pending: [],
        fromLibrary: editing,
      })?.entry;
    else if (!followed && (begun || index !== run?.index || step.song))
      entry = navigation?.open(index)?.entry;
    if (step.song) return;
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
    const opened =
      owner || editor || starter || step.ownLabel
        ? step
        : { ...step, label: practice?.name ?? step.label };
    setRun({
      index,
      place: entry ?? null,
      step: opened,
      entry: (run?.entry ?? 0) + (run?.step === opened ? 0 : 1),
      awaitsName: awaitsName(step),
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
    if (!run?.waitingForHistory || historyUnresolved) return;
    const missing = !!run.step.practiceId && !list.some((p) => p.id === run.step.practiceId);
    setRun({
      ...run,
      prepared: missing ? null : prepare(run.step),
      waitingForHistory: false,
      startMs: tracker.startTimer(),
    });
  }
  useLayoutEffect(() => resolveWaiting());

  /** At once in this run. Words alone leave the click, the clock and the focus as they are. */
  function change(edit: StepEdit, keep: boolean) {
    const now = store.getSnapshot();
    const step = run && playedSteps(planned(now).steps, now)[run.index];
    if (!run || !step || riff) return;
    const changed = applyEdit(step, edit);
    // A swap brings its own name to make. Words alone leave one that is still to be made.
    store.change(changed, {
      keep,
      // A draft is written nowhere yet, so nothing is named for it either.
      create: activePlan
        ? (edit.swap ?? now.once[step.id] ?? now.kept[step.id])?.create
        : undefined,
    });
    if (edit.swap) enter(run.index);
    else {
      const { label, cue, minutes, ownLabel } = changed;
      const named = { ...run.step, label, cue, minutes, ownLabel };
      setRun({ ...run, step: named, awaitsName: awaitsName(named) });
    }
  }

  // A drill opens without a name while one is made for it. Once there is one, what has not
  // been touched opens as the exercise would, and a click already going takes the name.
  function takeName() {
    const practiceId = run?.awaitsName && steps[run.index]?.practiceId;
    if (!run?.prepared || !practiceId || !list.some((p) => p.id === practiceId)) return;
    const step = { ...run.step, practiceId };
    const untouched =
      !!player &&
      !isRunning(player.getSnapshot().status) &&
      tracker.eligibleMs() === run.startMs &&
      setting.bpm === run.prepared.setting.bpm;
    const prepared = untouched ? prepare(step) : null;
    if (!prepared) nameCurrent(practiceId);
    setRun({ ...run, step, awaitsName: false, prepared: prepared ?? run.prepared });
  }
  useLayoutEffect(() => takeName());

  // Resolve only the pass still waiting. End clears the run, and Click only
  // replaces it with a prepared step that no longer needs the backing.
  useLayoutEffect(() => {
    if (riff && run?.waitingForBacking && !checkingBacking) enter(run.index, run.step);
  });

  // The browser says which step is open: after Back or Forward, and on arriving from a
  // song. That is a fresh entry, which resolves the click from current history, the
  // preceding free session included if its save is still in flight.
  useLayoutEffect(() => {
    if (!navigation || navigation.moving || run?.place === visit?.entry) return;
    if (!visit) stepOut();
    else if (run) enter(visit.index, undefined, undefined, true);
    else reopen(true);
  });
  // The page can go without a press here to say so. What only it knows goes with the run.
  const leaving = useRef(() => {});
  useLayoutEffect(() => {
    leaving.current = () =>
      navigation?.remember((kept) => ({
        pending: kept.pending.concat(pendingFreeSessions(tracker)),
        draftEdit: editor ? { editor, previousWrite: previousWrite.current } : undefined,
        ...((kept.saved || kept.riff) && { draftSteps: draft }),
      }));
  });
  useLayoutEffect(() => () => leaving.current(), []);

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
    startDraft,
    resume,
    reopen: () => reopen(),
    live,
    forgetRun,
    change,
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
