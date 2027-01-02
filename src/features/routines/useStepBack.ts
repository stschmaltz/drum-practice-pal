import { pathFor } from './songStep';
import { useStepChanges } from './useStepChanges';
import { stepsOfVisit, useRoutineVisit } from './visit';

/** Where a routine's step leads back to, by name, or null on a page that is no step. */
export function useStepBack() {
  const navigation = useRoutineVisit();
  const { snapshot } = useStepChanges();
  const visit = navigation?.visit;
  if (!visit) return null;
  const before = stepsOfVisit(visit, snapshot)[visit.index - 1];
  return {
    label: before?.label ?? 'Routines',
    to: pathFor(before?.song),
    go: () => {
      if (before) navigation.open(visit.index - 1);
      else navigation.leave();
    },
  };
}
