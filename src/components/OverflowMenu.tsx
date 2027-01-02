import { useEffect, useId, useLayoutEffect, useRef, useState, type KeyboardEvent } from 'react';
import { Icon, type IconName } from './icons';
import { menuButtonKey, menuItemKey } from './menuKeys';
import { focusRing, quietButtonClass, quietPressedButtonClass } from './styles';

export interface OverflowMenuItem {
  /** Stable key, and `data-menu-item` for tests. */
  id: string;
  label: string;
  icon: IconName;
  /** Runs after the menu has closed and focus is back on its button. */
  onSelect: () => void;
  /** Shown but not pressable (`aria-disabled`), as the APG keeps disabled items in the arrow order. */
  disabled?: boolean;
  /** Danger text: a destructive item, kept at the end, away from the main action. */
  danger?: boolean;
}

/**
 * Room for a phone's tab bar under an open menu: the scroll margin is where
 * bringing the menu on screen stops, and the empty box after it makes the page
 * long enough to scroll that far.
 */
const clearOfTabBarClass =
  "max-md:scroll-mb-[calc(4.5rem+env(safe-area-inset-bottom))] max-md:after:absolute max-md:after:top-full max-md:after:h-[calc(4.5rem+env(safe-area-inset-bottom))] max-md:after:w-px max-md:after:content-['']";

/**
 * "⋯ More": a menu button holding an item's less-used actions (Material's and
 * the HIG's overflow pattern), so the item's main action stands alone and a
 * destructive one is two presses from it (12 UX pass).
 *
 * The WAI-ARIA menu button pattern: `aria-haspopup="menu"` and
 * `aria-expanded` on the button; Enter or a click opens the menu with focus on
 * its first item, ArrowDown / ArrowUp on the button open it on the first /
 * last; inside, the arrows (wrapping), Home and End move, Escape and Tab close
 * it with focus back on the button (`menuKeys.ts`). A press that begins
 * outside the menu and its button closes it and leaves focus where the press
 * put it. Choosing an item closes the menu, puts focus on the button, then
 * runs the item: an item that replaces the button (Edit's form, Delete's
 * question) moves focus on itself.
 *
 * Not modal, so nothing is made `inert` (unlike `ShortcutOverlay`), and drawn
 * in place rather than in a portal: it hangs under its button inside the
 * item, so it scrolls with the loop panel's sheet and column, which would clip
 * nothing but would leave a portal behind. It hangs from the button's right
 * edge, and the button sits at the end of its row, so the menu lies over the
 * item, inside whatever clips it, at every width.
 *
 * `aboveTabBar` is for a menu in the page itself rather than the loop sheet:
 * at the page's end it would otherwise open behind a phone's fixed tab bar,
 * with nothing left to scroll.
 *
 * `compact`: on a phone, upright or on its side, the button is its dots alone, for a row with
 * no width to spare.
 *
 * `buttonAttributes` are data attributes for focus hand-overs that land on
 * the button (`itemMenuAttributes`, `editButtonAttributes`).
 */
