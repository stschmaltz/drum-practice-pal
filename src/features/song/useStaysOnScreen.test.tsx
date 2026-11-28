import {
  startTransition,
  Suspense,
  use,
  useLayoutEffect,
  useRef,
  useState,
  type ReactElement,
  type ReactNode,
} from 'react';
import { act, fireEvent, render } from '@testing-library/react';
import { useControlsFold } from './useControlsFold';
import { useStaysOnScreen } from './useStaysOnScreen';

/**
 * jsdom lays nothing out, so the page is a model: a header, the controls
 * (full, or the folded strip), the room the hook holds as the controls' bottom
 * margin, the score, and whatever lies below it. The window scrolls only
 * between the top and the page's height less the viewport, as a browser's
 * does, and a page that gets shorter pulls the scroll back with it. With
 * `anchoring` on, a fold or unfold is first made up for by the browser where it
 * can, before the layout effect (a browser whose scroll anchoring ignored the
 * hook's `overflow-anchor: none`); off, nothing is. `rotate` resizes the
 * window to a new width, as a phone turned sideways does. `page.notice` is the
 * session notice between the controls and the score ("Practice logged"),
 * which comes and goes for reasons of its own. `page.banner` is the app's
 * banner above the header (offline, a new version), and `page.sheet` the room
 * the open loop sheet adds at the page's end; both are in the hook's `layout`,
 * as on the song page. The page's last element holds the hook's room at the
 * end as its bottom margin (`endRoom`). With `practice` the page is the
 * practice screen's: nothing folds and no room is held above the score
 * (`roomRef` null), and `page.notice` (its line about a session, its error
 * line) is in the hook's `layout` beside the banner.
 *
 * `page` is what the next render draws; the fold and the notice reach the
 * laid-out page (`drawn`) only as React commits, before the hook's layout
 * effect, as in a browser. So a read during render sees the page as it was.
 */
function layOut({
  scrollY = 0,
  below = 100,
  full = 300,
  strip = 60,
  anchoring = false,
  practice = false,
}: {
  scrollY?: number;
  below?: number;
  full?: number;
  strip?: number;
  anchoring?: boolean;
  practice?: boolean;
} = {}) {
  const page = {
    banner: 0,
    header: 100,
    full,
    strip,
    notice: 0,
    below,
    sheet: 0,
    viewport: 800,
    folded: false,
  };
  const drawn = {
    folded: page.folded,
    notice: page.notice,
    banner: page.banner,
    sheet: page.sheet,
  };
  vi.stubGlobal('innerWidth', 390);
  vi.stubGlobal('innerHeight', page.viewport);
  let stored = scrollY;
  let room: HTMLElement | null = null;
  let end: HTMLElement | null = null;
  const margin = () => Number.parseFloat(room?.style.marginBottom || '0');
  const endMargin = () => Number.parseFloat(end?.style.marginBottom || '0');
  const controls = () => (drawn.folded ? page.strip : page.full);
  const aboveScore = () => drawn.banner + page.header + controls() + margin() + drawn.notice;
  const pageHeight = () => aboveScore() + page.below + drawn.sheet + endMargin();
  const maxScroll = () => Math.max(0, pageHeight() - page.viewport);
  const clamp = (y: number) => Math.min(Math.max(0, y), maxScroll());
  vi.spyOn(window, 'scrollY', 'get').mockImplementation(() => (stored = clamp(stored)));
  // A smooth scroll on its way (`smoothScrollsTo`) runs off the main thread, a frame ahead
  // of what the page reads. An instant scroll ends it, and the step it was already making
  // lands on top in the next frame, unless that frame sets the window's place again first
  // (measured in Chromium, Unit 20 batch 3).
  const SMOOTH_STEP = 40;
  let smoothTarget: number | null = null;
  let stepOnItsWay = 0;
  const endSmoothScroll = () => {
    if (smoothTarget === null) return;
    const left = smoothTarget - clamp(stored);
    stepOnItsWay = Math.sign(left) * Math.min(SMOOTH_STEP, Math.abs(left));
    smoothTarget = null;
  };
  const scrollBy = vi.spyOn(window, 'scrollBy').mockImplementation(((options: ScrollToOptions) => {
    endSmoothScroll();
    stored = clamp(stored + (options.top ?? 0));
  }) as typeof window.scrollBy);
  const scrollTo = vi.spyOn(window, 'scrollTo').mockImplementation(((options: ScrollToOptions) => {
    endSmoothScroll();
    stored = clamp(options.top ?? stored);
  }) as typeof window.scrollTo);
  // Frame callbacks run when the model's `frame()` says so, after the frame's scrolling.
  let frameCallbacks: { id: number; run: FrameRequestCallback }[] = [];
  let frameIds = 0;
  vi.stubGlobal('requestAnimationFrame', (run: FrameRequestCallback) => {
    frameIds += 1;
    frameCallbacks.push({ id: frameIds, run });
    return frameIds;
  });
  vi.stubGlobal('cancelAnimationFrame', (id: number) => {
    frameCallbacks = frameCallbacks.filter((callback) => callback.id !== id);
  });
  // As a browser reports them: the page is never shorter than the window.
  Object.defineProperty(document.documentElement, 'scrollHeight', {
    configurable: true,
    get: () => {
      // Laying the page out is what pulls a scroll back.
      stored = clamp(stored);
      return Math.max(page.viewport, pageHeight());
    },
  });
  Object.defineProperty(document.documentElement, 'clientHeight', {
    configurable: true,
    get: () => page.viewport,
  });
  const scoreTop = () => aboveScore() - clamp(stored);
  const measured = vi.fn(
    () => ({ top: scoreTop(), bottom: scoreTop() + 400, height: 400 }) as DOMRect,
  );

  /** React's commit reaching the page: a child's layout effect runs before its parent's. */
  function Draw({ folded }: { folded: boolean }) {
    useLayoutEffect(() => {
      const was = controls();
      drawn.folded = folded;
      drawn.notice = page.notice;
      drawn.banner = page.banner;
      drawn.sheet = page.sheet;
      // The browser's own anchoring runs as the page lays out, before the layout effect.
      if (anchoring) stored = clamp(stored + (controls() - was));
    });
    return null;
  }

  function Page({ folded }: { folded: boolean }) {
    return <Shell useFolded={() => folded} />;
  }

  /**
   * The page with `folded` from a hook of the same component, as on the song
   * page (`useControlsFold` beside the hook), and anything else it draws.
   */
  function Shell({
    useFolded,
    children,
  }: {
    useFolded: () => boolean;
    children?: (folded: boolean) => ReactNode;
  }) {
    const folded = useFolded();
    const scoreRef = useRef<HTMLDivElement>(null);
    const roomRef = useRef<HTMLDivElement>(null);
    const endRef = useRef<HTMLDivElement>(null);
    // Read as the page is rendered, like the state the song page draws them from.
    useStaysOnScreen(scoreRef, practice ? null : roomRef, folded, {
      endRef,
      layout: practice ? `${page.banner}|${page.notice}` : `${page.banner}|${page.sheet}`,
    });
    return (
      <>
        {children?.(folded)}
        <Draw folded={folded} />
        <div
          ref={(element) => {
            roomRef.current = element;
            room = element;
          }}
          data-testid="controls-slot"
        />
        <div
          ref={(element) => {
            scoreRef.current = element;
            if (element) element.getBoundingClientRect = measured;
          }}
        />
        <div
          ref={(element) => {
            endRef.current = element;
            end = element;
          }}
          data-testid="page-end"
        />
      </>
    );
  }

  function layOutAt({ width, full: next }: { width: number; full?: number }) {
    vi.stubGlobal('innerWidth', width);
    if (next !== undefined) page.full = next;
  }

  return {
    page,
    Shell,
    /** Renders a page built on `Shell` (a fold from somewhere other than a prop). */
    mountShell: (element: ReactElement, options: { strict?: boolean } = {}) =>
      render(element, { reactStrictMode: options.strict ?? false }),
    scrollBy,
    scrollTo,
    measured,
    scoreTop,
    /** The room held at the page's end. */
    endRoom: endMargin,
    /** How far down the window can go. */
    maxScroll,
    /**
     * A smooth scroll of the window under way, to `target` (Play's, bringing
     * the score on screen): each `frame()` takes it a step, until something
     * ends it.
     */
    smoothScrollsTo(target: number) {
      smoothTarget = target;
    },
    /**
     * The next frame: a smooth scroll still running takes a step (or the step
     * it was making when it was ended lands), then the page's frame callbacks
     * run. Gives whether a smooth scroll is still running after it.
     */
    frame(): boolean {
      if (smoothTarget !== null) {
        const left = smoothTarget - clamp(stored);
        stored = clamp(stored + Math.sign(left) * Math.min(SMOOTH_STEP, Math.abs(left)));
        if (clamp(stored) === clamp(smoothTarget)) smoothTarget = null;
      } else {
        stored = clamp(stored + stepOnItsWay);
        stepOnItsWay = 0;
      }
      const callbacks = frameCallbacks;
      frameCallbacks = [];
      for (const callback of callbacks) callback.run(0);
      return smoothTarget !== null;
    },
    /** Frame callbacks the page has asked for and not yet had. */
    framesAwaited: () => frameCallbacks.length,
    /** Whether the page on screen has the folded strip (React committed the fold). */
    foldedOnScreen: () => drawn.folded,
    room: margin,
    scrollY: () => clamp(stored),
    mount(options: { strict?: boolean } = {}) {
      const view = render(<Page folded={false} />, { reactStrictMode: options.strict ?? false });
      const set = (folded: boolean) => {
        page.folded = folded;
        view.rerender(<Page folded={folded} />);
      };
      return {
        ...view,
        /** Play: the controls fold. */
        fold: () => set(true),
        /** Pause: they unfold. */
        unfold: () => set(false),
        /** Something else re-renders the page (the panel, a resize, a position). */
        redraw: () => view.rerender(<Page folded={page.folded} />),
      };
    },
    /** The window resized: to a new width (a rotation), the full controls now `full` high. */
    resize({ width, full: next }: { width: number; full?: number }) {
      layOutAt({ width, full: next });
      fireEvent(window, new Event('resize'));
    },
    /**
     * The page laid out at a new size, before the browser's `resize` event has
     * reached the page (a render in the same frame can come first).
     */
    layOutAt,
    /** The `resize` event for the size the page is now laid out at. */
    resized: () => fireEvent(window, new Event('resize')),
    /**
     * The window's height alone changed (a phone browser's toolbar showing or
     * hiding where it resizes the layout viewport, the keyboard): the page is
     * laid out for it, then the `resize` event comes.
     */
    resizeHeight(viewport: number) {
      page.viewport = viewport;
      vi.stubGlobal('innerHeight', viewport);
      fireEvent(window, new Event('resize'));
    },
    userScrolls(by: number) {
      stored = clamp(stored + by);
      fireEvent.scroll(window);
    },
    /**
     * The window scrolled, its `scroll` event not yet sent: a browser sends it
     * with the next frame, so a press in the same frame comes first (a tap the
     * browser first scrolled into view, Playwright's click).
     */
    scrollsSilently(by: number) {
      stored = clamp(stored + by);
    },
  };
}

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  // The model's own, over jsdom's (which are on the prototype).
  const root = document.documentElement as unknown as Record<string, unknown>;
  delete root.scrollHeight;
  delete root.clientHeight;
});

