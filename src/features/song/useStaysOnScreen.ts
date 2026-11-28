import { useEffect, useLayoutEffect, useRef, type RefObject } from 'react';
import { endRoomFor, keepInPlace, roomAfterResize } from './keepInPlace';

export interface StaysOnScreenOptions {
  /**
   * The element whose bottom margin is the page's end: room held there lets
   * the window stay where it is on a page that became too short for it (the
   * loop sheet closing takes the room it added with it; the controls unfold
   * on a page that can't scroll). Without it nothing is held at the end, and
   * a window the page can't follow moves the element.
   */
  endRef?: RefObject<HTMLElement | null>;
  /**
   * Whatever else changes the page's layout around the element and must not
   * move it, as one string: the loop sheet open or closed, what the app's
   * banner shows. A change of it is made up for like a change of `folded`.
   * It has to change in the render that changes the page, so read it from
   * the state the page is drawn from, not from an effect.
   */
  layout?: string;
}

/**
 * Keeps an element where it is in the window when `folded` changes something
 * above it (the controls folding at Play, unfolding at Pause), or `layout`
 * changes something around it: the window is scrolled by however far the
 * element moved on screen, and while folded, what the window can't scroll (at
 * the top of the page, or on a phone whose song page doesn't scroll at all) is
 * held as room, a bottom margin on `roomRef`'s element, in the place of what
 * folded away (`keepInPlace`). A margin, not padding: the folded strip sticks,
 * and the room scrolls with the page. Unfolded, no room is held there. Written
 * to the element here, in the layout effect, not through state: an effect of
 * the same commit (Play's scroll of the score into view) must already measure
 * the page with the room in it. So the score never moves at Play or Pause, and
 * a bar tapped just after a Pause is the bar that was under the finger.
 *
 * The other way, a window that has to be further down than the page now goes,
 * is held as room at the page's end (`endRef`, `endRoomFor`): the bottom
 * margin of the page's last element, which nothing is drawn in. It is worked
 * out afresh at every change, so it is only ever what the window's place
 * needs, and is gone once the page is long enough again (the sheet reopened).
 *
 * Where it was is read in the render that changes `folded` or `layout`,
 * before React changes the page, so it is where the score is on screen at
 * that moment, whatever scrolled the window since the last render. Not from
 * `scroll` events: they reach the page a frame after the scroll, so a press in
 * the same frame as a scroll (a tap on Hide controls that the browser first
 * scrolled into view) found the score where it was before that scroll, and
 * the hook put it back there, off a phone's window in landscape. A resize to
 * a new width (a rotation) drops both rooms (`roomAfterResize`): the new
 * layout's controls are another height, and the room could push the score,
 * and the beat cursor with it, off a shorter window.
 *
 * A change of `folded` also ends a smooth scroll of the window that is still
 * running (Play's, bringing the score on screen: `useJamMode`), where it has
 * got to. An instant scroll ends it, but not quite there: the browser runs a
 * smooth scroll off the main thread, a frame ahead of what the page can read,
 * and adds that frame's step on top of where the page then puts the window
 * (measured in Chromium: 53 px at a laptop's scroll speed, from a plain task
 * such as the one a Pause is handled in; none from inside a frame callback).
 * So after an unfold the window's place is set once more in the next frame,
 * which takes that step back. Only an unfold: nothing starts a smooth scroll
 * then, whereas a fold's own (Play's) starts right after this and must run.
 * A change of `layout` alone that moved nothing scrolls nothing, and leaves a
 * smooth scroll running.
 *
 * The browser's own scroll anchoring is off while this is mounted
 * (`useScrollAnchoringOff`), so this is the one owner of the window's scroll
 * at a fold.
 */
