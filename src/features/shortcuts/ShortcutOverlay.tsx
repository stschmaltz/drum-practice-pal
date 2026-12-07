import { useEffect, useId, useRef } from 'react';
import { createPortal } from 'react-dom';
import { Icon } from '@/components/icons';
import { ghostButtonClass, sectionHeadingClass } from '@/components/styles';
import { characterKeysLabel, shortcutHelp, type ShortcutHelpEntry } from './shortcuts';
import { useCharacterKeysOn } from './useCharacterKeysOn';

/**
 * The `?` overlay: every shortcut and its keys. Modal while open: focus moves
 * to its Close button and stays inside, Escape or a click outside closes it,
 * and focus goes back to where it was. The page's shortcuts are off meanwhile
 * (`resolveShortcut` with `helpOpen`), apart from `?` and Escape, which the
 * page's own listener turns into closing it when focus isn't in the dialog.
 * With this device's single-letter shortcuts off it lists only the keys that
 * still work, says so, and points to Settings (`?` doesn't open or close it then).
 *
 * It is drawn straight into `<body>` so the rest of the page can be made
 * `inert` while it is open: clicks, Tab and screen readers can't reach what
 * is behind it, wherever focus is. A click on its text leaves focus on
 * `<body>`, outside the dialog, so Tab is also kept on Close from the document.
 *
 * `entries` and `note` are for a screen where only some of the keys work
 * (Free practice): it lists what does, and says nothing of loops.
 */
export function ShortcutOverlay({ open, ...overlay }: OverlayProps & { open: boolean }) {
  if (!open) return null;
  return <OpenOverlay {...overlay} />;
}

interface OverlayProps {
  onClose: () => void;
  /** The rows to list; the song screens' when absent. */
  entries?: readonly ShortcutHelpEntry[];
  /** The line under the rows; the song screens' (fields, and the pedal's loop keys) when absent. */
  note?: string;
}

/** Under the song screens' rows. */
const SONG_SHORTCUTS_NOTE =
  'Keys do nothing while you type in a field. A page-turner pedal that sends Page Up and Page Down, or the arrow keys, switches loops.';

function OpenOverlay({ onClose, entries, note = SONG_SHORTCUTS_NOTE }: OverlayProps) {
  const titleId = useId();
  const characterKeys = useCharacterKeysOn();
  const closeRef = useRef<HTMLButtonElement>(null);
  // A press that starts in the dialog and is let go outside (selecting its text)
  // clicks the element both ends share, the backdrop: only a press begun there closes.
  const pressStartedOutside = useRef(false);

  const backdropRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const returnTo = document.activeElement;
    const madeInert = makeOthersInert(backdropRef.current);
    closeRef.current?.focus();

    const onKeyDown = (event: KeyboardEvent) => {
      // Close is the only control inside, so Tab has nowhere else to go, from wherever focus is.
      if (event.key !== 'Tab') return;
      event.preventDefault();
      closeRef.current?.focus();
    };
    document.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('keydown', onKeyDown);
      // Before focusing: an inert element can't take focus.
      for (const element of madeInert) element.removeAttribute('inert');
      // Back to the control that had it, if it is still on the page.
      if (returnTo instanceof HTMLElement && returnTo.isConnected) returnTo.focus();
    };
  }, []);

  return createPortal(
    <div
      ref={backdropRef}
      className="fixed inset-0 z-30 flex items-center justify-center bg-scrim/80 p-4 motion-safe:animate-fade-in"
      onMouseDown={(event) => {
        pressStartedOutside.current = event.target === event.currentTarget;
      }}
      onClick={(event) => {
        if (event.target === event.currentTarget && pressStartedOutside.current) onClose();
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        className="flex max-h-full w-full max-w-md flex-col gap-4 overflow-y-auto rounded-card border border-line-strong bg-surface p-5 shadow-dialog"
        onKeyDown={(event) => {
          if (event.key !== 'Escape') return;
          event.preventDefault();
          onClose();
        }}
      >
        {/* Close first, at the top: focus goes to it on open, and on a landscape phone
            the dialog scrolls to what has focus, so a Close at the end hid the title. */}
        <div className="flex items-center justify-between gap-3">
          <h2 id={titleId} className={`flex items-center gap-2 ${sectionHeadingClass}`}>
            <Icon name="keyboard" className="text-brand" />
            Keyboard shortcuts
          </h2>
          <button ref={closeRef} type="button" className={ghostButtonClass} onClick={onClose}>
            <Icon name="close" />
            Close
          </button>
        </div>
        <dl className="flex flex-col divide-y divide-line text-sm">
          {shortcutHelp({ characterKeys, entries }).map((row) => (
            <div key={row.label} className="flex items-baseline justify-between gap-4 py-2">
              <dt className="text-ink">{row.label}</dt>
              {/* At most half the row, so a narrow phone wraps the keys instead of squeezing the label. */}
              <dd className="flex max-w-[50%] flex-wrap justify-end gap-1">
                {row.keys.map((key) => (
                  <kbd
                    key={key}
                    className="rounded border border-line-strong border-b-2 bg-raised px-1.5 py-0.5 font-mono text-xs whitespace-nowrap text-ink"
                  >
                    {key}
                  </kbd>
                ))}
              </dd>
            </div>
          ))}
        </dl>
        {!characterKeys && (
          <p className="text-sm text-ink">
            Single-letter shortcuts ({characterKeysLabel()}) are off on this device. Turn them on in
            Settings.
          </p>
        )}
        <p className="text-sm text-ink-muted">{note}</p>
      </div>
    </div>,
    document.body,
  );
}

/**
 * Sets `inert` on every element beside the overlay in `<body>` that hasn't it
 * already, and returns those, so closing takes off only what opening put on.
 */
function makeOthersInert(overlay: HTMLElement | null): HTMLElement[] {
  const parent = overlay?.parentElement;
  if (!overlay || !parent) return [];
  const madeInert: HTMLElement[] = [];
  for (const element of parent.children) {
    if (element === overlay || !(element instanceof HTMLElement)) continue;
    if (element.hasAttribute('inert')) continue;
    element.setAttribute('inert', '');
    madeInert.push(element);
  }
  return madeInert;
}
