/**
 * Where focus goes around "Add practice" (Unit 22). The form replaces the
 * button that opened it and focuses itself on mount; Cancel and a save hand
 * focus back to that button, which also takes it when the last entry of
 * "Added by you" is deleted. The empty Stats page and the full one each draw
 * an opener, and the finder takes whichever is on the page.
 */
const OPENER = 'data-add-practice';

export const addPracticeAttributes = { [OPENER]: '' };

export function findAddPractice(): HTMLElement | null {
  const button = document.querySelector<HTMLButtonElement>(`[${OPENER}]`);
  // A disabled button (offline) can't take focus; the wait then ends with nothing moved.
  return button && !button.disabled ? button : null;
}
