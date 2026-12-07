import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { readCharacterKeysOn } from '@/features/shortcuts/characterKeysPreference';
import {
  focusKindOf,
  resolveShortcut,
  type ShortcutHelpEntry,
} from '@/features/shortcuts/shortcuts';

/**
 * The keys that work on the Free practice page, in its own words: the overlay
 * lists these and nothing else. The song screens' other keys (the metronome,
 * the count-in, the drum toggles, the loop keys) have nothing to act on here,
 * so they are left to the browser.
 */
export const FREE_PRACTICE_SHORTCUTS: readonly ShortcutHelpEntry[] = [
  { actions: ['togglePlay'], label: 'Play or pause' },
  { actions: ['speedUp', 'speedDown'], label: 'Tempo up or down 5 BPM' },
  { actions: ['help'], label: 'Show or hide these shortcuts' },
];

export const FREE_PRACTICE_SHORTCUTS_NOTE = 'Keys do nothing while you type in a field.';

interface FreePracticeShortcutInputs {
  /** Space: the page's own Play/Pause, which asks its gate itself. */
  togglePlay: () => void;
  /** Up and down: the page's own step, which asks its gate itself. `direction` is 1 or -1. */
  stepTempo: (direction: 1 | -1) => void;
}

/**
 * The Free practice page's keys: Space, the up and down arrows and `?`
 * (`shortcuts.ts` has the keys and the input guard; this is `useSongShortcuts`
 * for a page with a metronome and nothing else). One `keydown` listener on the
 * window for as long as the page is mounted; each key calls the function its
 * control calls, so a key and its button can't disagree. Everything runs
 * inside the key press, so Space can start audio on iOS.
 */
export function useFreePracticeShortcuts({ togglePlay, stepTempo }: FreePracticeShortcutInputs) {
  const [helpOpen, setHelpOpen] = useState(false);
  const openHelp = useCallback(() => setHelpOpen(true), []);
  const closeHelp = useCallback(() => setHelpOpen(false), []);

  // Read by the listener at each press, so it is installed once and never sees an old render.
  const latest = useRef({ togglePlay, stepTempo, helpOpen });
  useLayoutEffect(() => {
    latest.current = { togglePlay, stepTempo, helpOpen };
  });

  useEffect(() => {
    // Space's keyup on a button presses it in some browsers even when its keydown was taken.
    let swallowSpaceKeyup = false;

    const onKeyDown = (event: KeyboardEvent) => {
      // Only for the press whose keydown this is (see useSongShortcuts).
      if (event.key === ' ') swallowSpaceKeyup = false;
      const target = event.target instanceof HTMLElement ? event.target : null;
      const resolved = resolveShortcut(event, {
        focus: focusKindOf(
          target && {
            tagName: target.tagName,
            type: target instanceof HTMLInputElement ? target.type : undefined,
            isContentEditable: target.isContentEditable,
            role: target.getAttribute('role'),
          },
        ),
        helpOpen: latest.current.helpOpen,
        characterKeys: readCharacterKeysOn(),
      });
      if (!resolved) return;
      const { action } = resolved;
      if (
        action !== 'togglePlay' &&
        action !== 'speedUp' &&
        action !== 'speedDown' &&
        action !== 'help' &&
        action !== 'closeHelp'
      ) {
        // A song screen's key with nothing to act on here: the browser's, as if unbound.
        return;
      }
      // The key is ours even when this press does nothing: no page scroll or button press under it.
      event.preventDefault();
      if (event.key === ' ') swallowSpaceKeyup = true;
      if (!resolved.run) return;
      if (action === 'closeHelp') setHelpOpen(false);
      else if (action === 'help') setHelpOpen((open) => !open);
      else if (action === 'togglePlay') latest.current.togglePlay();
      else latest.current.stepTempo(action === 'speedUp' ? 1 : -1);
    };
    const onKeyUp = (event: KeyboardEvent) => {
      if (event.key !== ' ' || !swallowSpaceKeyup) return;
      swallowSpaceKeyup = false;
      event.preventDefault();
    };

    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('keyup', onKeyUp);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('keyup', onKeyUp);
    };
  }, []);

  return { helpOpen, openHelp, closeHelp };
}
