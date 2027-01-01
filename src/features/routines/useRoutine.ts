import { useLayoutEffect, useRef, useState } from 'react';
import { useIsMutating } from '@tanstack/react-query';
import { useSignedInUser } from '@/lib/auth';
import { useGaveUpWaiting } from '@/features/song/useGaveUpWaiting';
import type { PlayerService } from '@/features/player/PlayerService';
import type { PracticeTracker } from '@/features/practice/usePracticeTracker';
import { freeSessionFromRecord, type FreeSession } from '@/features/practice/freeSessions';
import { isFreeSessionRecord } from '@/features/practice/sessionTracker';
import {
  practiceKeys,
  practiceRows,
  type FreePractice,
} from '@/features/freePractice/freePractices';
import type { PracticeSetting } from '@/features/freePractice/backing';
import { resolveStep, type PreparedStep, type RoutineStep } from './routine';

interface Inputs {
  player: PlayerService | null;
  tracker: PracticeTracker;
  currentPracticeId: string | null;
  setting: PracticeSetting;
  list: readonly FreePractice[];
  rows: readonly FreeSession[];
  ready: boolean;
  /** The first read of the sessions is on its way: empty rows don't mean no history yet. */
  readingHistory: boolean;
  apply: (practiceId: string | null, setting: PracticeSetting) => void;
}

export interface RoutineRun {
  index: number;
  step: RoutineStep;
  prepared: PreparedStep | null;
  /** Not prepared yet: its tempo or backing is in the history still being read. */
  waitingForHistory: boolean;
  startMs: number;
  restart: number;
}

/** Every transition except Repeat stops the outgoing source before changing the controls. */
export function useRoutine({
  player,
  tracker,
  currentPracticeId,
  setting,
  list,
  rows,
  ready,
  readingHistory,
  apply,
}: Inputs) {
  const [draft, setSteps] = useState<readonly RoutineStep[]>([]);
  // A second device may rename a target while the draft or next cue is visible.
  const steps = draft.map((step) => {
    const practice = list.find((p) => p.id === step.practiceId);
    return practice ? { ...step, label: practice.name } : step;
  });
  const [editing, setEditing] = useState(false);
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
  const saving = useIsMutating({ mutationKey: practiceKeys.writes(id) }) > 0;
  useLayoutEffect(() => {
    if (restoring.current && !editing && !run) {
      restoring.current = false;
      trigger.current?.focus();
    }
  }, [editing, run]);

  // Timed from the first step that needs the history, then over for every step until it is
  // read. Offline or after a failed read nothing is waited for: the step goes by what is here.
  const [askedForHistory, setAskedForHistory] = useState(false);
  const gaveUp = useGaveUpWaiting(readingHistory && askedForHistory ? id : null);
  const historyUnresolved = readingHistory && !gaveUp;

  function close() {
    restoring.current = true;
    setEditing(false);
  }
  function end() {
    player?.stopForStep();
    setRun(null);
    close();
  }

  /** Stops the outgoing source and sets up the step, or returns null when it can't be played. */
  function prepare(step: RoutineStep): PreparedStep | null {
    // The last setting can be in the tracker, mutation queue or database on two quick presses.
    const ending = tracker.endingFreeSession();
    const pending = tracker.waiting.filter(isFreeSessionRecord).map(freeSessionFromRecord);
    if (ending) pending.push(ending);
    const history = practiceRows([...rows], pending);
    const prepared = resolveStep(step, history, setting, ready, currentPracticeId);
    if (prepared) {
      player?.stopForStep();
      apply(step.practiceId, prepared.setting);
    }
    return prepared;
  }

  function enter(index: number, replacement?: RoutineStep) {
    const step = replacement ?? steps[index];
    if (!step || saving) return;
    const practice = list.find((p) => p.id === step.practiceId);
    const missing = !!step.practiceId && !practice;
    // A backing waits too: the same read says whether backings can be used at all.
    const needsHistory = !!step.practiceId || (!!step.grooveKey && !ready);
    const waitingForHistory = !missing && needsHistory && historyUnresolved;
    const startMs = tracker.startTimer();
    const prepared = missing || waitingForHistory ? null : prepare(step);
    if (waitingForHistory) setAskedForHistory(true);
    setEditing(false);
    setRun({
      index,
      step: { ...step, label: practice?.name ?? step.label },
      prepared,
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

  function repeat() {
    if (!run?.prepared || run.step.minutes === null) return;
    setRun({ ...run, startMs: tracker.startTimer(), restart: run.restart + 1 });
  }

  return { steps, setSteps, editing, setEditing, trigger, saving, run, enter, end, close, repeat };
}
