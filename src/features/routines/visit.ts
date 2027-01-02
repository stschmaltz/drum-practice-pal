import { createContext, useContext, useState } from 'react';
import type { FreeSession } from '@/features/practice/freeSessions';
import { useGaveUpWaiting } from '@/features/song/useGaveUpWaiting';
import type { RoutineIdentity, RoutineWrite } from './savedRoutine';
import type { RoutineStep } from './routine';

export interface RoutineVisit {
  steps: readonly RoutineStep[];
  saved?: RoutineIdentity;
  /** A saved run crossing players leaves the separate in-memory draft untouched. */
  draftSteps?: readonly RoutineStep[];
  /** Trying a draft across players keeps its retry identity without recording a saved run. */
  draftEdit?: { editor: RoutineIdentity; previousWrite: RoutineWrite | null };
  /** End returns the draft to the metronome without selecting a step. */
  index: number | null;
  replacement?: RoutineStep;
  /** Only Retry carries time into the replacement player for this occurrence. */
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
  return selectedStep(useRoutineVisit()?.visit)?.song;
}

export function selectedStep(visit: RoutineVisit | null | undefined) {
  if (!visit || visit.index === null) return null;
  return visit.replacement ?? visit.steps[visit.index] ?? null;
}
