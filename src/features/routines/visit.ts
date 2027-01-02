import { createContext, useContext, useState } from 'react';
import type { FreeSession } from '@/features/practice/freeSessions';
import { useGaveUpWaiting } from '@/features/song/useGaveUpWaiting';
import { latestPlan, playedSteps, type ChangesSnapshot } from './stepChanges';
import type { RoutineIdentity, RoutineWrite, SavedRoutine } from './savedRoutine';
import type { RoutineStep } from './routine';
import { useStepChanges } from './useStepChanges';

export interface RoutineVisit {
  /** As planned. What was changed while playing lies over them (`stepsOfVisit`). */
  steps: readonly RoutineStep[];
  saved?: RoutineIdentity;
  /** A saved run crossing players leaves the separate in-memory draft untouched. */
  draftSteps?: readonly RoutineStep[];
  /** Trying a draft across players keeps its retry identity without recording a saved run. */
  draftEdit?: { editor: RoutineIdentity; previousWrite: RoutineWrite | null };
  /** End returns the draft to the metronome without selecting a step. */
  index: number | null;
  /** Only Retry carries time into the next player for this occurrence. */
  retryMs?: number;
  /** A free session can still be entering the outbox when the song opens. */
  pending: readonly FreeSession[];
}

interface Navigation {
  visit: RoutineVisit | null;
  move: (next: RoutineVisit) => void;
}

export const VisitContext = createContext<Navigation | null>(null);

/** Each occurrence mounts fresh. After accepting an offline cache or a pending
 * edit, the first fetch can start mid-song and must not tear down the player.
 * A check that hangs gives way to what the device holds, as it does off a
 * routine. With nothing held there is nothing to open, so it waits. */
export function useCheckingStepTarget(query: {
  data: unknown;
  isFetching: boolean;
  isFetchedAfterMount: boolean;
}) {
  const [entered, setEntered] = useState(!query.isFetching);
  const gaveUp = useGaveUpWaiting(entered ? null : 'target');
  if (entered) return false;
  const held = query.data !== undefined && query.data !== null;
  if (query.isFetching && !query.isFetchedAfterMount && !(gaveUp && held)) return true;
  setEntered(true);
  return false;
}

export function useRoutineVisit() {
  return useContext(VisitContext);
}

export function usePlannedSong() {
  const { snapshot } = useStepChanges();
  return selectedStep(useRoutineVisit()?.visit, snapshot)?.song;
}

/** The plan under a visit, as last saved from this run. A draft has only its steps. */
export function planOfVisit(visit: RoutineVisit, snapshot: ChangesSnapshot) {
  const { steps, saved } = visit;
  if (!saved) return { saved, steps };
  const plan: SavedRoutine = latestPlan({ ...saved, steps }, snapshot);
  return { saved: plan, steps: plan.steps };
}

export function stepsOfVisit(visit: RoutineVisit, snapshot: ChangesSnapshot) {
  return playedSteps(planOfVisit(visit, snapshot).steps, snapshot);
}

export function selectedStep(visit: RoutineVisit | null | undefined, snapshot: ChangesSnapshot) {
  if (!visit || visit.index === null) return null;
  return stepsOfVisit(visit, snapshot)[visit.index] ?? null;
}
