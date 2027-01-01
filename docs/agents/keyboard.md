# Keyboard and focus

- Keys are pure rules in `src/features/shortcuts/shortcuts.ts`. A new shortcut is a binding, a help row and a case in `useSongShortcuts`. Space always plays or pauses; text fields and selects keep every key. Ctrl, Cmd and Alt belong to the browser.
- Single-character shortcuts can be turned off per device (WCAG 2.1.4). Space, the arrows and Page Up / Page Down stay on, because pedals send them.
- Everything runs inside the key event, so Space can start audio on iOS. Read the player's state at the press (`getSnapshot()`).
- **One gate per precondition**, in `src/features/player/controlGates.ts`, used by the button, the action and the key alike.
- A key that changes something off screen says so in the page's polite live region (`shortcutAnnouncement`).
- A per-device preference copies `characterKeysPreference.ts`: every `localStorage` call in try/catch, anything unreadable is the default.

## Focus

- When a pressed control leaves the page, focus goes to what stands in for it: `useFocusWhenReady()`, called from the press handler, with the finders in `src/lib/itemFocus.ts` and each feature's `*Focus.ts`. It never pulls back focus the user has moved.
- A control that may be given focus while a write is pending is locked with `aria-disabled` and a refusing handler, never `disabled`.
- A group or form that replaces its opener focuses itself, not its first field, which would bring up a phone's keyboard. With a mouse (`pointerIsFine()`) the first empty field is better.
- A dialog copies `ShortcutOverlay`: a portal, everything behind it `inert`, Tab kept inside, Escape closes, focus back to where it was.
- Test locked controls with `expectLocked` (`src/test/locked.ts`); `toBeDisabled` ignores `aria-disabled`.
