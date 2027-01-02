import { createContext, useContext, useSyncExternalStore } from 'react';
import { StepChanges } from './stepChanges';

/** Without the provider a change still holds for the run. It just has nowhere to be saved. */
export const StepChangesContext = createContext(new StepChanges());

/** What has been changed in the run being played, redrawn as it changes. */
export function useStepChanges() {
  const store = useContext(StepChangesContext);
  const snapshot = useSyncExternalStore(store.subscribe, store.getSnapshot);
  return { store, snapshot };
}
