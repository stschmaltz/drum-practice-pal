import { focusKindOf, type FocusKind } from './shortcuts';

/**
 * What the element a key event was aimed at does with keys of its own
 * (`focusKindOf`), read off the DOM. shortcuts.ts stays free of the DOM, so
 * its rules are tested as tables; every screen's `keydown` listener asks here,
 * so no two screens guard their fields differently.
 */
export function focusKindOfTarget(target: EventTarget | null): FocusKind {
  const element = target instanceof HTMLElement ? target : null;
  return focusKindOf(
    element && {
      tagName: element.tagName,
      type: element instanceof HTMLInputElement ? element.type : undefined,
      isContentEditable: element.isContentEditable,
      role: element.getAttribute('role'),
    },
  );
}
