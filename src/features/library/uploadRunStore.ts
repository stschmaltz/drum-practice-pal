/**
 * The run of uploads under way, or its report, per user. In memory only, and
 * outside the page: a run carries on when the Songs page is left, so its
 * progress and its ending have to be there on the way back. Leaving stopped
 * nothing for one file, and with sixty a failure that nobody was on the page
 * to see would otherwise go unsaid.
 */
import {
  canCancel,
  canForget,
  isRunning,
  retryRun,
  startRun,
  stopRun,
  type PickedFile,
  type UploadRun,
} from './uploadRun';

/** One go of a run. The driver holds on to its own, so a later run is never written to by an earlier one. */
export interface UploadSlot {
  run: UploadRun;
  readonly controller: AbortController;
}

const slots = new Map<string, UploadSlot>();
const listeners = new Set<() => void>();
const pagesShowing = new Map<string, number>();

function changed(): void {
  for (const listener of [...listeners]) listener();
}

export function subscribeUploadRuns(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function uploadRunOf(userId: string): UploadRun | null {
  return slots.get(userId)?.run ?? null;
}

export function updateSlot(slot: UploadSlot, next: (run: UploadRun) => UploadRun): void {
  const run = next(slot.run);
  if (run === slot.run) return;
  slot.run = run;
  changed();
}

function openSlot(userId: string, run: UploadRun): UploadSlot {
  const slot = { run, controller: new AbortController() };
  slots.set(userId, slot);
  changed();
  return slot;
}

/** Null when there is nothing to upload or a run is under way: asked here, at the press, not of the last render. */
export function startUploadRun(userId: string, picked: readonly PickedFile[]): UploadSlot | null {
  if (picked.length === 0 || isRunning(uploadRunOf(userId))) return null;
  return openSlot(userId, startRun(picked));
}

/** The files that can succeed this time, again. Null when none can, or a run is under way. */
export function retryUploadRun(userId: string): UploadSlot | null {
  const run = uploadRunOf(userId);
  if (run === null || isRunning(run)) return null;
  const again = retryRun(run);
  return isRunning(again) ? openSlot(userId, again) : null;
}

/** The current file by uploadSong's rule (honoured until its insert starts); none of the rest is started. */
export function cancelUploadRun(userId: string): void {
  const slot = slots.get(userId);
  if (!slot || !canCancel(slot.run)) return;
  slot.controller.abort();
  updateSlot(slot, (run) => stopRun(run, 'cancelled'));
}

/** Puts the report away; a run under way stays. */
export function dismissUploadRun(userId: string): void {
  if (isRunning(uploadRunOf(userId))) return;
  if (slots.delete(userId)) changed();
}

/**
 * The page that draws the run is up; returns what to call as it goes. A
 * report left with nothing to act on isn't shown again; one with files that
 * weren't added waits for Dismiss. In a microtask, so StrictMode's rehearsed
 * unmount drops nothing.
 */
export function showingUploadRun(userId: string): () => void {
  pagesShowing.set(userId, (pagesShowing.get(userId) ?? 0) + 1);
  return () => {
    pagesShowing.set(userId, (pagesShowing.get(userId) ?? 1) - 1);
    queueMicrotask(() => {
      const run = uploadRunOf(userId);
      if ((pagesShowing.get(userId) ?? 0) === 0 && run && canForget(run)) dismissUploadRun(userId);
    });
  };
}

/** For tests: no test starts with another's run. */
export function resetUploadRuns(): void {
  slots.clear();
  pagesShowing.clear();
  changed();
}
