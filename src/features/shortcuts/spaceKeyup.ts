/**
 * Space's keyup on a focused button presses it in some browsers even when the
 * page took (cancelled) its keydown, so a screen whose Space is play/pause
 * cancels that keyup too. One guard for every screen's key listener, because
 * its rule was learnt from a bug (checklist 3, "The other half never comes"):
 * a keyup that goes to another window is never heard, and a flag left set by
 * it cancelled the next Space the page had left alone (the shortcut list's
 * Close). So the flag is for one press only: every new keydown clears it.
 *
 * In a `keydown` listener call `keydown(event)` first, whatever the key, and
 * `taken(event)` once the page has cancelled the event; `keyup` is the
 * `keyup` listener.
 */
export function createSpaceKeyupGuard() {
  let swallow = false;
  return {
    /** A new press: whatever the last one left behind is dropped. */
    keydown(event: Pick<KeyboardEvent, 'key'>): void {
      if (event.key === ' ') swallow = false;
    },
    /** The page took this keydown; if it was Space, its keyup is the page's too. */
    taken(event: Pick<KeyboardEvent, 'key'>): void {
      if (event.key === ' ') swallow = true;
    },
    /** Cancels the keyup of a Space that was taken, once. */
    keyup(event: Pick<KeyboardEvent, 'key' | 'preventDefault'>): void {
      if (event.key !== ' ' || !swallow) return;
      swallow = false;
      event.preventDefault();
    },
  };
}
