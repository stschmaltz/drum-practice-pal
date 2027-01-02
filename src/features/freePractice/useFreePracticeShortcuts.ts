import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { readCharacterKeysOn } from '@/features/shortcuts/characterKeysPreference';
import { focusKindOfTarget } from '@/features/shortcuts/keyTarget';
import { resolveShortcut, type ShortcutHelpEntry } from '@/features/shortcuts/shortcuts';
import { createSpaceKeyupGuard } from '@/features/shortcuts/spaceKeyup';

/** The click leaves M to the browser. Only a band can play with its click off. */
export const FREE_PRACTICE_SHORTCUTS: readonly ShortcutHelpEntry[] = [
  { actions: ['togglePlay'], label: 'Play or pause' },
  { actions: ['speedUp', 'speedDown'], label: 'Tempo up or down 5 BPM' },
  { actions: ['help'], label: 'Show or hide these shortcuts' },
];

export const BACKING_SHORTCUTS: readonly ShortcutHelpEntry[] = [
  ...FREE_PRACTICE_SHORTCUTS,
  { actions: ['metronome'], label: 'Metronome on or off' },
];

export const FREE_PRACTICE_SHORTCUTS_NOTE = 'Keys do nothing while you type in a field.';

interface FreePracticeShortcutInputs {
  disabled?: boolean;
  /** Space: the page's own Play/Pause, which asks its gate itself. */
  togglePlay: () => void;
  toggleMetronome?: () => void;
  /** Up and down: the page's own step, which asks its gate itself. `direction` is 1 or -1. */
  stepTempo: (direction: 1 | -1) => void;
}

/**
 * The Free practice page's keys: Space, the up and down arrows, `?` and M with a band
 * (`shortcuts.ts` has the keys and the input guard; this is `useSongShortcuts`
 * with a shorter list of bindings). One `keydown` listener on the
 * window for as long as the page is mounted; each key calls the function its
 * control calls, so a key and its button can't disagree. Everything runs
 * inside the key press, so Space can start audio on iOS.
 */
export function useFreePracticeShortcuts({
  disabled,
  togglePlay,
  stepTempo,
  toggleMetronome,
}: FreePracticeShortcutInputs) {
  const [helpOpen, setHelpOpen] = useState(false);
  const openHelp = useCallback(() => setHelpOpen(true), []);
  const closeHelp = useCallback(() => setHelpOpen(false), []);

  // Read by the listener at each press, so it is installed once and never sees an old render.
  const latest = useRef({ togglePlay, stepTempo, toggleMetronome, helpOpen });
  useLayoutEffect(() => {
    latest.current = { togglePlay, stepTempo, toggleMetronome, helpOpen };
  });

  useEffect(() => {
    if (disabled) return;
    // Space's keyup on a button presses it in some browsers even when its keydown was taken.
    const spaceKeyup = createSpaceKeyupGuard();

    const onKeyDown = (event: KeyboardEvent) => {
      spaceKeyup.keydown(event);
      const resolved = resolveShortcut(event, {
        focus: focusKindOfTarget(event.target),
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
        !(action === 'metronome' && latest.current.toggleMetronome) &&
        action !== 'closeHelp'
      ) {
        // A song screen's key with nothing to act on here: the browser's, as if unbound.
        return;
      }
      // The key is ours even when this press does nothing: no page scroll or button press under it.
      event.preventDefault();
      spaceKeyup.taken(event);
      if (!resolved.run) return;
      if (action === 'closeHelp') setHelpOpen(false);
      else if (action === 'help') setHelpOpen((open) => !open);
      else if (action === 'togglePlay') latest.current.togglePlay();
      else if (action === 'metronome') latest.current.toggleMetronome?.();
      else latest.current.stepTempo(action === 'speedUp' ? 1 : -1);
    };

    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('keyup', spaceKeyup.keyup);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('keyup', spaceKeyup.keyup);
    };
  }, [disabled]);

  return { helpOpen, openHelp, closeHelp };
}