describe('useStaysOnScreen', () => {
  it('on a page that can’t scroll, repeated Plays and Pauses never move the score, and the room never piles up', () => {
    const layout = layOut();
    const { fold, unfold } = layout.mount();
    const start = layout.scoreTop();
    for (let run = 0; run < 5; run += 1) {
      fold();
      expect(layout.scoreTop(), `run ${run}: Play`).toBe(start);
      expect(layout.room(), `run ${run}: room while playing`).toBe(240);
      unfold();
      expect(layout.scoreTop(), `run ${run}: Pause`).toBe(start);
      expect(layout.room(), `run ${run}: room while paused`).toBe(0);
    }
    expect(layout.scrollY()).toBe(0);
    expect(layout.scrollBy).not.toHaveBeenCalled();
  });

  it('on a long page scrolled down, the window does it all and no room is held', () => {
    const layout = layOut({ below: 3000, scrollY: 400 });
    const { fold, unfold } = layout.mount();
    const start = layout.scoreTop();
    fold();
    expect(layout.scoreTop()).toBe(start);
    expect(layout.room()).toBe(0);
    expect(layout.scrollY()).toBe(160);
    unfold();
    expect(layout.scoreTop()).toBe(start);
    expect(layout.scrollY()).toBe(400);
    expect(layout.room()).toBe(0);
  });

  it('on a long page at its top, the fold is held as room, and the unfold gives it back without a scroll', () => {
    const layout = layOut({ below: 3000 });
    const { fold, unfold } = layout.mount();
    const start = layout.scoreTop();
    fold();
    expect([layout.scoreTop(), layout.room(), layout.scrollY()]).toEqual([start, 240, 0]);
    unfold();
    expect([layout.scoreTop(), layout.room(), layout.scrollY()]).toEqual([start, 0, 0]);
  });

  it('with Chrome’s scroll anchoring having kept the score still, no room is left behind', () => {
    const layout = layOut({ below: 3000, scrollY: 400, anchoring: true });
    const { fold, unfold } = layout.mount();
    const start = layout.scoreTop();
    for (let run = 0; run < 3; run += 1) {
      fold();
      unfold();
      expect([layout.scoreTop(), layout.room(), layout.scrollY()]).toEqual([start, 0, 400]);
    }
    expect(layout.scrollBy).not.toHaveBeenCalled();
  });

  it('with anchoring part way down, what the browser couldn’t scroll is held, then given back', () => {
    const layout = layOut({ below: 3000, scrollY: 100, anchoring: true });
    const { fold, unfold } = layout.mount();
    const start = layout.scoreTop();
    fold();
    expect([layout.scoreTop(), layout.room(), layout.scrollY()]).toEqual([start, 140, 0]);
    unfold();
    expect([layout.scoreTop(), layout.room(), layout.scrollY()]).toEqual([start, 0, 100]);
  });

  it('a scroll by the user into the room while playing counts as where the score is', () => {
    const layout = layOut({ below: 600 });
    const { fold, unfold } = layout.mount();
    fold();
    expect(layout.room()).toBe(240);
    layout.userScrolls(150);
    const where = layout.scoreTop();
    unfold();
    expect(layout.scoreTop()).toBe(where);
    expect(layout.room()).toBe(0);
  });

  it('re-renders while playing that fold nothing (positions, the panel opening or closing) scroll nothing and keep the room', () => {
    const layout = layOut();
    const { fold, unfold, redraw } = layout.mount();
    fold();
    const scrolls = layout.scrollBy.mock.calls.length;
    for (let i = 0; i < 3; i += 1) redraw();
    // The panel's column or a status line that wraps moves the score for reasons of its own.
    layout.page.header += 20;
    layout.page.below += 500;
    redraw();
    expect(layout.scrollBy.mock.calls).toHaveLength(scrolls);
    expect(layout.room()).toBe(240);
    // The Pause then keeps the score where it is now, not where it was at Play.
    const where = layout.scoreTop();
    unfold();
    expect(layout.scoreTop()).toBe(where);
    expect(layout.room()).toBe(0);
  });

  it('a rotation while playing on a long page: the room goes at the rotation, and the Pause and the next Play keep the score still', () => {
    const layout = layOut({ below: 3000 });
    const { fold, unfold, redraw } = layout.mount();
    fold();
    expect(layout.room()).toBe(240);
    // Turned sideways while playing: the full controls are a row shorter, then a row taller.
    for (const [width, full] of [
      [844, 200],
      [390, 400],
      [844, 300],
    ] as const) {
      layout.resize({ width, full });
      redraw();
      expect(layout.room(), `${width}: room after the rotation`).toBe(0);
      const where = layout.scoreTop();
      unfold();
      expect(layout.scoreTop(), `${width}: Pause`).toBe(where);
      expect(layout.room(), `${width}: room while paused`).toBe(0);
      fold();
      expect(layout.scoreTop(), `${width}: Play`).toBe(where);
    }
    unfold();
    expect(layout.room()).toBe(0);
  });

  // 12 QA after the QA fix round, issue 1 (and Test's bug 1): at the top of a page that can't
  // scroll, the room held in portrait pushed the score off a phone turned to landscape. The
  // rotation drops it; the score goes where the new layout puts it, and no room is left.
  it('a rotation while playing at the top of a short page drops the room, and the Pause leaves none', () => {
    const layout = layOut();
    const { fold, unfold, redraw } = layout.mount();
    const start = layout.scoreTop();
    fold();
    expect(layout.room()).toBe(240);
    layout.resize({ width: 844, full: 200 });
    redraw();
    expect(layout.room()).toBe(0);
    // Right under the strip, as with no room at all.
    expect(layout.scoreTop()).toBe(start - 240);
    const turned = layout.scoreTop();
    unfold();
    expect(layout.room()).toBe(0);
    // Unit 20 batch 3: the page is too short to scroll down for the controls coming back, so
    // the room for it is held at the page's end, and the score stays where the turn put it.
    expect(layout.scoreTop()).toBe(turned);
    for (let run = 0; run < 3; run += 1) {
      fold();
      expect(layout.scoreTop(), `run ${run}: Play`).toBe(turned);
      unfold();
      expect(layout.scoreTop(), `run ${run}: Pause`).toBe(turned);
      expect(layout.room(), `run ${run}`).toBe(0);
    }
    // 200 px of controls less the 60 px strip, scrolled into room the page didn't have: its
    // 400 px made up to the window's 800, and the 140 scrolled.
    expect([layout.scrollY(), layout.endRoom()]).toEqual([140, 540]);
  });

  it('a change of height alone while playing (a toolbar) keeps the room, and the Pause still leaves the score still', () => {
    const layout = layOut();
    const { fold, unfold } = layout.mount();
    const start = layout.scoreTop();
    fold();
    layout.resize({ width: 390 });
    expect(layout.room()).toBe(240);
    unfold();
    expect([layout.scoreTop(), layout.room()]).toEqual([start, 0]);
  });

  // 12 QA after the QA fix round, issue 3: Show controls while playing unfolds a bar taller
  // than the paused one (its Hide controls row); Hide controls holds that height as room, and
  // the Pause then left the difference under the paused controls.
  it('Show controls, Hide controls and Pause leave no room, and the score ends where it started', () => {
    const layout = layOut();
    const { fold, unfold } = layout.mount();
    const start = layout.scoreTop();
    for (let run = 0; run < 3; run += 1) {
      fold();
      layout.page.full = 356;
      // Show controls: the bar is 56 px taller than the room. The page can't scroll, so (Unit
      // 20 batch 3) the room to scroll into is held at its end, and the score stays.
      unfold();
      expect(layout.room(), `run ${run}: shown`).toBe(0);
      expect([layout.scoreTop(), layout.scrollY()], `run ${run}: shown`).toEqual([start, 56]);
      fold(); // Hide controls.
      expect(layout.room(), `run ${run}: hidden`).toBe(240);
      expect(layout.scoreTop(), `run ${run}: hidden`).toBe(start);
      layout.page.full = 300;
      unfold(); // Pause.
      expect(layout.room(), `run ${run}: paused`).toBe(0);
      expect(layout.scoreTop(), `run ${run}: paused`).toBe(start);
      // Nothing is left at the page's end either.
      expect([layout.scrollY(), layout.endRoom()], `run ${run}: paused`).toEqual([0, 0]);
    }
  });

  // 12 QA after QA fix round 2, issue 1: in phone landscape, after Show controls the window is
  // near the page's end and Hide controls above it. The browser scrolls to the button and the
  // press lands before that scroll's event, so the score was put back where it was before the
  // scroll: 475 px down a 390 px window. Where it was is read at the render now.
  it('a fold in the same frame as a scroll (no scroll event yet) keeps the score where it is after that scroll', () => {
    for (const strict of [false, true]) {
      const layout = layOut({ below: 600 });
      const { fold, unfold } = layout.mount({ strict });
      fold();
      layout.page.full = 356;
      unfold(); // Show controls
      layout.userScrolls(400); // down to the score, as Play's scroll into view does
      layout.scrollsSilently(-300); // back up to Hide controls, pressed in the same frame
      const where = layout.scoreTop();
      fold(); // Hide controls
      expect(layout.scoreTop(), `strict ${strict}: Hide controls`).toBe(where);
      // Pause: no room left (the paused bar is 56 px shorter, so the score moves up by that).
      layout.page.full = 300;
      unfold();
      expect([layout.scoreTop(), layout.room()], `strict ${strict}: Pause`).toEqual([
        where - 56,
        0,
      ]);
    }
  });

  // QA suspected the browser clamping the scroll as the fold shortens the page near its end. The
  // shift and the scroll are both read after the change, so a clamp is in each and cancels out.
  it('a fold near the end of the page, where the shorter page pulls the scroll back, keeps the score still', () => {
    const layout = layOut({ below: 600 });
    const { fold, unfold } = layout.mount();
    fold();
    layout.page.full = 356;
    unfold(); // Show controls
    // As far down as the page goes: the fold will shorten the page under the window's scroll.
    layout.userScrolls(10_000);
    expect(layout.scrollY()).toBe(256);
    const where = layout.scoreTop();
    fold(); // Hide controls: the page is now too short to stay scrolled at 256
    expect([layout.scoreTop(), layout.room(), layout.scrollY()]).toEqual([where, 40, 0]);
    unfold();
    expect([layout.scoreTop(), layout.room(), layout.scrollY()]).toEqual([where, 0, 256]);
  });

  it('under StrictMode the room is held once, not twice, and each fold scrolls once', () => {
    const layout = layOut({ below: 3000, scrollY: 100 });
    const { fold, unfold } = layout.mount({ strict: true });
    const start = layout.scoreTop();
    fold();
    expect([layout.scoreTop(), layout.room(), layout.scrollY()]).toEqual([start, 140, 0]);
    unfold();
    expect([layout.scoreTop(), layout.room(), layout.scrollY()]).toEqual([start, 0, 100]);
    expect(layout.scrollBy.mock.calls.map(([options]) => (options as ScrollToOptions).top)).toEqual(
      [-100, 100],
    );
  });

  it('leaves no scroll or resize listener on the window once the page has gone, StrictMode or not', () => {
    for (const strict of [false, true]) {
      const live = new Set<unknown>();
      const watched = (type: string) => type === 'scroll' || type === 'resize';
      vi.spyOn(window, 'addEventListener').mockImplementation(function (this: Window, type, fn) {
        if (watched(type)) live.add(fn);
      });
      vi.spyOn(window, 'removeEventListener').mockImplementation(function (this: Window, type, fn) {
        if (watched(type)) live.delete(fn);
      });
      const layout = layOut();
      const { fold, unfold, unmount } = layout.mount({ strict });
      fold();
      unfold();
      // The resize listener only: where the score was is read at the render that folds.
      expect(live.size, `strict ${strict}: while mounted`).toBe(1);
      unmount();
      expect(live.size, `strict ${strict}: after`).toBe(0);
      vi.restoreAllMocks();
    }
  });

  // 12 QA after the QA fix round, issue 2: Chrome's anchoring acts after the layout effect, so
  // it and the hook both made up for the room at a Pause. Off while the page is up, as before
  // once it has gone, StrictMode or not.
  it('turns the browser’s scroll anchoring off while mounted, and puts back what was there', () => {
    for (const strict of [false, true]) {
      document.documentElement.style.overflowAnchor = '';
      document.body.style.overflowAnchor = 'auto';
      const { unmount } = layOut().mount({ strict });
      expect(document.documentElement.style.overflowAnchor, `strict ${strict}`).toBe('none');
      expect(document.body.style.overflowAnchor, `strict ${strict}`).toBe('none');
      unmount();
      expect(document.documentElement.style.overflowAnchor, `strict ${strict}: after`).toBe('');
      expect(document.body.style.overflowAnchor, `strict ${strict}: after`).toBe('auto');
      document.body.style.overflowAnchor = '';
    }
  });
});

