import { IMPORT_KEY } from './importOwner';
import { isUuid } from '@/lib/randomUuid';
import { validatePlan, type RoutineWrite } from './savedRoutine';

export interface ImportProgress {
  writes: RoutineWrite[];
  completed: number;
  failure?: 'missing-target';
}

// Only a confirmed batch survives reload in this tab. Never replay it on mount.
export function rememberImport(owner: string, batch: ImportProgress | null) {
  try {
    if (batch && batch.completed < batch.writes.length)
      sessionStorage.setItem(IMPORT_KEY, JSON.stringify({ owner, ...batch }));
    else sessionStorage.removeItem(IMPORT_KEY);
    return true;
  } catch {
    // With storage disabled, an open preview can still retry from memory.
    return false;
  }
}

export function readImport(owner: string): ImportProgress | null {
  try {
    const raw = sessionStorage.getItem(IMPORT_KEY);
    if (!raw) return null;
    const value: ImportProgress & { owner: string } = JSON.parse(raw);
    const { writes, completed } = value;
    if (
      value.owner !== owner ||
      !Array.isArray(writes) ||
      !Number.isInteger(completed) ||
      completed < 0 ||
      completed >= writes.length
    )
      return null;
    if (
      !writes.every(
        (w) =>
          w.revision === 0 &&
          isUuid(w.id) &&
          isUuid(w.writeId) &&
          validatePlan(w.name, w.steps) === null,
      )
    )
      return null;
    return value.failure === 'missing-target'
      ? { writes, completed, failure: value.failure }
      : { writes, completed };
  } catch {
    return null;
  }
}
