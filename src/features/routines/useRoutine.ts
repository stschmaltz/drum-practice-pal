import { useLayoutEffect, useRef, useState } from 'react';
import { useIsMutating } from '@tanstack/react-query';
import { useSignedInUser } from '@/lib/auth';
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
import { useRoutineVisit } from './visit';
import { resolveStep, type PreparedStep, type RoutineStep } from './routine';

interface Inputs {
  player: PlayerService | null;
  tracker: PracticeTracker;
  currentPracticeId: string | null;
  setting: PracticeSetting;
  list: readonly FreePractice[];
  rows: readonly FreeSession[];
  ready: boolean;
  apply: (practiceId: string | null, setting: PracticeSetting) => void;
}

export interface RoutineRun {
  index: number;
  step: RoutineStep;
  prepared: PreparedStep | null;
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

/** Every transition except Repeat stops the outgoing source before changing the controls. */
export function useRoutine({
  player,
  tracker,
  currentPracticeId,
  setting,
  list,
  rows,
  ready,
  apply,
}: Inputs) {
  const navigation = useRoutineVisit();
  const visit = navigation?.visit;
  const [draft, setSteps] = useState<readonly RoutineStep[]>(visit?.steps ?? []);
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

  function close() {
    restoring.current = true;
    setEditing(false);
  }
  function end() {
    player?.stopForStep();
    setRun(null);
    close();
  }

  function enter(index: number, replacement?: RoutineStep) {
    const step = replacement ?? steps[index];
    if (!step || saving) return;
    const pending = pendingFreeSessions(tracker);
    if (step.song) {
      player?.stopForStep();
      navigation?.move({
        steps,
        index,
        replacement,
        pending: pending.concat(visit?.pending ?? []),
      });
      return;
    }
    const history = practiceRows([...rows], pending);
    const practice = list.find((p) => p.id === step.practiceId);
    const prepared =
      step.practiceId && !practice
        ? null
        : resolveStep(step, history, setting, ready, currentPracticeId);
    const startMs = tracker.startTimer();
    if (prepared) {
      player?.stopForStep();
      apply(step.practiceId, prepared.setting);
    }
    setEditing(false);
    setRun({
      index,
      step: { ...step, label: practice?.name ?? step.label },
      prepared,
      startMs,
      restart: 0,
    });
  }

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

  return { steps, setSteps, editing, setEditing, trigger, saving, run, enter, end, close, repeat };
}
