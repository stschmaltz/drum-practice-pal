/**
 * Where a routine's run is in the browser's history, as pure rules. Each step opened is an
 * entry of its own, so Back and Forward walk the steps. The run itself is kept here, in
 * memory: an entry holds only ids and a number, never an instruction.
 *
 * `spots` mirrors the history from the page the run was started on. A page that is no step
 * of the run (Stats, a song opened on purpose) is a spot with no index.
 */
import type { FreeSession } from '@/features/practice/freeSessions';
import type { RoutineIdentity, RoutineWrite } from './savedRoutine';
import type { RoutineStep } from './routine';

export interface RunMemory {
  id: string;
  /** As planned. What was changed while playing lies over them (`stepsOfVisit`). */
  steps: readonly RoutineStep[];
  saved?: RoutineIdentity;
  /** The ready-made exercise, which is thrown away at the end. */
  riff?: RoutineWrite;
  /** A saved run crossing players leaves the separate in-memory draft untouched. */
  draftSteps?: readonly RoutineStep[];
  /** Trying a draft across players keeps its retry identity without recording a saved run. */
  draftEdit?: { editor: RoutineIdentity; previousWrite: RoutineWrite | null };
  /** The step open now, or the last one that was. */
  index: number;
  /** A free session can still be entering the outbox when the next screen opens. */
  pending: readonly FreeSession[];
  /** It was started from the routines, so the way back from its first step is to them. */
  fromLibrary: boolean;
  /** Its routine was saved or deleted from the library while it was open: gone once left. */
  over?: boolean;
}

/** A step the screen is open on. */
export interface RoutineVisit extends RunMemory {
  /** Its history entry. Coming back to it is the same entry, opened afresh. */
  entry: string;
  /** Only Retry carries time into the next player for this occurrence. */
  retryMs?: number;
}

/** What a history entry says of itself. */
export interface Place {
  routine: string;
  entry: string;
  step: number;
}

interface Spot {
  id: string;
  index: number | null;
}

/** What an ended run leaves the metronome's page: its draft, and the metronome on show. */
interface Left {
  run: string;
  steps: readonly RoutineStep[];
  draftEdit: RunMemory['draftEdit'];
  pending: RunMemory['pending'];
  seen: boolean;
}

export interface Trail {
  run: RunMemory | null;
  spots: readonly Spot[];
  at: number;
  home: string | null;
  retry: { entry: string; ms: number } | null;
  left: Left | null;
}

/** What to ask of the browser to get there. */
export type Go = { back: number } | { replace: boolean };

export const NO_TRAIL: Trail = { run: null, spots: [], at: 0, home: null, retry: null, left: null };

export function placeOf(state: unknown): Place | null {
  if (typeof state !== 'object' || state === null) return null;
  const { routine, entry, step } = state as Partial<Record<keyof Place, unknown>>;
  return typeof routine === 'string' && typeof entry === 'string' && typeof step === 'number'
    ? { routine, entry, step }
    : null;
}

/** The step on screen, or null while another page is. */
export function visitOf({ run, spots, at, retry }: Trail): RoutineVisit | null {
  const spot = spots[at];
  if (!run || !spot || spot.index === null) return null;
  return {
    ...run,
    index: spot.index,
    entry: spot.id,
    retryMs: retry?.entry === spot.id ? retry.ms : undefined,
  };
}

export const isAtHome = ({ run, spots, at, home }: Trail) =>
  !!run && home !== null && spots[at]?.id === home;

/** A new run, from the page with this id. The one before it is forgotten. */
export function begin(run: RunMemory, home: string, entry: string): Trail {
  return {
    ...NO_TRAIL,
    run,
    home,
    spots: [
      { id: home, index: null },
      { id: entry, index: run.index },
    ],
    at: 1,
  };
}

/**
 * Opens a step: Next, a choice of step, or the way back in from another page. The entry
 * behind is used where it is that step, so Previous and Back leave the same history. The
 * step that is open is opened afresh in its own place.
 */
