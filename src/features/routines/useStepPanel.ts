import { useLayoutEffect, useRef, useState } from 'react';
import { useRoutineVisit } from './visit';

/**
 * Whether a step's editor is open, and on its choices. It has a history entry of its own,
 * as a panel on a phone does, so Back closes it with the step playing on, and Forward opens
 * it again. `step` names the step opened: another one never starts with an editor open.
 */
export function useStepPanel(step: unknown) {
  const navigation = useRoutineVisit();
  const inHistory = !!navigation?.visit?.panel;
  const [opened, setOpened] = useState<{ step: unknown; swapping: boolean } | null>(
    inHistory ? { step, swapping: false } : null,
  );
  const was = useRef(inHistory);
  useLayoutEffect(() => {
    if (was.current === inHistory) return;
    was.current = inHistory;
    // By a press here it is so already. By the browser's Back or Forward it follows.
    setOpened((now) => (inHistory ? (now ?? { step, swapping: false }) : null));
  }, [inHistory, step]);
  const panel = opened?.step === step ? opened : null;
  return {
    panel,
    open(swapping: boolean) {
      setOpened({ step, swapping });
      navigation?.openPanel();
    },
    close() {
      setOpened(null);
      navigation?.closePanel();
    },
  };
}
