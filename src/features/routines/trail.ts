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
  /** The step's editor is open over it, on a history entry of its own that Back closes. */
  panel: boolean;
  /** Come back to by Back or Forward, not opened by a press. */
  returned: boolean;
}

/** What a history entry says of itself. */
export interface Place {
  routine: string;
  entry: string;
  step: number;
  panel?: true;
}

interface Spot {
  id: string;
  index: number | null;
  panel?: true;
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
  returned: boolean;
  left: Left | null;
}

/** What to ask of the browser to get there. `to` is the entry it then stands on. */
export type Go = { back: number; to: string } | { replace: boolean };

/** Where the trail goes, and how the browser follows. */
export interface Move {
  trail: Trail;
  go: Go;
}

export const NO_TRAIL: Trail = {
  run: null,
  spots: [],
  at: 0,
  home: null,
  retry: null,
  returned: false,
  left: null,
};

export function placeOf(state: unknown): Place | null {
  if (typeof state !== 'object' || state === null) return null;
  const { routine, entry, step, panel } = state as Partial<Record<keyof Place, unknown>>;
  return typeof routine === 'string' && typeof entry === 'string' && typeof step === 'number'
    ? { routine, entry, step, ...(panel === true && { panel }) }
    : null;
}

/** The entry of the step itself, under its editor where that is open. */
function stepSpot({ spots, at }: Trail) {
  const spot = spots[at];
  const under = spots[at - 1];
  const panel = !!spot?.panel && under?.index === spot.index && !under.panel;
  return { spot: panel ? under : spot, panel };
}

/** The step on screen, or null while another page is. */
export function visitOf(trail: Trail): RoutineVisit | null {
  const { run, retry, returned } = trail;
  const { spot, panel } = stepSpot(trail);
  if (!run || !spot || spot.index === null) return null;
  return {
    ...run,
    index: spot.index,
    entry: spot.id,
    retryMs: retry?.entry === spot.id ? retry.ms : undefined,
    panel,
    returned,
  };
}

/** What the browser's entry is to say of the place the trail is at. */
export function placeAt({ run, spots, at }: Trail): Place | null {
  const spot = spots[at];
  if (!run || !spot || spot.index === null) return null;
  return {
    routine: run.id,
    entry: spot.id,
    step: spot.index,
    ...(spot.panel && { panel: true as const }),
  };
}

export const isAtHome = ({ run, spots, at, home }: Trail) =>
  !!run && home !== null && spots[at]?.id === home;

/** A new run, from the page with this id. The one before it is forgotten. */
export function begin(run: RunMemory, home: string, entry: string): Move {
  const spots = [
    { id: home, index: null },
    { id: entry, index: run.index },
  ];
  return { trail: { ...NO_TRAIL, run, home, spots, at: 1 }, go: { replace: false } };
}

const push = (trail: Trail, spot: Spot): Trail => ({
  ...trail,
  spots: [...trail.spots.slice(0, trail.at + 1), spot],
  at: trail.at + 1,
  returned: false,
});

function back(trail: Trail, by: number, returned = true): Move {
  const at = trail.at - by;
  return {
    trail: { ...trail, at, returned },
    go: { back: by, to: trail.spots[at]?.id ?? '' },
  };
}

/**
 * Opens a step: Next, a choice of step, or the way back in from another page. The entry
 * behind is used where it is that step, so Previous and Back leave the same history. The
 * step that is open is opened afresh in its own place. Its editor is closed first.
 */
export function open(trail: Trail, index: number, entry: string, retryMs?: number): Move {
  const { spots, at } = trail;
  const here = spots[at]?.index ?? null;
  const now = { ...trail, retry: null, run: trail.run && { ...trail.run, index } };
  const spot = { id: entry, index };
  if (here === index) {
    const retry = retryMs === undefined ? null : { entry, ms: retryMs };
    const replaced = spots.map((old, i) => (i === at ? spot : old));
    return { trail: { ...now, retry, returned: false, spots: replaced }, go: { replace: true } };
  }
  if (here !== null && index === here - 1 && spots[at - 1]?.index === index) return back(now, 1);
  return { trail: push(now, spot), go: { replace: false } };
}

/** The step's editor opens on an entry of its own, so Back closes it and leaves the step. */
export function openPanel(trail: Trail, entry: string): Move | null {
  const { spot, panel } = stepSpot(trail);
  if (!trail.run || panel || spot?.index == null) return null;
  return {
    trail: push(trail, { id: entry, index: spot.index, panel: true }),
    go: { replace: false },
  };
}

export const closePanel = (trail: Trail): Move | null =>
  stepSpot(trail).panel ? back(trail, 1, false) : null;

/** Out to where the run was started, which stays in memory: the first step's way back. */
export function goHome(trail: Trail): Move | null {
  const { spots, at, home } = trail;
  return home !== null && spots[at - 1]?.id === home ? back({ ...trail, retry: null }, 1) : null;
}

/**
 * The run is over. Its entries are stepped out of where they lead straight back to its
 * start, so that Back never walks through a routine that has ended.
 */
export function finish(trail: Trail, draft: readonly RoutineStep[]): Move {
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
  const direct = home !== null && spots[start]?.id === home && start < at;
  return {
    trail: { ...NO_TRAIL, left },
    go: direct ? { back: at - start, to: home } : { replace: true },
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

/**
 * The entry the browser stands on, whoever brought it there. It is always right: wherever
 * the trail was, it goes to that entry. The same trail comes back where it was there already.
 */
export function arrive(
  trail: Trail,
  key: string,
  place: Place | null,
  type: 'POP' | 'PUSH' | 'REPLACE',
): Trail {
  const { run, spots } = trail;
  if (!run) {
    if (!trail.left) return trail;
    return { ...trail, left: trail.left.seen ? null : { ...trail.left, seen: true } };
  }
  const ours = place?.routine === run.id ? place : null;
  const spot: Spot = {
    id: ours?.entry ?? key,
    index: ours?.step ?? null,
    ...(ours?.panel && { panel: true as const }),
  };
  if (run.over && !ours) return NO_TRAIL;
  const found = spots.findIndex(({ id }) => id === spot.id);
  if (found >= 0) {
    const index = spots[found]?.index ?? run.index;
    // Its editor closing, or the address rewritten in place, opens no step.
    const moved = { ...trail, at: found, run: index === run.index ? run : { ...run, index } };
    const another = visitOf(moved)?.entry !== visitOf(trail)?.entry;
    const returned = type === 'POP' && (another || (trail.returned && found === trail.at));
    if (found === trail.at && returned === trail.returned) return trail;
    return { ...moved, returned, retry: another ? null : trail.retry };
  }
  if (type === 'PUSH') return { ...push(trail, spot), retry: null };
  if (type === 'REPLACE') {
    const replaced = spots[trail.at];
    return {
      ...trail,
      spots: spots.map((old) => (old === replaced ? spot : old)),
      home: replaced?.id === trail.home ? spot.id : trail.home,
    };
  }
  // Back or Forward past everything the trail holds.
  return {
    ...trail,
    run: { ...run, index: spot.index ?? run.index },
    spots: [spot],
    at: 0,
    home: null,
    retry: null,
    returned: true,
  };
}
