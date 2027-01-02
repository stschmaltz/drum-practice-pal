import type { RoutineIdentity } from './savedRoutine';

export interface RoutinePosition {
  routineId: string;
  revision: number;
  stepId: string;
}
const KEY = 'practicepal.routine.position';

function readPosition() {
  try {
    const raw = localStorage.getItem(KEY);
    if (!raw) return null;
    const value: unknown = JSON.parse(raw);
    if (
      !value ||
      typeof value !== 'object' ||
      !('owner' in value) ||
      !('routineId' in value) ||
      !('revision' in value) ||
      !('stepId' in value)
    )
      return null;
    const { owner, routineId, revision, stepId } = value;
    if (
      typeof owner === 'string' &&
      typeof routineId === 'string' &&
      typeof stepId === 'string' &&
      typeof revision === 'number' &&
      Number.isSafeInteger(revision) &&
      revision > 0
    )
      return { owner, routineId, revision, stepId };
  } catch {
    // Private browsing may prohibit storage. Never block direct playback.
  }
  return null;
}

export function positionFor(userId: string): RoutinePosition | null {
  const row = readPosition();
  if (!row || row.owner !== userId) return null;
  return { routineId: row.routineId, revision: row.revision, stepId: row.stepId };
}

export function rememberPosition(owner: string, plan: RoutineIdentity, stepId: string) {
  try {
    localStorage.setItem(
      KEY,
      JSON.stringify({ owner, routineId: plan.id, revision: plan.revision, stepId }),
    );
    return true;
  } catch {
    return false;
  }
}

/** A save from a run leaves the place in it where it was, in the routine as it now is. */
export function movePositionOn(owner: string, before: RoutineIdentity, saved: RoutineIdentity) {
  const position = positionFor(owner);
  if (position?.routineId !== saved.id || position.revision !== before.revision) return;
  rememberPosition(owner, saved, position.stepId);
}

export function clearPosition(owner?: string, routineId?: string) {
  if (owner && positionFor(owner)?.routineId !== routineId) return;
  try {
    localStorage.removeItem(KEY);
  } catch {
    /* Nothing readable on this device. */
  }
}

export function checkPositionOwner(userId: string | null) {
  if (!userId || readPosition()?.owner !== userId) clearPosition();
  const last = lastPlayedRaw();
  if (last && lastPlayedOf(last, userId) === null) {
    try {
      localStorage.removeItem(LAST_KEY);
    } catch {
      /* Nothing readable on this device. */
    }
  }
}

/**
 * The routine played last on this device, and the day. The server keeps which days a
 * routine had, not the order within one: A, then B, then A again is known only here.
 */
export interface LastPlayed {
  routineId: string;
  day: string;
}
const LAST_KEY = 'practicepal.routine.last';
const listeners = new Set<() => void>();

export function rememberLastPlayed(owner: string, { routineId, day }: LastPlayed) {
  try {
    localStorage.setItem(LAST_KEY, JSON.stringify({ owner, routineId, day }));
  } catch {
    // The days alone give the order.
  }
  for (const listener of listeners) listener();
}

/** As it is stored, which is equal for as long as nothing has changed. */
export function lastPlayedRaw(): string | null {
  try {
    return localStorage.getItem(LAST_KEY);
  } catch {
    return null;
  }
}

export function lastPlayedOf(raw: string | null, userId: string | null): LastPlayed | null {
  try {
    const last = JSON.parse(raw ?? 'null') as Partial<LastPlayed & { owner: string }> | null;
    if (!last || last.owner !== userId) return null;
    const { routineId, day } = last;
    return typeof routineId === 'string' && typeof day === 'string' ? { routineId, day } : null;
  } catch {
    return null;
  }
}

export function watchLastPlayed(onChange: () => void) {
  listeners.add(onChange);
  return () => void listeners.delete(onChange);
}