/** A song page that only holds the hook: enough for what it does to the document. */
function SongPageStandIn({ folded = false }: { folded?: boolean }) {
  const scoreRef = useRef<HTMLDivElement>(null);
  const roomRef = useRef<HTMLDivElement>(null);
  useStaysOnScreen(scoreRef, roomRef, folded);
  return (
    <>
      <div ref={roomRef} />
      <div ref={scoreRef} />
    </>
  );
}

const anchoring = () => [
  document.documentElement.style.overflowAnchor,
  document.body.style.overflowAnchor,
];

function setAnchoring(root: string, body: string) {
  document.documentElement.style.overflowAnchor = root;
  document.body.style.overflowAnchor = body;
}

// 12 Test after QA fix round 2: the checklist's interleavings over the round's changes
// (anchoring off while mounted, the room worked out from measured positions, the resize rule).
describe('useStaysOnScreen, interleavings', () => {
  afterEach(() => setAnchoring('', ''));

  describe('two song pages in a row', () => {
    it('one song page replaced by another (a new song id) keeps anchoring off, and the last to go puts back what was there', () => {
      for (const strict of [false, true]) {
        // Values a page has no reason to carry, so a restore to '' can't pass by luck.
        setAnchoring('auto', 'inherit');
        const Song = ({ id }: { id: string }) => <SongPageStandIn key={id} />;
        const view = render(<Song id="a" />, { reactStrictMode: strict });
        expect(anchoring(), `strict ${strict}: song a`).toEqual(['none', 'none']);
        view.rerender(<Song id="b" />);
        expect(anchoring(), `strict ${strict}: song b`).toEqual(['none', 'none']);
        view.rerender(<Song id="c" />);
        expect(anchoring(), `strict ${strict}: song c`).toEqual(['none', 'none']);
        view.unmount();
        expect(anchoring(), `strict ${strict}: gone`).toEqual(['auto', 'inherit']);
      }
    });

    it('a song page, another page, then a song page again: each time back to exactly what was there', () => {
      const pages: Array<[string, string]> = [
        ['', ''],
        ['auto', ''],
        ['', 'auto'],
        ['none', 'auto'],
      ];
      for (const [root, body] of pages) {
        setAnchoring(root, body);
        const first = render(<SongPageStandIn />);
        expect(anchoring()).toEqual(['none', 'none']);
        first.unmount();
        expect(anchoring(), `first song page gone over ${root}/${body}`).toEqual([root, body]);
        const second = render(<SongPageStandIn />);
        expect(anchoring()).toEqual(['none', 'none']);
        second.unmount();
        expect(anchoring(), `second song page gone over ${root}/${body}`).toEqual([root, body]);
      }
    });

    it('leaves nothing else on html or body', () => {
      setAnchoring('auto', '');
      document.body.style.marginTop = '3px';
      const rootStyle = document.documentElement.getAttribute('style');
      const bodyStyle = document.body.getAttribute('style');
      const view = render(<SongPageStandIn />);
      view.rerender(<SongPageStandIn folded />);
      view.unmount();
      expect(document.documentElement.getAttribute('style')).toBe(rootStyle);
      expect(document.body.getAttribute('style')).toBe(bodyStyle);
      document.body.style.marginTop = '';
    });
  });

  describe('resizes around a fold', () => {
    it('a rotation while paused, then Play before anything else re-renders: the score stays where the rotation put it', () => {
      const layout = layOut();
      const { fold, unfold } = layout.mount();
      layout.resize({ width: 844, full: 200 });
      const rotated = layout.scoreTop();
      fold();
      expect(layout.scoreTop()).toBe(rotated);
      // The page can't scroll: what the fold took away is all held as room.
      expect(layout.room()).toBe(140);
      unfold();
      expect([layout.scoreTop(), layout.room()]).toEqual([rotated, 0]);
    });

    it('Play rendered before the rotation’s resize event: the late event drops the room, and the Pause leaves none', () => {
      const layout = layOut();
      const { fold, unfold } = layout.mount();
      // Laid out at the new width, but the page hears of it only after Play's render.
      layout.layOutAt({ width: 844, full: 200 });
      fold();
      layout.resized();
      expect(layout.room()).toBe(0);
      unfold();
      expect(layout.room()).toBe(0);
      const paused = layout.scoreTop();
      for (let run = 0; run < 3; run += 1) {
        fold();
        expect(layout.scoreTop(), `run ${run}: Play`).toBe(paused);
        unfold();
        expect([layout.scoreTop(), layout.room()], `run ${run}: Pause`).toEqual([paused, 0]);
      }
    });

    it('a rotation and a Pause in one frame, either order: no room is left and the next Play and Pause keep the score still', () => {
      for (const order of ['resize first', 'Pause first'] as const) {
        const layout = layOut();
        const { fold, unfold } = layout.mount();
        fold();
        expect(layout.room(), order).toBe(240);
        if (order === 'resize first') {
          layout.resize({ width: 844, full: 200 });
          unfold();
        } else {
          layout.layOutAt({ width: 844, full: 200 });
          unfold();
          layout.resized();
        }
        expect(layout.room(), `${order}: paused`).toBe(0);
        const paused = layout.scoreTop();
        fold();
        expect(layout.scoreTop(), `${order}: Play`).toBe(paused);
        unfold();
        expect([layout.scoreTop(), layout.room()], `${order}: Pause`).toEqual([paused, 0]);
      }
    });

    it('rotated there and back across two runs: each rotation drops the room held at its Play', () => {
      const layout = layOut();
      const { fold, unfold } = layout.mount();
      for (const [turn, [width, full]] of (
        [
          [844, 200],
          [390, 300],
          [844, 200],
        ] as const
      ).entries()) {
        const paused = layout.scoreTop();
        fold();
        // Held above the score the first time; after that the last Pause left the window
        // scrolled into room at the page's end, and the window makes up for the fold.
        if (turn === 0) expect(layout.room(), 'before the first turn').toBeGreaterThan(0);
        expect(layout.scoreTop(), `Play before the turn to ${width}`).toBe(paused);
        layout.resize({ width, full });
        expect([layout.room(), layout.endRoom()], `turned to ${width}`).toEqual([0, 0]);
        unfold();
        expect(layout.room(), `paused at ${width}`).toBe(0);
      }
    });

    it('a rotation during a count-in (folded from Play) drops the room, and the count-in turning to playing moves nothing', () => {
      const layout = layOut();
      const { fold, unfold, redraw } = layout.mount();
      fold(); // Play with a count-in on: running, so folded.
      expect(layout.room()).toBe(240);
      layout.resize({ width: 844, full: 200 });
      redraw(); // The new layout's own render.
      expect(layout.room()).toBe(0);
      const where = layout.scoreTop();
      const scrolls = layout.scrollBy.mock.calls.length;
      // Each beat, then the downbeat: the status changes, the fold doesn't.
      for (let beat = 0; beat < 5; beat += 1) redraw();
      expect(layout.scoreTop()).toBe(where);
      expect(layout.scrollBy.mock.calls).toHaveLength(scrolls);
      fold();
      unfold();
      expect(layout.room()).toBe(0);
    });
  });

  describe('leaving the page while folded, room held', () => {
    it('puts anchoring back, and a resize or scroll after it touches nothing', () => {
      setAnchoring('auto', '');
      const layout = layOut();
      const { fold, unmount } = layout.mount();
      fold();
      expect(layout.room()).toBe(240);
      const scrolls = layout.scrollBy.mock.calls.length;
      unmount();
      expect(anchoring()).toEqual(['auto', '']);
      expect(() => {
        layout.resize({ width: 844, full: 200 });
        layout.userScrolls(50);
      }).not.toThrow();
      expect(layout.scrollBy.mock.calls).toHaveLength(scrolls);
    });

    it('coming back to the song starts with no room, and Play and Pause keep the score still again', () => {
      const layout = layOut();
      const first = layout.mount();
      first.fold();
      expect(layout.room()).toBe(240);
      first.unmount();
      layout.page.folded = false;
      const again = layout.mount();
      expect(layout.room()).toBe(0);
      const start = layout.scoreTop();
      again.fold();
      expect([layout.scoreTop(), layout.room()]).toEqual([start, 240]);
      again.unfold();
      expect([layout.scoreTop(), layout.room()]).toEqual([start, 0]);
    });
  });

  describe('the session notice above the score', () => {
    const notice = 32;

    it('appearing in the same render as the Pause: the score stays where it was while playing', () => {
      const layout = layOut({ below: 3000, scrollY: 400 });
      const { fold, unfold } = layout.mount();
      fold();
      const playing = layout.scoreTop();
      layout.page.notice = notice;
      unfold();
      expect([layout.scoreTop(), layout.room()]).toEqual([playing, 0]);
    });

    it('appearing while folded: the room is left alone, nothing scrolls, and the Pause keeps the score where it is then', () => {
      const layout = layOut();
      const { fold, unfold, redraw } = layout.mount();
      fold();
      const scrolls = layout.scrollBy.mock.calls.length;
      // "Practice saved on this device", as the connection drops while playing.
      layout.page.notice = notice;
      redraw();
      expect(layout.room()).toBe(240);
      expect(layout.scrollBy.mock.calls).toHaveLength(scrolls);
      const where = layout.scoreTop();
      unfold();
      expect([layout.scoreTop(), layout.room()]).toEqual([where, 0]);
    });

    it('appearing after the Pause (the log answered): nothing is scrolled or held for it, and the next Play and Pause keep the score where it is then', () => {
      for (const start of [{}, { below: 3000, scrollY: 400 }]) {
        const layout = layOut(start);
        const { fold, unfold, redraw } = layout.mount();
        fold();
        unfold();
        const scrolls = layout.scrollBy.mock.calls.length;
        const paused = layout.scoreTop();
        layout.page.notice = notice;
        redraw();
        expect(layout.room()).toBe(0);
        expect(layout.scrollBy.mock.calls).toHaveLength(scrolls);
        // Anchoring is off on the song page: the notice pushes the score down (Bugs found).
        expect(layout.scoreTop()).toBe(paused + notice);
        const where = layout.scoreTop();
        for (let run = 0; run < 2; run += 1) {
          fold();
          expect(layout.scoreTop(), `run ${run}: Play`).toBe(where);
          unfold();
          expect([layout.scoreTop(), layout.room()], `run ${run}: Pause`).toEqual([where, 0]);
        }
      }
    });
  });
});