export function useStaysOnScreen(
  ref: RefObject<HTMLElement | null>,
  roomRef: RefObject<HTMLElement | null> | null,
  folded: boolean,
  { endRef, layout = '' }: StaysOnScreenOptions = {},
): void {
  const reserve = useRef(0);
  const endRoom = useRef(0);
  const lastFolded = useRef(folded);
  const lastLayout = useRef(layout);
  const width = useRef<number | null>(null);
  // The frame in which the window is put once more where an unfold left it (see above).
  const settling = useRef<number | null>(null);
  // Read during render on purpose (see above): by the layout effect the page has changed. A
  // render that is thrown away leaves a value the next render reads again.
  const before = useRef<number | null>(null);
  if (lastFolded.current !== folded || lastLayout.current !== layout) {
    before.current = ref.current ? ref.current.getBoundingClientRect().top : null;
  }

  useScrollAnchoringOff();

  useEffect(() => {
    const onResize = () => {
      const widthAfter = window.innerWidth;
      const widthBefore = width.current ?? widthAfter;
      width.current = widthAfter;
      // The place an unfold left the window at was the old size's.
      if (settling.current !== null) cancelAnimationFrame(settling.current);
      settling.current = null;
      const room = roomAfterResize({ reserve: reserve.current, widthBefore, widthAfter });
      if (room !== reserve.current) holdRoom(reserve, roomRef?.current ?? null, room);
      const end = roomAfterResize({ reserve: endRoom.current, widthBefore, widthAfter });
      if (end !== endRoom.current) holdRoom(endRoom, endRef?.current ?? null, end);
    };
    width.current = window.innerWidth;
    window.addEventListener('resize', onResize);
    return () => {
      window.removeEventListener('resize', onResize);
      // Nothing of this page's scrolls the window once it has gone.
      if (settling.current !== null) cancelAnimationFrame(settling.current);
      settling.current = null;
    };
  }, [roomRef, endRef]);

  useLayoutEffect(() => {
    const element = ref.current;
    const foldChanged = lastFolded.current !== folded;
    const changed = foldChanged || lastLayout.current !== layout;
    if (element && changed && before.current !== null) {
      // A place still to be set again is the last change's: this one decides afresh.
      if (settling.current !== null) cancelAnimationFrame(settling.current);
      settling.current = null;
      const end = endRef?.current ?? null;
      // Before anything is measured: spare room at the page's end, more than a change takes
      // away, so the browser has no reason to pull the window back as it lays the new page
      // out. A scroll pulled back and then put right would also break off a smooth scroll
      // that is under way (Play's), and leave the score wherever that had got to.
      let spare = end ? endRoom.current + 2 * window.innerHeight : 0;
      if (end) end.style.marginBottom = `${spare}px`;
      // Both read after the change, so a scroll the browser did clamp (a page that got
      // shorter by more than the spare room) is in each: the shift is how far the score
      // really moved, from where the window really is.
      const shift = element.getBoundingClientRect().top - before.current;
      // A change of layout that left the element where it is (the sheet closing, with the
      // page long enough) has nothing to make up for, and the room above is not worked out
      // again for it: giving room back takes a scroll, and Play's smooth scroll may be running.
      const still = !foldChanged && Math.abs(shift) < STILL_PX;
      const next = still
        ? { scrollBy: 0, reserve: reserve.current }
        : keepInPlace({ shift, scrollY: window.scrollY, reserve: reserve.current, folded });
      if (next.reserve !== reserve.current)
        holdRoom(reserve, roomRef?.current ?? null, next.reserve);
      // To where the smooth scroll has got to, which ends it; the move below starts from there.
      if (foldChanged) window.scrollTo({ top: window.scrollY, behavior: 'instant' });
      if (end && next.scrollBy > 0) {
        // Further down than the page went before: that much more to scroll into.
        spare += next.scrollBy;
        end.style.marginBottom = `${spare}px`;
      }
      if (next.scrollBy !== 0) window.scrollBy({ top: next.scrollBy, behavior: 'instant' });
      if (end) {
        // The window is where it has to be. Only now is the spare room cut down to what
        // that place needs, so cutting it never pulls the window back.
        const root = document.documentElement;
        const room = endRoomFor({
          scrollY: window.scrollY,
          contentHeight: root.scrollHeight - spare,
          viewportHeight: root.clientHeight,
        });
        holdRoom(endRoom, end, room);
      }
      if (foldChanged && !folded) {
        const place = window.scrollY;
        settling.current = requestAnimationFrame(() => {
          settling.current = null;
          if (window.scrollY !== place) window.scrollTo({ top: place, behavior: 'instant' });
        });
      }
    }
    lastFolded.current = folded;
    lastLayout.current = layout;
    before.current = null;
  });
}

/** Layout comes in fractions of a pixel: an element that close to where it was hasn't moved. */
const STILL_PX = 0.5;

/** Holds `px` of room as the element's bottom margin, and remembers how much. */
function holdRoom(reserve: RefObject<number>, element: HTMLElement | null, px: number): void {
  reserve.current = px;
  if (element) element.style.marginBottom = px > 0 ? `${px}px` : '';
}

/**
 * Turns the browser's scroll anchoring off on the page while mounted, for a
 * hook that scrolls the window itself to keep something still. Chrome's
 * anchoring runs after the layout effect, as the frame is drawn, so at a
 * Pause it scrolled up by the room just taken away and the score moved by as
 * much (with a count-in on, where it picked another anchor); Safari has none.
 */
function useScrollAnchoringOff(): void {
  useEffect(() => {
    const root = document.documentElement;
    const body = document.body;
    const rootAnchor = root.style.overflowAnchor;
    const bodyAnchor = body.style.overflowAnchor;
    root.style.overflowAnchor = 'none';
    body.style.overflowAnchor = 'none';
    return () => {
      root.style.overflowAnchor = rootAnchor;
      body.style.overflowAnchor = bodyAnchor;
    };
  }, []);
}
