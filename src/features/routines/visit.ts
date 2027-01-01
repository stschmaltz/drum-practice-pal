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

export function useRoutineVisit() {
  return useContext(VisitContext);
}

export function selectedStep(visit: RoutineVisit | null) {
  if (!visit || visit.index === null) return null;
  return visit.replacement ?? visit.steps[visit.index] ?? null;
}