// 12 Test after QA fix round 3: where the score was is read during the render that changes the
// fold. The checklist's interleavings for a read made in render: renders run twice, renders that
// are thrown away, renders that fold nothing, and the window moving between any of them.
describe('useStaysOnScreen, the read at the fold’s render', () => {
  it('StrictMode’s second render reads the same page: with the window moved silently before each fold, every Play and Pause keeps the score still and scrolls once', () => {
    const layout = layOut({ below: 3000, scrollY: 600 });
    const { fold, unfold } = layout.mount({ strict: true });
    for (let run = 0; run < 3; run += 1) {
      layout.scrollsSilently(-40);
      let where = layout.scoreTop();
      const scrolls = layout.scrollBy.mock.calls.length;
      fold();
      expect(layout.scoreTop(), `run ${run}: Play`).toBe(where);
      expect(layout.scrollBy.mock.calls.length - scrolls, `run ${run}: Play scrolls`).toBe(1);
      layout.scrollsSilently(25);
      where = layout.scoreTop();
      unfold();
      expect(layout.scoreTop(), `run ${run}: Pause`).toBe(where);
      expect(layout.scrollBy.mock.calls.length - scrolls, `run ${run}: Pause scrolls`).toBe(2);
      expect(layout.room(), `run ${run}`).toBe(0);
    }
  });

  it('re-renders that fold nothing, each with the window moved silently after it, then a fold: the score stays where it is at the fold', () => {
    for (const strict of [false, true]) {
      const layout = layOut({ below: 3000, scrollY: 300 });
      const { fold, unfold, redraw } = layout.mount({ strict });
      for (const by of [50, -20, 70]) {
        redraw();
        layout.scrollsSilently(by);
      }
      let where = layout.scoreTop();
      fold();
      expect(layout.scoreTop(), `strict ${strict}: Play`).toBe(where);
      for (const by of [-30, 15]) {
        redraw(); // positions while playing
        layout.scrollsSilently(by);
      }
      where = layout.scoreTop();
      unfold();
      expect([layout.scoreTop(), layout.room()], `strict ${strict}: Pause`).toEqual([where, 0]);
    }
  });

  // The song page's fold comes from `useControlsFold`, whose state from the previous render
  // updates during render: React throws that render away and runs the component again at once.
  it('with the fold from useControlsFold (a render React throws away and runs again), Play, Show controls, Hide controls and Pause keep the score still, the window moved silently before each', () => {
    for (const strict of [false, true]) {
      const layout = layOut({ below: 3000, scrollY: 500 });
      let showControls: (shown: boolean) => void = () => {};
      let playing = false;
      function useSongPageFold() {
        const fold = useControlsFold(playing);
        showControls = (shown) => fold.onFoldedChange(!shown);
        return fold.folded;
      }
      function SongPage({ running }: { running: boolean }) {
        playing = running;
        return <layout.Shell useFolded={useSongPageFold} />;
      }
      const view = layout.mountShell(<SongPage running={false} />, { strict });
      const steps: Array<[string, () => void]> = [
        ['Play', () => view.rerender(<SongPage running />)],
        ['Show controls', () => act(() => showControls(true))],
        ['Hide controls', () => act(() => showControls(false))],
        ['Pause', () => view.rerender(<SongPage running={false} />)],
      ];
      for (const [step, press] of steps) {
        layout.scrollsSilently(-35);
        const where = layout.scoreTop();
        press();
        expect(layout.scoreTop(), `strict ${strict}: ${step}`).toBe(where);
      }
      expect(layout.room(), `strict ${strict}: paused`).toBe(0);
      view.unmount();
    }
  });

  // React can render a fold and throw it away before it commits: a transition that suspends.
  // The fold isn't one on the song page, but nothing must keep the read from a render that
  // never reached the page.
  describe('a fold rendered, thrown away, then rendered again before it commits', () => {
    function suspendedFold(layout: ReturnType<typeof layOut>, strict: boolean) {
      let resolve: () => void = () => {};
      const ready = new Promise<void>((done) => (resolve = done));
      let settled = false;
      void ready.then(() => (settled = true));
      let setFolded: (folded: boolean) => void = () => {};
      let redraw: () => void = () => {};
      function useFoldState() {
        const [folded, set] = useState(false);
        setFolded = set;
        return folded;
      }
      function Waits({ folded }: { folded: boolean }) {
        if (folded && !settled) use(ready);
        return null;
      }
      function SongPage() {
        const [, setTick] = useState(0);
        redraw = () => setTick((tick) => tick + 1);
        return (
          <layout.Shell useFolded={useFoldState}>
            {(folded) => (
              <Suspense fallback={null}>
                <Waits folded={folded} />
              </Suspense>
            )}
          </layout.Shell>
        );
      }
      const view = layout.mountShell(<SongPage />, { strict });
      return {
        view,
        /** Play in a transition that suspends: rendered, not committed. */
        foldInTransition: async () => {
          await act(async () => startTransition(() => setFolded(true)));
        },
        redraw: async () => {
          await act(async () => redraw());
        },
        /** What it waited for comes in: the fold renders again and commits. */
        finish: async () => {
          await act(async () => {
            resolve();
            await ready;
          });
        },
      };
    }

    it('with the window moved silently while it waits, the fold that commits keeps the score where it is then', async () => {
      for (const strict of [false, true]) {
        const layout = layOut({ below: 3000, scrollY: 500 });
        const page = suspendedFold(layout, strict);
        const atFirstRender = layout.scoreTop();
        await page.foldInTransition();
        // Not committed: the full controls are still drawn.
        expect(layout.foldedOnScreen(), `strict ${strict}: held`).toBe(false);
        expect(layout.scoreTop(), `strict ${strict}: held`).toBe(atFirstRender);
        layout.scrollsSilently(120);
        const where = layout.scoreTop();
        await page.finish();
        expect(layout.foldedOnScreen(), `strict ${strict}: committed`).toBe(true);
        expect(layout.scoreTop(), `strict ${strict}: committed`).toBe(where);
        expect(layout.scrollBy, `strict ${strict}`).toHaveBeenCalledTimes(1);
        page.view.unmount();
        vi.restoreAllMocks();
      }
    });

    it('with another render committed and the window moved while it waits, the fold keeps the score where it is when it commits', async () => {
      for (const strict of [false, true]) {
        const layout = layOut({ below: 3000, scrollY: 500 });
        const page = suspendedFold(layout, strict);
        await page.foldInTransition();
        layout.scrollsSilently(-60);
        await page.redraw(); // a position, still unfolded: the transition's fold is left out of it
        layout.scrollsSilently(90);
        const where = layout.scoreTop();
        await page.finish();
        expect(layout.foldedOnScreen(), `strict ${strict}: committed`).toBe(true);
        expect(layout.scoreTop(), `strict ${strict}`).toBe(where);
        page.view.unmount();
        vi.restoreAllMocks();
      }
    });
  });

  // Play brings the score on screen with a smooth scroll (useJamMode), which moves the window a
  // frame at a time; its scroll events come a frame behind each step.
  it('a Pause while Play’s smooth scroll is part way: the score stays where the scroll had got to', () => {
    for (const strict of [false, true]) {
      for (const start of [{ scrollY: 0 }, { scrollY: 200 }]) {
        const layout = layOut({ below: 3000, ...start });
        const { fold, unfold } = layout.mount({ strict });
        fold();
        // Three frames of the smooth scroll, the last one's event not yet sent.
        layout.userScrolls(40);
        layout.userScrolls(40);
        layout.scrollsSilently(40);
        const where = layout.scoreTop();
        unfold();
        expect(
          [layout.scoreTop(), layout.room()],
          `strict ${strict}, from ${start.scrollY}`,
        ).toEqual([where, 0]);
      }
    }
  });
});

