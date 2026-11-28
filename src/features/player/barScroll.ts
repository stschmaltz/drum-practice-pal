/**
 * Where the score box has to scroll to so a bar can be read, for the times
 * alphaTab doesn't scroll itself: it only follows the cursor while playing,
 * and a loop picked while paused, or about to be counted in, starts on a bar
 * that may be anywhere. Pure, typed against the bounds fields it reads (see
 * barHitTest.ts).
 */
import type { Rect, SystemBoundsLike } from './barHitTest';

/** The part of a scroll box's content on show: its scroll offsets and inner size. */
export interface ScrollView {
  left: number;
  top: number;
  width: number;
  height: number;
}

export interface ScrollTarget {
  left: number;
  top: number;
}

/** Layout and scroll positions come in fractions of a pixel; a bar that close to the edge is in view. */
const EDGE_TOLERANCE_PX = 1;

/** A stretch along one axis, in whatever coordinates its view is in. */
export interface Span {
  start: number;
  end: number;
}

/** Whether all of `span` is on show in `view`. */
export function isOnShow(span: Span, view: Span): boolean {
  return span.start >= view.start - EDGE_TOLERANCE_PX && span.end <= view.end + EDGE_TOLERANCE_PX;
}

/**
 * Whether a view that has `bar` on show should turn to it now, a line early:
 * the bar played after it (`next`, null at the tab's end) is on a line below
 * and not all on show, so in this bar there would be nothing ahead to read.
 * A next bar beside it, or above it (a repeat going back), turns nothing. One
 * rule for the score's own box (`scrollToShow`) and for the window under a
 * recording (`windowScrollToShow` in followScroll.ts), down the page in both.
 */
export function nextLineIsCutOff(bar: Span, next: Span | null, view: Span): boolean {
  return next !== null && next.start > bar.start + EDGE_TOLERANCE_PX && !isOnShow(next, view);
}

/** A bar's rendered bounds by 0-based index, or null while it has none (not laid out yet, or no such bar). */
export function barBounds(systems: readonly SystemBoundsLike[], barIndex: number): Rect | null {
  for (const system of systems) {
    const bar = system.bars.find((candidate) => candidate.index === barIndex);
    if (bar) return bar.realBounds;
  }
  return null;
}

/**
 * The scroll position that shows `rect` (in the scroll content's coordinates),
 * or null when all of it is on show already, so a bar the user can see never
 * moves under their finger. An axis that has to move puts the rect's start at
 * the box's start, which is where alphaTab puts the playing bar (the bar at the
 * left edge in horizontal layout, its line at the top in page layout): the
 * score then doesn't move again when playback starts.
 *
 * `next` is the bar played after it, for a caller that keeps a bar on show
 * while something else plays (a recording, Unit 19): when that bar is on a
 * line below and not all on show, the box turns now, a line early, putting
 * `rect`'s line at the top, so there is always something ahead to read. A
 * next bar beside it, or above it (a repeat going back), turns nothing, and
 * neither does a line that is at the top already in a box that holds one.
 */
export function scrollToShow(
  rect: Rect,
  view: ScrollView,
  next: Rect | null = null,
): ScrollTarget | null {
  const left = axisScroll(rect.x, rect.w, view.left, view.width);
  let top = axisScroll(rect.y, rect.h, view.top, view.height);
  const down = (span: Rect): Span => ({ start: span.y, end: span.y + span.h });
  const shown: Span = { start: view.top, end: view.top + view.height };
  if (top === view.top && nextLineIsCutOff(down(rect), next && down(next), shown)) {
    top = Math.max(0, rect.y);
  }
  if (left === view.left && Math.abs(top - view.top) <= EDGE_TOLERANCE_PX) top = view.top;
  if (left === view.left && top === view.top) return null;
  return { left, top };
}

/**
 * Where a scroll of the score box should really go, given where it was asked
 * to go: the same place, unless that is the first bar drawn's own left edge
 * in a score laid out as one line (a phone). Both alphaTab and `scrollToShow`
 * put a bar's own left edge at the box's left, and for the first bar that
 * scrolls away what leads in to it and is drawn before that edge: the
 * track's name and the bar number, 40 to 47 px. All of the bar is on show
 * with the box at its start, so that is where such a scroll goes instead.
 *
 * Only while that is true. A first bar too wide to show whole beside its
 * lead-in (`boxWidth`, the box's client width) goes where it was asked: at the
 * box's start its last notes would be off the right edge while it plays, and
 * the notes being played matter more than the clef. A box with no width yet
 * (not laid out) keeps the lead-in.
 *
 * Sideways only. Down the page the first line's own top is where it belongs:
 * above it is the song's title, which the page's heading already says, and
 * in a short box (a phone on its side, the loop sheet open) the title's
 * 100 px would push the bars being read or tapped out of it.
 *
 * A scroll that names no `left` is passed on as it came.
 */
export function withLeadInOnShow<T extends { left?: number; top?: number }>(
  systems: readonly SystemBoundsLike[],
  target: T,
  boxWidth = 0,
): T {
  const first = systems[0]?.bars[0]?.realBounds;
  const { left } = target;
  if (!first || left === undefined || left <= 0) return target;
  if (left > first.x + EDGE_TOLERANCE_PX) return target;
  const clipsFirstBar = boxWidth > 0 && first.x + first.w > boxWidth + EDGE_TOLERANCE_PX;
  return clipsFirstBar ? target : { ...target, left: 0 };
}

function axisScroll(start: number, length: number, scroll: number, size: number): number {
  const inView = isOnShow({ start, end: start + length }, { start: scroll, end: scroll + size });
  // A rect longer than the box can't all show: its start is what gets read first.
  const startsInView = length > size && Math.abs(start - scroll) <= EDGE_TOLERANCE_PX;
  if (inView || startsInView) return scroll;
  return Math.max(0, start);
}
