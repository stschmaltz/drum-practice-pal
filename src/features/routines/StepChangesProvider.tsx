import { useLayoutEffect, useState, type ReactNode } from 'react';
import { useNamePractice } from '@/features/freePractice/useFreePractices';
import { useSignedInUser } from '@/lib/auth';
import { movePositionOn } from './routinePosition';
import { StepChanges } from './stepChanges';
import { useRoutineWrite } from './useSavedRoutines';
import { StepChangesContext } from './useStepChanges';

/** Above the players, so a save is heard of whichever screen the run has gone on to. */
export function StepChangesProvider({ children }: { children: ReactNode }) {
  const { id } = useSignedInUser();
  const [store] = useState(() => new StepChanges());
  const { mutateAsync } = useRoutineWrite().write;
  const name = useNamePractice();
  useLayoutEffect(() => {
    store.connect({
      async save(plan) {
        const saved = await mutateAsync({ kind: 'save', plan });
        if (!saved) throw new Error('Nothing saved');
        return saved;
      },
      name,
      landed: (before, saved) => movePositionOn(id, before, saved),
    });
    return () => store.connect(null);
  });
  return <StepChangesContext value={store}>{children}</StepChangesContext>;
}