// Unit 20 batch 3 (20.4a): the open loop sheet adds room at the page's end, so the score can
// be scrolled up above it. Playback closes the sheet (batch 4), the room goes, and the page is
// too short for where the window is. A phone at 390 x 844, from batch 4's measurements: the
// sheet's room is 475 px and the page without it is as tall as the window.
describe('useStaysOnScreen, the loop sheet closing under the window (20.4a)', () => {
  const SHEET_ROOM = 475;

  /** The page with the sheet open and the window as far down as it goes: the score above the sheet. */
  function sheetOpenAtPageEnd(options: { strict?: boolean } = {}) {
    const layout = layOut({ below: 400 });
    layout.page.sheet = SHEET_ROOM;
    const view = layout.mount(options);
    view.redraw();
    layout.userScrolls(10_000);
    expect(layout.scrollY()).toBe(SHEET_ROOM);
    return { layout, ...view };
  }

  it('Play in the bar with a count-in: the fold, then the sheet closing a render later, then Pause, never move the score', () => {
    for (const strict of [false, true]) {
      const { layout, fold, unfold, redraw } = sheetOpenAtPageEnd({ strict });
      const where = layout.scoreTop();

      fold(); // the count-in starts
      expect(layout.scoreTop(), `strict ${strict}: fold`).toBe(where);
      layout.page.sheet = 0;
      redraw(); // the sheet closes for the count-in's number
      expect(layout.scoreTop(), `strict ${strict}: sheet closed`).toBe(where);
      expect(layout.endRoom(), `strict ${strict}: room at the page's end`).toBeGreaterThan(0);
      unfold(); // Pause
      expect(layout.scoreTop(), `strict ${strict}: Pause`).toBe(where);
      expect(layout.room(), `strict ${strict}: no room above`).toBe(0);
    }
  });

  it('“Play loop”: the fold and the sheet closing in one render, then Pause, never move the score', () => {
    const { layout, fold, unfold } = sheetOpenAtPageEnd();
    const where = layout.scoreTop();
    layout.page.sheet = 0;
    fold();
    expect(layout.scoreTop()).toBe(where);
    unfold();
    expect(layout.scoreTop()).toBe(where);
  });

  it('the room at the end is only what the window’s place needs, and is given back when the sheet opens again', () => {
    const { layout, fold, unfold, redraw } = sheetOpenAtPageEnd();
    const where = layout.scoreTop();
    layout.page.sheet = 0;
    fold();
    // No further than the window is: the page ends where the window does.
    expect(layout.maxScroll()).toBe(layout.scrollY());
    unfold();
    expect(layout.maxScroll()).toBe(layout.scrollY());
    expect(layout.endRoom()).toBe(SHEET_ROOM);

    layout.page.sheet = SHEET_ROOM;
    redraw(); // the sheet opened again: its own room is back
    expect([layout.scoreTop(), layout.endRoom()]).toEqual([where, 0]);
  });

  it('several runs with the sheet opened before each: nothing piles up at either end', () => {
    const { layout, fold, unfold, redraw } = sheetOpenAtPageEnd();
    const where = layout.scoreTop();
    for (let run = 0; run < 4; run += 1) {
      layout.page.sheet = 0;
      fold();
      unfold();
      expect([layout.scoreTop(), layout.room(), layout.endRoom()], `run ${run}: paused`).toEqual([
        where,
        0,
        SHEET_ROOM,
      ]);
      layout.page.sheet = SHEET_ROOM;
      redraw();
      expect([layout.scoreTop(), layout.room(), layout.endRoom()], `run ${run}: reopened`).toEqual([
        where,
        0,
        0,
      ]);
    }
  });

  it('the sheet closed by hand while paused, the page at its end: the score stays, and back at the top nothing is left to put right', () => {
    const { layout, fold, unfold, redraw } = sheetOpenAtPageEnd();
    const where = layout.scoreTop();
    layout.page.sheet = 0;
    redraw();
    expect(layout.scoreTop()).toBe(where);
    layout.userScrolls(-10_000);
    const top = layout.scoreTop();
    fold();
    expect(layout.scoreTop()).toBe(top);
    unfold();
    // Back at the top of a page that needs no room: none is left at its end.
    expect([layout.scoreTop(), layout.room(), layout.endRoom()]).toEqual([top, 0, 0]);
  });

  it('with the page at its top, the sheet closing scrolls nothing and holds nothing', () => {
    const layout = layOut({ below: 400 });
    layout.page.sheet = SHEET_ROOM;
    const { fold, unfold, redraw } = layout.mount();
    redraw();
    const where = layout.scoreTop();
    fold();
    const scrolls = layout.scrollBy.mock.calls.length;
    layout.page.sheet = 0;
    redraw();
    expect(layout.scrollBy.mock.calls).toHaveLength(scrolls);
    expect([layout.scoreTop(), layout.endRoom()]).toEqual([where, 0]);
    unfold();
    expect([layout.scoreTop(), layout.room(), layout.endRoom()]).toEqual([where, 0, 0]);
  });

  it('a rotation drops the room at the page’s end with the room above', () => {
    const { layout, fold } = sheetOpenAtPageEnd();
    layout.page.sheet = 0;
    fold();
    expect(layout.endRoom()).toBeGreaterThan(0);
    layout.resize({ width: 844, full: 200 });
    expect([layout.room(), layout.endRoom()]).toEqual([0, 0]);
  });

  it('a change of height alone (a toolbar) keeps the room at the page’s end', () => {
    const { layout, fold } = sheetOpenAtPageEnd();
    layout.page.sheet = 0;
    fold();
    const held = layout.endRoom();
    layout.resized();
    expect(layout.endRoom()).toBe(held);
  });

  it('re-renders that change nothing leave the room at the end alone, the window scrolled by the user or not', () => {
    const { layout, fold, redraw } = sheetOpenAtPageEnd();
    layout.page.sheet = 0;
    fold();
    const held = layout.endRoom();
    const scrolls = layout.scrollBy.mock.calls.length;
    redraw();
    layout.userScrolls(-100);
    redraw();
    expect(layout.endRoom()).toBe(held);
    expect(layout.scrollBy.mock.calls).toHaveLength(scrolls);
  });
});

