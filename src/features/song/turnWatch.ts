/**
 * How long after the window's width changed a drawing of the score still
 * counts as that turn's. alphaTab lays the score out again a moment after a
 * resize (when its box's width changed); a drawing later than this is for
 * something else (a loop's bars, a layout chosen), and the window is the
 * user's by then.
 */
export const TURN_REDRAW_WAIT_MS = 2000;

/**
 * Tells a turn of the device from any other resize, and the score's redraw
 * for that turn from any other redraw, so the score box is brought back on
 * screen exactly when a turn has moved it and never otherwise. Pure: fed the
 * `resize` and `rendered` events as they come, with the time.
 *
 * A turn is a change of the window's width, read from the window itself. Not
 * the layout (`useLayout` only changes at 768 px, and a 320 px phone on its
 * side is 640 px wide), and not a change of height alone: a phone's toolbar
 * sliding away as the user scrolls must not pull the window back to the score.
 *
 * After a turn the page is laid out twice: at once by the stylesheet, and
 * again when alphaTab has drawn the score for the new width, which below
 * 768 px changes the box's height. Each wants the box brought on screen, the
 * second only once, and only if it comes soon.
 */
export function createTurnWatch(width: number) {
  let lastWidth = width;
  let turnedAt: number | null = null;
  return {
    /** The window resized to `nextWidth`: whether that was a turn. */
    resized(nextWidth: number, now: number): boolean {
      if (nextWidth === lastWidth) return false;
      lastWidth = nextWidth;
      turnedAt = now;
      return true;
    },
    /** The score was drawn again: whether it was for a turn not yet answered. */
    rendered(now: number): boolean {
      if (turnedAt === null) return false;
      const forTheTurn = now - turnedAt <= TURN_REDRAW_WAIT_MS;
      turnedAt = null;
      return forTheTurn;
    },
  };
}
