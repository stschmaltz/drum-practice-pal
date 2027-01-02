import { useLayoutEffect, useRef, type RefObject } from 'react';

/**
 * Closing the step's editor takes the button pressed with it: focus goes back to Change.
 * Call it before the effect that focuses a new step's heading, which then has the last word.
 */
export function useEditorFocus(open: boolean, button: RefObject<HTMLButtonElement | null>) {
  const was = useRef(open);
  useLayoutEffect(() => {
    const closed = was.current && !open;
    was.current = open;
    if (closed) button.current?.focus({ preventScroll: true });
  }, [open, button]);
}