// Unit 20 batch 3 (13.31a) and the sheet: Play brings the score on screen with a smooth
// scroll of the window, started after the fold's layout effect. A Pause ends it where it has
// got to; the sheet closing a render after the fold must not.
describe('useStaysOnScreen, Play’s smooth scroll of the window', () => {
  it('a Pause part way ends the smooth scroll: the score stays where it had got to, in the frames after too', () => {
    for (const strict of [false, true]) {
      const layout = layOut({ below: 3000, scrollY: 200 });
      const { fold, unfold } = layout.mount({ strict });
      fold();
      layout.smoothScrollsTo(layout.scrollY() + 300);
      layout.frame();
      layout.frame();
      const where = layout.scoreTop();
      unfold();
      expect(layout.scoreTop(), `strict ${strict}: at the Pause`).toBe(where);
      // The step the scroll was making lands in the next frame, and is taken back in it.
      for (let frames = 0; frames < 3; frames += 1) {
        expect(layout.frame(), `strict ${strict}: still scrolling`).toBe(false);
        expect(layout.scoreTop(), `strict ${strict}: frame ${frames + 1}`).toBe(where);
      }
      expect(layout.framesAwaited(), `strict ${strict}: nothing more asked for`).toBe(0);
    }
  });

  it('Play’s own smooth scroll, started right after the fold, is left to run: nothing is set again in the next frame', () => {
    const layout = layOut({ below: 3000, scrollY: 200 });
    const { fold } = layout.mount();
    fold();
    expect(layout.framesAwaited()).toBe(0);
    const target = layout.scrollY() + 120;
    layout.smoothScrollsTo(target);
    while (layout.frame());
    expect(layout.scrollY()).toBe(target);
  });

  it('a Pause with nothing scrolling sets nothing again: the next frame scrolls nothing', () => {
    const layout = layOut({ below: 3000, scrollY: 400 });
    const { fold, unfold } = layout.mount();
    fold();
    unfold();
    const to = layout.scrollTo.mock.calls.length;
    layout.frame();
    expect(layout.scrollTo.mock.calls).toHaveLength(to);
  });

  it('a Pause and Play again before the next frame: the Pause’s place is not put back over Play’s scroll', () => {
    const layout = layOut({ below: 3000, scrollY: 400 });
    const { fold, unfold } = layout.mount();
    fold();
    layout.smoothScrollsTo(layout.scrollY() + 300);
    layout.frame();
    unfold();
    // Play again before the frame: the fold decides afresh, and its own scroll must run.
    fold();
    expect(layout.framesAwaited()).toBe(0);
  });

  it('the phone turned before the next frame after a Pause: the place of the old size is not put back', () => {
    const layout = layOut({ below: 3000, scrollY: 400 });
    const { fold, unfold } = layout.mount();
    fold();
    layout.smoothScrollsTo(layout.scrollY() + 300);
    layout.frame();
    unfold();
    expect(layout.framesAwaited()).toBe(1);
    layout.resize({ width: 844, full: 200 });
    expect(layout.framesAwaited()).toBe(0);
  });

  it('the page gone before the next frame after a Pause: nothing scrolls the window then', () => {
    const layout = layOut({ below: 3000, scrollY: 400 });
    const { fold, unfold, unmount } = layout.mount();
    fold();
    layout.smoothScrollsTo(layout.scrollY() + 300);
    layout.frame();
    unfold();
    const to = layout.scrollTo.mock.calls.length;
    unmount();
    layout.frame();
    expect(layout.scrollTo.mock.calls).toHaveLength(to);
    expect(layout.framesAwaited()).toBe(0);
  });

  it('the sheet closing a render after the fold, nothing having moved, makes no scroll of its own: the smooth scroll runs on to its end', () => {
    const layout = layOut({ below: 3000 });
    layout.page.sheet = 475;
    const { fold, redraw } = layout.mount();
    redraw();
    fold();
    const toEnds = layout.scrollTo.mock.calls.length;
    const target = layout.scrollY() + 120;
    layout.smoothScrollsTo(target);
    layout.frame();
    const scrolls = layout.scrollBy.mock.calls.length;
    layout.page.sheet = 0;
    redraw();
    expect(layout.scrollTo.mock.calls, 'no instant scroll to a place').toHaveLength(toEnds);
    expect(layout.scrollBy.mock.calls, 'no instant scroll by a distance').toHaveLength(scrolls);
    while (layout.frame());
    expect(layout.scrollY()).toBe(target);
  });

  it('a fold with no smooth scroll running scrolls to where the window already is: nothing moves', () => {
    const layout = layOut({ below: 3000, scrollY: 400 });
    const { fold } = layout.mount();
    const where = layout.scoreTop();
    fold();
    expect(layout.scrollTo).toHaveBeenCalledTimes(1);
    expect(layout.scoreTop()).toBe(where);
  });
});

