import { createContext, useContext, useState } from 'react';
import { useGaveUpWaiting } from '@/features/song/useGaveUpWaiting';
import { latestPlan, playedSteps, type ChangesSnapshot } from './stepChanges';
import type { SavedRoutine } from './savedRoutine';
import type { RoutineStep } from './routine';
import type { RoutineVisit, RunMemory, Trail } from './trail';
import { useStepChanges } from './useStepChanges';

export interface Navigation {
  /** The step this page is open on. */
  visit: RoutineVisit | null;
  /** The run in memory, whichever page is on show. */
  live: RunMemory | null;
  /** What a run that has just ended hands the metronome's page. */
  left: Trail['left'];
  /** Back on the page the run was started from. */
  atHome: boolean;
  /** The browser is on its way to another screen. */
  moving: boolean;
  begin: (run: Omit<RunMemory, 'id'>) => RoutineVisit | null;
  open: (index: number, retryMs?: number) => RoutineVisit | null;
  /** The step's editor has a history entry, so that Back closes it and not the step. */
  openPanel: () => void;
  closePanel: () => void;
  /** To the routines, with the run kept: the first step's way back. */
  leave: () => void;
  /** End. The draft goes home to the metronome's page. */
  finish: (draft: readonly RoutineStep[]) => void;
  /** What a page leaves with the run as it goes. */
  remember: (kept: (run: RunMemory) => Partial<RunMemory>) => void;
  /** The draft was changed: a run of it that isn't open can't be gone back to. */
  dropDraft: () => void;
  /**
   * The library saved or deleted this routine, and its run can't be gone back to. Answers
   * whether its draft is being played now, which has to keep it.
   */
  forget: (planId: string) => boolean;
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

/** The step this screen is open on, or null off a routine. */
export function usePlannedStep() {
  const { snapshot } = useStepChanges();
  return selectedStep(useRoutineVisit()?.visit, snapshot);
}

export const usePlannedSong = () => usePlannedStep()?.song;

/** The plan under a visit, as last saved from this run. A draft has only its steps. */
export function planOfVisit(visit: Pick<RunMemory, 'steps' | 'saved'>, snapshot: ChangesSnapshot) {
  const { steps, saved } = visit;
  if (!saved) return { saved, steps };
  const plan: SavedRoutine = latestPlan({ ...saved, steps }, snapshot);
  return { saved: plan, steps: plan.steps };
}

export function stepsOfVisit(visit: Pick<RunMemory, 'steps' | 'saved'>, snapshot: ChangesSnapshot) {
  return playedSteps(planOfVisit(visit, snapshot).steps, snapshot);
}

export function selectedStep(visit: RoutineVisit | null | undefined, snapshot: ChangesSnapshot) {
  if (!visit) return null;
  return stepsOfVisit(visit, snapshot)[visit.index] ?? null;
}

/** What the run is called and where it is, for the way back to it. */
export function describeRun(run: RunMemory, snapshot: ChangesSnapshot) {
  const steps = stepsOfVisit(run, snapshot);
  const name = run.saved?.name ?? run.riff?.name ?? run.draftEdit?.editor.name;
  return {
    name: name?.trim() || 'Unsaved routine',
    step: `${run.index + 1}/${steps.length} ${steps[run.index]?.label ?? ''}`.trim(),
  };
}