export function OverflowMenu({
  name,
  items,
  compact = false,
  buttonAttributes,
  aboveTabBar = false,
}: {
  /** Read after "More" by screen readers: "More actions for Verse groove". */
  name: string;
  items: readonly OverflowMenuItem[];
  compact?: boolean;
  buttonAttributes?: Record<string, string>;
  aboveTabBar?: boolean;
}) {
  const [open, setOpen] = useState(false);
  // The item to focus once the menu is drawn, at opening only. Moves inside the open menu focus
  // the item directly: a click focuses an item too, so a copy of "the focused item" kept here
  // goes stale, and setting it to the value it still holds would focus nothing.
  const [openingFocus, setOpeningFocus] = useState<number | null>(null);
  const buttonRef = useRef<HTMLButtonElement>(null);
  const menuRef = useRef<HTMLUListElement>(null);
  const itemRefs = useRef<(HTMLButtonElement | null)[]>([]);
  const menuId = useId();

  const openAt = (index: number) => {
    setOpen(true);
    setOpeningFocus(index);
  };
  const close = (returnFocus: boolean) => {
    setOpen(false);
    setOpeningFocus(null);
    if (returnFocus) buttonRef.current?.focus();
  };

  useLayoutEffect(() => {
    if (!open || openingFocus === null) return;
    itemRefs.current[openingFocus]?.focus();
  }, [open, openingFocus]);

  useEffect(() => {
    if (!open) return;
    // Near the foot of the loop sheet the menu hangs below what shows; bring it up. jsdom has no scrollIntoView.
    menuRef.current?.scrollIntoView?.({ block: 'nearest' });
    // Where the press began, not where the click lands: a press begun in the menu and let go
    // outside it is still the menu's (checklist 3, "where a click lands").
    const onPointerDown = (event: PointerEvent) => {
      const target = event.target as Node | null;
      if (menuRef.current?.contains(target) || buttonRef.current?.contains(target)) return;
      setOpen(false);
      setOpeningFocus(null);
    };
    document.addEventListener('pointerdown', onPointerDown);
    return () => document.removeEventListener('pointerdown', onPointerDown);
  }, [open]);

  const onButtonKeyDown = (event: KeyboardEvent) => {
    const result = menuButtonKey(event.key, items.length);
    if (!result) return;
    // Taken: the song page's arrow-key shortcuts skip a press something has handled.
    event.preventDefault();
    openAt(result.index);
  };

  const onMenuKeyDown = (event: KeyboardEvent) => {
    const current = itemRefs.current.findIndex((item) => item === document.activeElement);
    const result = menuItemKey(event.key, Math.max(current, 0), items.length);
    if (!result) return;
    event.preventDefault();
    if (result.kind === 'close') close(true);
    else itemRefs.current[result.index]?.focus();
  };

  return (
    // At the end of its row (ml-auto), the end its menu hangs from: where the item's buttons
    // wrap and More starts a row of its own, a menu anchored to its right edge would otherwise
    // run off the item's left (12 QA after the UX pass, issue 1).
    <div className="relative ml-auto">
      <button
        ref={buttonRef}
        type="button"
        className={`${open ? quietPressedButtonClass : quietButtonClass} ${compact ? 'max-sm:w-touch max-sm:px-0! short:w-touch short:px-0!' : ''}`}
        aria-haspopup="menu"
        aria-expanded={open}
        aria-controls={open ? menuId : undefined}
        {...buttonAttributes}
        onClick={() => (open ? close(true) : openAt(0))}
        onKeyDown={onButtonKeyDown}
      >
        <Icon name="more" className="size-4" />
        <span className={compact ? 'max-sm:sr-only short:sr-only' : undefined}>More</span>
        <span className="sr-only"> actions for {name}</span>
      </button>
      {open && (
        <ul
          ref={menuRef}
          id={menuId}
          role="menu"
          aria-label={`Actions for ${name}`}
          className={`absolute top-full right-0 z-20 mt-1 flex min-w-44 flex-col gap-0.5 rounded-control border border-line-strong bg-raised p-1 shadow-dialog motion-safe:animate-fade-in ${
            aboveTabBar ? clearOfTabBarClass : ''
          }`}
          onKeyDown={onMenuKeyDown}
        >
          {items.map((item, index) => (
            <li key={item.id} role="none">
              <button
                ref={(element) => {
                  itemRefs.current[index] = element;
                }}
                type="button"
                role="menuitem"
                // Out of the Tab order: the arrows move between items, Tab closes the menu.
                tabIndex={-1}
                aria-disabled={item.disabled || undefined}
                data-menu-item={item.id}
                className={`flex min-h-touch w-full items-center gap-2 rounded-control px-3 text-left text-sm ${focusRing} focus-visible:-outline-offset-2 aria-disabled:cursor-not-allowed aria-disabled:opacity-50 ${
                  item.danger ? 'text-danger' : 'text-ink'
                } hover:bg-raised-hover focus:bg-raised-hover`}
                onClick={() => {
                  if (item.disabled) return;
                  close(true);
                  item.onSelect();
                }}
              >
                <Icon name={item.icon} className="size-4" />
                {item.label}
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