// Unit 20 batch 3 (20.7a): the app's banner (offline, a new version) is in the page's flow
// above the song. It coming must not move the score, wherever the window is.
describe('useStaysOnScreen, the app’s banner above the song (20.7a)', () => {
  const BANNER = 64;

  it('appearing and going on a long page, scrolled: the window makes up for both', () => {
    const layout = layOut({ below: 3000, scrollY: 400 });
    const { redraw } = layout.mount();
    const where = layout.scoreTop();
    layout.page.banner = BANNER;
    redraw();
    expect([layout.scoreTop(), layout.scrollY()]).toEqual([where, 400 + BANNER]);
    layout.page.banner = 0;
    redraw();
    expect([layout.scoreTop(), layout.scrollY(), layout.room(), layout.endRoom()]).toEqual([
      where,
      400,
      0,
      0,
    ]);
  });

  it('appearing at the top of a page that can’t scroll: room at the page’s end lets the window make up for it', () => {
    const layout = layOut();
    const { redraw, fold, unfold } = layout.mount();
    const where = layout.scoreTop();
    layout.page.banner = BANNER;
    redraw();
    expect([layout.scoreTop(), layout.scrollY()]).toEqual([where, BANNER]);
    expect(layout.endRoom()).toBeGreaterThan(0);
    // Play and Pause after it are as still as before it.
    fold();
    expect(layout.scoreTop()).toBe(where);
    unfold();
    expect([layout.scoreTop(), layout.room()]).toEqual([where, 0]);
  });

  it('appearing while playing with room held above the score: the room gives way to it, and the Pause is still', () => {
    const layout = layOut();
    const { redraw, fold, unfold } = layout.mount();
    const where = layout.scoreTop();
    fold();
    expect(layout.room()).toBe(240);
    layout.page.banner = BANNER;
    redraw();
    expect([layout.scoreTop(), layout.room(), layout.scrollY()]).toEqual([where, 240 - BANNER, 0]);
    unfold();
    expect([layout.scoreTop(), layout.room()]).toEqual([where, 0]);
  });

  it('a banner that keeps its room when it goes (as the app’s does on a play screen) changes nothing', () => {
    const layout = layOut({ below: 3000 });
    const { redraw } = layout.mount();
    layout.page.banner = BANNER;
    redraw();
    layout.userScrolls(-10_000); // up to read it
    const where = layout.scoreTop();
    const scrolls = layout.scrollBy.mock.calls.length;
    // Its words go and its box stays: the page is laid out the same.
    redraw();
    expect(layout.scoreTop()).toBe(where);
    expect(layout.scrollBy.mock.calls).toHaveLength(scrolls);
  });

  it('with the fold in the same render (the connection goes as Play is pressed): one correction for both', () => {
    for (const start of [{}, { below: 3000, scrollY: 400 }]) {
      const layout = layOut(start);
      const { fold, unfold } = layout.mount();
      const where = layout.scoreTop();
      layout.page.banner = BANNER;
      fold();
      expect(layout.scoreTop(), JSON.stringify(start)).toBe(where);
      unfold();
      expect([layout.scoreTop(), layout.room()], JSON.stringify(start)).toEqual([where, 0]);
    }
  });
});

// Unit 20 batch 3, Test: what Build's notes left unproven. Each case runs StrictMode or not
// where a second run of an effect could change the count.
describe('useStaysOnScreen, the frame after a Pause and the user’s own scroll', () => {
  it('a scroll by the user in the one frame after a Pause is put back, once; from the next frame on the window is theirs', () => {
    for (const strict of [false, true]) {
      const layout = layOut({ below: 3000, scrollY: 400 });
      const { fold, unfold } = layout.mount({ strict });
      fold();
      unfold();
      const place = layout.scrollY();
      const where = layout.scoreTop();
      expect(layout.framesAwaited(), `strict ${strict}: one frame asked for`).toBe(1);
      // A wheel notch or a drag that lands before the next frame is drawn.
      layout.userScrolls(120);
      layout.frame();
      expect([layout.scrollY(), layout.scoreTop()], `strict ${strict}: put back`).toEqual([
        place,
        where,
      ]);
      expect(layout.framesAwaited(), `strict ${strict}: nothing more asked for`).toBe(0);
      layout.userScrolls(120);
      layout.frame();
      layout.frame();
      expect(layout.scrollY(), `strict ${strict}: the next scroll is the user’s`).toBe(place + 120);
    }
  });

  it('a scroll by the user in the frame after Play, or after the banner or the sheet changed, is never put back', () => {
    const layout = layOut({ below: 3000, scrollY: 400 });
    const { fold, redraw } = layout.mount();
    fold();
    layout.userScrolls(50);
    layout.frame();
    const afterPlay = layout.scrollY();
    layout.page.banner = 64;
    redraw();
    layout.userScrolls(50);
    layout.frame();
    expect(layout.scrollY()).toBe(afterPlay + 64 + 50);
    layout.page.sheet = 300;
    redraw();
    layout.userScrolls(50);
    layout.frame();
    expect(layout.scrollY()).toBe(afterPlay + 64 + 100);
    expect(layout.scrollTo).toHaveBeenCalledTimes(1); // the fold's own, to where the window was
  });
});

describe('useStaysOnScreen, the window’s height alone changing while room is held at the page’s end', () => {
  const BANNER = 64;
  const SHEET_ROOM = 300;

  /** The banner came at the top of a page that can't scroll: the window is held 64 px down by room at the end. */
  function bannerOnShortPage(strict: boolean) {
    const layout = layOut();
    const view = layout.mount({ strict });
    layout.page.banner = BANNER;
    view.redraw();
    expect(layout.endRoom()).toBeGreaterThan(0);
    return { layout, ...view };
  }

  /** Playing, the sheet closed under a window at the page's end: the score in the window, room held at the end. */
  function playingOverClosedSheet(strict: boolean) {
    const layout = layOut({ below: 400 });
    layout.page.sheet = SHEET_ROOM;
    const view = layout.mount({ strict });
    view.redraw();
    layout.userScrolls(10_000);
    layout.page.sheet = 0;
    view.fold();
    expect(layout.endRoom()).toBeGreaterThan(0);
    return { layout, ...view };
  }

  const inWindow = (layout: ReturnType<typeof layOut>) =>
    layout.scoreTop() >= 0 && layout.scoreTop() < layout.page.viewport;

  it('a shorter window (a toolbar showing, the keyboard) moves nothing, and the next Play and Pause are still', () => {
    for (const strict of [false, true]) {
      for (const start of [bannerOnShortPage, playingOverClosedSheet]) {
        const { layout, fold, unfold } = start(strict);
        const where = layout.scoreTop();
        const scrolls = layout.scrollBy.mock.calls.length;
        layout.resizeHeight(500);
        const name = `${start.name}, strict ${strict}`;
        expect(layout.scoreTop(), `${name}: at the resize`).toBe(where);
        expect(layout.scrollBy.mock.calls, `${name}: nothing scrolled`).toHaveLength(scrolls);
        expect(inWindow(layout), `${name}: score in the window`).toBe(true);
        unfold();
        fold();
        expect(layout.scoreTop(), `${name}: Play`).toBe(where);
        unfold();
        expect(layout.scoreTop(), `${name}: Pause`).toBe(where);
      }
    }
  });

  it('a taller window (a toolbar sliding away) pulls the window back by no more than it grew: the score moves down, stays in the window, and nothing pushes it further', () => {
    for (const strict of [false, true]) {
      for (const start of [bannerOnShortPage, playingOverClosedSheet]) {
        const { layout, fold, unfold } = start(strict);
        const where = layout.scoreTop();
        const grew = 30;
        layout.resizeHeight(layout.page.viewport + grew);
        const name = `${start.name}, strict ${strict}`;
        const moved = layout.scoreTop() - where;
        expect(moved, `${name}: down, by at most what the window grew`).toBeGreaterThanOrEqual(0);
        expect(moved, `${name}: down, by at most what the window grew`).toBeLessThanOrEqual(grew);
        expect(inWindow(layout), `${name}: score in the window`).toBe(true);
        // The room kept is the old height's; the next change works it out afresh.
        const there = layout.scoreTop();
        unfold();
        expect(layout.scoreTop(), `${name}: Pause`).toBe(there);
        fold();
        expect(layout.scoreTop(), `${name}: Play`).toBe(there);
        unfold();
        expect([layout.scoreTop(), layout.room()], `${name}: Pause again`).toEqual([there, 0]);
      }
    }
  });

  it('the height going back and forth (a toolbar, several times) never adds room or walks the score away', () => {
    const { layout } = playingOverClosedSheet(false);
    const held = layout.endRoom();
    const tops = new Set<number>();
    for (let times = 0; times < 4; times += 1) {
      layout.resizeHeight(860);
      layout.resizeHeight(800);
      tops.add(layout.scoreTop());
      expect(layout.endRoom()).toBe(held);
    }
    expect(tops.size).toBe(1);
  });
});