export function open(
  trail: Trail,
  index: number,
  entry: string,
  retryMs?: number,
): { trail: Trail; go: Go } {
  const { spots, at } = trail;
  const here = spots[at]?.index ?? null;
  const run = trail.run && { ...trail.run, index };
  const spot = { id: entry, index };
  if (here === index) {
    const retry = retryMs === undefined ? null : { entry, ms: retryMs };
    const replaced = spots.map((old, i) => (i === at ? spot : old));
    return { trail: { ...trail, run, retry, spots: replaced }, go: { replace: true } };
  }
  if (here !== null && index === here - 1 && spots[at - 1]?.index === index)
    return { trail: { ...trail, run, retry: null, at: at - 1 }, go: { back: 1 } };
  return {
    trail: { ...trail, run, retry: null, spots: [...spots.slice(0, at + 1), spot], at: at + 1 },
    go: { replace: false },
  };
}

/** Out to where the run was started, which stays in memory: the first step's way back. */
export function goHome(trail: Trail): { trail: Trail; go: Go } | null {
  const { spots, at, home } = trail;
  return home !== null && spots[at - 1]?.id === home
    ? { trail: { ...trail, at: at - 1, retry: null }, go: { back: 1 } }
    : null;
}

/**
 * The run is over. Its entries are stepped out of where they lead straight back to its
 * start, so that Back never walks through a routine that has ended.
 */
export function finish(trail: Trail, draft: readonly RoutineStep[]): { trail: Trail; go: Go } {
  const { run, spots, at, home } = trail;
  let start = at;
  while (start > 0 && spots[start]?.index !== null) start -= 1;
  const left = run && {
    run: run.id,
    steps: draft,
    draftEdit: run.draftEdit,
    pending: run.pending,
    seen: false,
  };
  return {
    trail: { ...NO_TRAIL, left },
    go: spots[start]?.id === home && start < at ? { back: at - start } : { replace: true },
  };
}

/**
 * The library saved or deleted this routine, so its steps are not to be gone back to. The
 * answer can come on any page, and after the drummer has gone back in: an open step stays.
 */
export function forget(trail: Trail, planId: string): Trail {
  const { run } = trail;
  if (!run) return trail;
  const draftOf = run.draftEdit?.editor.id === planId;
  const itsOwn = run.saved ? run.saved.id === planId : draftOf && !run.riff;
  if (itsOwn) return visitOf(trail) ? { ...trail, run: { ...run, over: true } } : NO_TRAIL;
  return draftOf ? { ...trail, run: { ...run, draftEdit: undefined, draftSteps: [] } } : trail;
}

/** The browser is somewhere else: a link, Back or Forward, or the end of a move made here. */
export function arrive(
  trail: Trail,
  key: string,
  place: Place | null,
  type: 'POP' | 'PUSH' | 'REPLACE',
): Trail {
  if (!trail.run) {
    if (!trail.left) return trail;
    return { ...trail, left: trail.left.seen ? null : { ...trail.left, seen: true } };
  }
  const ours = place?.routine === trail.run.id ? place : null;
  const spot: Spot = { id: ours?.entry ?? key, index: ours?.step ?? null };
  if (trail.run.over && !ours) return NO_TRAIL;
  const { spots } = trail;
  const found = spots.findIndex(({ id }) => id === spot.id);
  if (type === 'POP') {
    const at = Math.max(found, 0);
    const walked = found < 0 ? { spots: [spot], home: null } : {};
    const index = (found < 0 ? spot : spots[at])?.index ?? trail.run.index;
    return { ...trail, ...walked, at, retry: null, run: { ...trail.run, index } };
  }
  // A move made here is on the trail from its press.
  if (found >= 0) return trail;
  if (type === 'PUSH')
    return {
      ...trail,
      spots: [...spots.slice(0, trail.at + 1), spot],
      at: trail.at + 1,
      retry: null,
    };
  const replaced = spots[trail.at];
  return {
    ...trail,
    spots: spots.map((old) => (old === replaced ? spot : old)),
    home: replaced?.id === trail.home ? spot.id : trail.home,
  };
}
