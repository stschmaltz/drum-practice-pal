/** Test helper: a page open on a step of a run, whose moves the test hears of. */
import type { RoutineVisit } from '@/features/routines/trail';
import type { Navigation } from '@/features/routines/visit';

export function visiting(visit: RoutineVisit | null, patch: Partial<Navigation> = {}): Navigation {
  const nowhere = () => null;
  return {
    visit,
    live: visit,
    left: null,
    atHome: false,
    moving: false,
    begin: nowhere,
    open: nowhere,
    openPanel: nowhere,
    closePanel: nowhere,
    leave: nowhere,
    finish: nowhere,
    remember: nowhere,
    dropDraft: nowhere,
    forget: () => false,
    ...patch,
  };
}