describe('useStaysOnScreen, the fold, the banner and the sheet at once', () => {
  const SHEET_ROOM = 475;
  const BANNER = 64;

  function sheetOpenAtPageEnd(strict: boolean) {
    const layout = layOut({ below: 400 });
    layout.page.sheet = SHEET_ROOM;
    const view = layout.mount({ strict });
    view.redraw();
    layout.userScrolls(10_000);
    return { layout, ...view };
  }

  it('one render folds the controls, closes the sheet and brings the banner: one correction, and the Pause that takes the banner away is still too', () => {
    for (const strict of [false, true]) {
      const { layout, fold, unfold } = sheetOpenAtPageEnd(strict);
      const where = layout.scoreTop();
      const scrolls = layout.scrollBy.mock.calls.length;
      layout.page.sheet = 0;
      layout.page.banner = BANNER;
      fold();
      expect(layout.scoreTop(), `strict ${strict}: all three`).toBe(where);
      expect(layout.scrollBy.mock.calls, `strict ${strict}: scrolled once`).toHaveLength(
        scrolls + 1,
      );
      layout.frame();
      expect(layout.scoreTop(), `strict ${strict}: the frame after`).toBe(where);
      layout.page.banner = 0;
      unfold();
      layout.frame();
      expect([layout.scoreTop(), layout.room()], `strict ${strict}: Pause`).toEqual([where, 0]);
    }
  });

  it('three renders inside one frame, in every order: the score is where it was after each', () => {
    type View = ReturnType<typeof sheetOpenAtPageEnd>;
    const steps = {
      fold: (view: View) => view.fold(),
      sheet: (view: View) => {
        view.layout.page.sheet = 0;
        view.redraw();
      },
      banner: (view: View) => {
        view.layout.page.banner = BANNER;
        view.redraw();
      },
    };
    type Step = keyof typeof steps;
    const orders: Step[][] = [
      ['fold', 'sheet', 'banner'],
      ['fold', 'banner', 'sheet'],
      ['sheet', 'fold', 'banner'],
      ['sheet', 'banner', 'fold'],
      ['banner', 'fold', 'sheet'],
      ['banner', 'sheet', 'fold'],
    ];
    for (const strict of [false, true]) {
      for (const order of orders) {
        const view = sheetOpenAtPageEnd(strict);
        const where = view.layout.scoreTop();
        for (const step of order) {
          steps[step](view);
          expect(view.layout.scoreTop(), `strict ${strict}, ${order.join(' > ')}: ${step}`).toBe(
            where,
          );
        }
        view.layout.frame();
        view.unfold();
        view.layout.frame();
        expect(
          [view.layout.scoreTop(), view.layout.room()],
          `strict ${strict}, ${order.join(' > ')}: Pause`,
        ).toEqual([where, 0]);
        view.unmount();
      }
    }
  });
});

// Two narrow windows Build's list names without a test. Each is pinned as it is today; see
// docs/units/20-loose-ends.md, Batch 3, Test, Bugs found.
describe('useStaysOnScreen, the banner changing while a smooth scroll’s step is on its way', () => {
  it('in the frame after a Pause that cut Play’s scroll short: the Pause’s place is not set again, and the step lands, once', () => {
    const layout = layOut({ below: 3000, scrollY: 200 });
    const { fold, unfold, redraw } = layout.mount();
    fold();
    layout.smoothScrollsTo(layout.scrollY() + 300);
    layout.frame();
    layout.frame();
    unfold();
    const where = layout.scoreTop();
    layout.page.banner = 64;
    redraw();
    expect(layout.scoreTop()).toBe(where);
    expect(layout.framesAwaited()).toBe(0);
    layout.frame();
    // One frame's step of the scroll that was cut short (the model's is 40 px), never more.
    expect(layout.scoreTop()).toBe(where - 40);
    layout.frame();
    layout.frame();
    expect(layout.scoreTop()).toBe(where - 40);
  });

  it('while Play’s scroll is still bringing the score on screen: the scroll ends there, a step past where it had got to', () => {
    const layout = layOut({ below: 3000, scrollY: 200 });
    const { fold, redraw } = layout.mount();
    fold();
    const target = layout.scrollY() + 300;
    layout.smoothScrollsTo(target);
    layout.frame();
    layout.frame();
    const where = layout.scoreTop();
    layout.page.banner = 64;
    redraw();
    expect(layout.scoreTop()).toBe(where);
    expect(layout.frame(), 'the smooth scroll is over').toBe(false);
    expect(layout.scoreTop()).toBe(where - 40);
    // Not where Play was taking it: what is left of the scroll is never made.
    expect(layout.scrollY()).toBeLessThan(target + 64);
    layout.frame();
    expect(layout.scoreTop()).toBe(where - 40);
  });
});

// The practice screen mounts the hook with nothing that folds and no room above the score
// (`LoopPracticePage.tsx`): its `layout` is the app's banner, its line about a session that
// couldn't be sent or is waiting, and the player's error line.
describe('useStaysOnScreen on the practice screen (no fold, no room above)', () => {
  const BANNER = 64;
  const LINE = 48;
  const starts = [{}, { below: 3000, scrollY: 400 }];

  it('its session line or error line coming and going moves nothing, at the top of a page that can’t scroll or scrolled', () => {
    for (const strict of [false, true]) {
      for (const start of starts) {
        const layout = layOut({ ...start, practice: true });
        const { redraw } = layout.mount({ strict });
        const where = layout.scoreTop();
        const name = `strict ${strict}, ${JSON.stringify(start)}`;
        layout.page.notice = LINE;
        redraw();
        expect(layout.scoreTop(), `${name}: the line came`).toBe(where);
        layout.page.notice = 2 * LINE; // one line gives way to a taller one
        redraw();
        expect(layout.scoreTop(), `${name}: a taller line`).toBe(where);
        layout.page.notice = 0;
        redraw();
        expect(layout.scoreTop(), `${name}: the line went`).toBe(where);
        expect(layout.endRoom(), `${name}: no room left at the end`).toBe(0);
        expect(layout.room(), `${name}: none above, ever`).toBe(0);
        expect(layout.framesAwaited(), `${name}: no frame asked for`).toBe(0);
      }
    }
  });

  it('the connection going with a session waiting (the banner and the line in one render), then back: nothing moves', () => {
    for (const strict of [false, true]) {
      for (const start of starts) {
        const layout = layOut({ ...start, practice: true });
        const { redraw } = layout.mount({ strict });
        const where = layout.scoreTop();
        const name = `strict ${strict}, ${JSON.stringify(start)}`;
        layout.page.banner = BANNER;
        layout.page.notice = LINE;
        redraw();
        expect(layout.scoreTop(), `${name}: offline`).toBe(where);
        // Back online: the line goes, the banner keeps its box (as the app's does there).
        layout.page.notice = 0;
        redraw();
        expect(layout.scoreTop(), `${name}: online`).toBe(where);
      }
    }
  });

  it('re-renders with the same lines scroll nothing, wherever the user has scrolled to since', () => {
    const layout = layOut({ below: 3000, scrollY: 400, practice: true });
    const { redraw } = layout.mount();
    layout.page.notice = LINE;
    redraw();
    const scrolls = layout.scrollBy.mock.calls.length;
    layout.userScrolls(-150);
    redraw();
    redraw();
    expect(layout.scrollBy.mock.calls).toHaveLength(scrolls);
    expect(layout.scrollTo).not.toHaveBeenCalled();
  });
});
