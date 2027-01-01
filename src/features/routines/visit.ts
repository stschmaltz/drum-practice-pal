import { createContext, useContext } from 'react';
import type { FreeSession } from '@/features/practice/freeSessions';
import type { RoutineStep } from './routine';

export interface RoutineVisit {
  steps: readonly RoutineStep[];
  /** End returns the draft to the metronome without selecting a step. */
  index: number | null;
  replacement?: RoutineStep;
  /** A free session can still be entering the outbox when the song opens. */
  pending: readonly FreeSession[];
}

interface Navigation {
  visit: RoutineVisit | null;
  move: (next: RoutineVisit) => void;
}

export const VisitContext = createContext<Navigation | null>(null);

/** A cached target can change before its turn. Wait for the entry read, but keep
 * a playing step mounted during later refetches and use cached rows offline. */
export function checkingStepTarget(query: { isFetching: boolean; isFetchedAfterMount: boolean }) {
  return query.isFetching && !query.isFetchedAfterMount;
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
