import { useLayoutEffect, useRef, type FocusEvent } from 'react';
import { findUploadPicker } from './uploadPicker';
import { isRunning, type UploadRun } from './uploadRun';

/** What of a run is on show: a file by itself has its own lines, several share a card. */
type RunShape = 'none' | 'single' | 'progress' | 'report';

function shapeOf(run: UploadRun | null): RunShape {
  if (run === null) return 'none';
  if (run.files.length === 1) return isRunning(run) ? 'single' : 'none';
  return isRunning(run) ? 'progress' : 'report';
}

/**
 * Cancel, "Try again" and Dismiss each leave the page by what they start, and
 * Cancel also by the run ending on its own, or by a file by itself becoming one
 * of several. If that took focus with it, what stands in its place gets it: the
 * report, the run's Cancel, or the upload's picker. Focus that is anywhere else
 * is left alone. The go counts too: files dropped offline make one report
 * another's in the same place.
 *
 * The root goes round everything the run is drawn in, both ways of drawing it:
 * a control outside it would be lost unheard.
 */
export function useFocusKeptInRun(run: UploadRun | null) {
  const root = useRef<HTMLDivElement>(null);
  const lastFocused = useRef<HTMLElement | null>(null);
  const shape = shapeOf(run);
  const go = run?.go;
  useLayoutEffect(() => {
    const last = lastFocused.current;
    if (!last || last.isConnected) return;
    lastFocused.current = null;
    const active = document.activeElement;
    if (active !== null && active !== document.body) return;
    const next =
      shape === 'none'
        ? findUploadPicker()
        : root.current?.querySelector<HTMLElement>(`[data-run-focus="${shape}"]`);
    next?.focus({ preventScroll: true });
  }, [shape, go]);
  return {
    root,
    onFocus: (event: FocusEvent) => {
      if (event.target instanceof HTMLElement) lastFocused.current = event.target;
    },
    // Given up while the control was there (a tap elsewhere), it isn't lost to the run. Another
    // window coming to the front is no such thing: the control is still the page's active one.
    onBlur: (event: FocusEvent) => {
      if (event.target.isConnected && document.activeElement !== event.target) {
        lastFocused.current = null;
      }
    },
  };
}
