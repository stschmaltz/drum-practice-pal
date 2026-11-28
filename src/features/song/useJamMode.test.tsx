import { useRef } from 'react';
import { act, fireEvent, render } from '@testing-library/react';
import type { PlayerService } from '@/features/player/PlayerService';
import { loopPlayer } from '@/test/loopPlayer';
import { TURN_REDRAW_WAIT_MS } from './turnWatch';
import { useJamMode, type ScoreOnScreen } from './useJamMode';

/**
 * When the score box is brought into the window. jsdom has no
 * `scrollIntoView`, so the box gets one that records how it was asked;
 * frames run when the test says so.
 */
function setup(
  start: { scoreOnScreen: ScoreOnScreen; scoreCovered?: boolean; running?: boolean },
  { strict = false }: { strict?: boolean } = {},
) {
  const { player, engine } = loopPlayer();
  const brought: ScrollIntoViewOptions[] = [];
  let frames: { id: number; run: FrameRequestCallback }[] = [];
  let ids = 0;
  vi.stubGlobal('requestAnimationFrame', (run: FrameRequestCallback) => {
    ids += 1;
    frames.push({ id: ids, run });
    return ids;
  });
  vi.stubGlobal('cancelAnimationFrame', (id: number) => {
    frames = frames.filter((frame) => frame.id !== id);
  });
  vi.stubGlobal('innerWidth', 390);

  function Screen({
    service,
    scoreOnScreen,
    scoreCovered = false,
    running,
  }: {
    service: PlayerService | null;
    scoreOnScreen: ScoreOnScreen;
    scoreCovered?: boolean;
    running?: boolean;
  }) {
    const scrollRef = useRef<HTMLDivElement>(null);
    const stickyBarRef = useRef<HTMLDivElement>(null);
    useJamMode(
      service,
      { scrollRef, stickyBarRef },
      { seekOnTap: true, scoreOnScreen, scoreCovered, running },
    );
    return (
      <>
        <div ref={stickyBarRef} />
        <div
          ref={(element) => {
            scrollRef.current = element;
            if (element) {
              element.scrollIntoView = (options) => brought.push(options as ScrollIntoViewOptions);
            }
          }}
        />
      </>
    );
  }

  let props: {
    scoreOnScreen: ScoreOnScreen;
    scoreCovered: boolean;
    running?: boolean;
  } = { scoreCovered: false, ...start };
  const view = render(<Screen service={player} {...props} />, { reactStrictMode: strict });
  return {
    brought,
    /** How the box was asked on screen since the last look, oldest first. */
    taken() {
      return brought.splice(0).map(({ block, behavior }) => `${block} ${behavior}`);
    },
    set(next: Partial<typeof props>) {
      props = { ...props, ...next };
      view.rerender(<Screen service={player} {...props} />);
    },
    /** The window resized to `width` (the same width: its height alone changed). */
    resize(width: number) {
      vi.stubGlobal('innerWidth', width);
      fireEvent(window, new Event('resize'));
    },
    /** The next frame's callbacks. */
    frame() {
      const due = frames;
      frames = [];
      for (const { run } of due) run(0);
    },
    framesAwaited: () => frames.length,
    /** alphaTab has drawn the score again. */
    redrawn: () => act(() => engine.fire('rendered', undefined)),
    unmount: view.unmount,
  };
}

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

describe('useJamMode, the score brought on screen', () => {
  it('when playback starts: smoothly, only as far as it has to; for picking bars, to the top', () => {
    const screen = setup({ scoreOnScreen: null });
    expect(screen.taken()).toEqual([]);
    screen.set({ scoreOnScreen: 'playing' });
    expect(screen.taken()).toEqual(['nearest smooth']);
    screen.set({ scoreOnScreen: null });
    screen.set({ scoreOnScreen: 'picking-bars' });
    expect(screen.taken()).toEqual(['start smooth']);
  });

  it('re-renders while playing bring nothing', () => {
    const screen = setup({ scoreOnScreen: 'playing' });
    screen.taken();
    screen.set({});
    screen.set({});
    expect(screen.taken()).toEqual([]);
    expect(screen.framesAwaited()).toBe(0);
  });
});

describe('useJamMode, a turn of the device while playing (13.29)', () => {
  it('brings the score back at once in the frame of the turn, and once more when the score is drawn for the new width', () => {
    const screen = setup({ scoreOnScreen: 'playing' });
    screen.taken();
    screen.resize(844);
    // Not inside the resize event: other listeners (the room dropped at a turn) come first.
    expect(screen.taken()).toEqual([]);
    screen.frame();
    expect(screen.taken()).toEqual(['nearest instant']);
    screen.redrawn();
    expect(screen.taken()).toEqual(['nearest instant']);
    // That was the turn's drawing: a later one is something else's.
    screen.redrawn();
    expect(screen.taken()).toEqual([]);
  });

  it('a turn that stays below 768 px (320 to 640 and back) counts each time', () => {
    vi.stubGlobal('innerWidth', 320);
    const screen = setup({ scoreOnScreen: 'playing' });
    vi.stubGlobal('innerWidth', 320);
    screen.taken();
    for (const width of [640, 320, 640]) {
      screen.resize(width);
      screen.frame();
      expect(screen.taken(), `turned to ${width}`).toEqual(['nearest instant']);
    }
  });

  it('a change of height alone (a toolbar sliding away as the user scrolls) brings nothing, nor does a drawing after it', () => {
    const screen = setup({ scoreOnScreen: 'playing' });
    screen.taken();
    screen.resize(390);
    screen.frame();
    screen.redrawn();
    expect(screen.taken()).toEqual([]);
  });

  it('a drawing with no turn before it (a loop’s bars, a layout) brings nothing', () => {
    const screen = setup({ scoreOnScreen: 'playing' });
    screen.taken();
    screen.redrawn();
    expect(screen.taken()).toEqual([]);
  });

  it('a drawing long after a turn is not the turn’s', () => {
    vi.useFakeTimers({ toFake: ['performance'] });
    const screen = setup({ scoreOnScreen: 'playing' });
    screen.taken();
    screen.resize(844);
    screen.frame();
    screen.taken();
    vi.advanceTimersByTime(TURN_REDRAW_WAIT_MS + 1);
    screen.redrawn();
    expect(screen.taken()).toEqual([]);
  });

  it('two turns in one frame bring it once', () => {
    const screen = setup({ scoreOnScreen: 'playing' });
    screen.taken();
    screen.resize(844);
    screen.resize(390);
    screen.frame();
    expect(screen.taken()).toEqual(['nearest instant']);
  });

  // Copilot review on #49: "Show controls" unfolds the bar while the song plays on, and the
  // screen then asks for nothing at a start (`scoreOnScreen` null). The turn is still a turn.
  it('playing with the controls shown (Show controls): a turn still brings the score, in its frame and at its drawing', () => {
    const screen = setup({ scoreOnScreen: 'playing', running: true });
    screen.taken();
    screen.set({ scoreOnScreen: null });
    expect(screen.taken(), 'Show controls scrolls nothing').toEqual([]);
    screen.resize(844);
    screen.frame();
    expect(screen.taken()).toEqual(['nearest instant']);
    screen.redrawn();
    expect(screen.taken()).toEqual(['nearest instant']);
    // Paused there: nothing more listens.
    screen.set({ running: false });
    screen.resize(390);
    screen.frame();
    screen.redrawn();
    expect(screen.taken()).toEqual([]);
  });

  it('running while bars are being picked: a turn brings nothing', () => {
    const screen = setup({ scoreOnScreen: 'picking-bars', running: true });
    screen.taken();
    screen.resize(844);
    screen.frame();
    screen.redrawn();
    expect(screen.taken()).toEqual([]);
  });

  it('while nothing plays, or while bars are being picked, a turn brings nothing', () => {
    for (const scoreOnScreen of [null, 'picking-bars'] as const) {
      const screen = setup({ scoreOnScreen });
      screen.taken();
      screen.resize(844);
      screen.frame();
      screen.redrawn();
      expect(screen.taken(), String(scoreOnScreen)).toEqual([]);
      screen.unmount();
    }
  });

  it('paused before the frame of the turn, or the screen left: nothing is brought, and nothing is left listening', () => {
    const removed = vi.spyOn(window, 'removeEventListener');
    const screen = setup({ scoreOnScreen: 'playing' });
    screen.taken();
    screen.resize(844);
    screen.set({ scoreOnScreen: null });
    expect(screen.framesAwaited()).toBe(0);
    screen.frame();
    screen.redrawn();
    expect(screen.taken()).toEqual([]);

    screen.set({ scoreOnScreen: 'playing' });
    screen.taken();
    screen.resize(390);
    screen.unmount();
    expect(screen.framesAwaited()).toBe(0);
    expect(removed.mock.calls.filter(([type]) => type === 'resize').length).toBeGreaterThanOrEqual(
      2,
    );
  });
});

// 20 batch 3 Test: the turn's listeners (a window `resize`, the player's `rendered`) under
// StrictMode, where the effect that adds them runs, is cleaned up and runs again. A listener
// left from the first run would bring the score twice.
describe('useJamMode, a turn of the device under StrictMode', () => {
  it('brings the score once in the frame of each turn and once at its drawing, and nothing after the screen has gone', () => {
    const live = { added: 0, removed: 0 };
    const add = window.addEventListener.bind(window);
    const remove = window.removeEventListener.bind(window);
    vi.spyOn(window, 'addEventListener').mockImplementation(((...args: Parameters<typeof add>) => {
      if (args[0] === 'resize') live.added += 1;
      add(...args);
    }) as typeof window.addEventListener);
    vi.spyOn(window, 'removeEventListener').mockImplementation(((
      ...args: Parameters<typeof remove>
    ) => {
      if (args[0] === 'resize') live.removed += 1;
      remove(...args);
    }) as typeof window.removeEventListener);

    const screen = setup({ scoreOnScreen: 'playing' }, { strict: true });
    expect(live.added - live.removed, 'one resize listener while playing').toBe(1);
    screen.taken();
    for (const width of [844, 390, 844]) {
      screen.resize(width);
      expect(screen.framesAwaited(), `to ${width}: one frame asked for`).toBe(1);
      screen.frame();
      expect(screen.taken(), `to ${width}: the frame of the turn`).toEqual(['nearest instant']);
      screen.redrawn();
      expect(screen.taken(), `to ${width}: its drawing`).toEqual(['nearest instant']);
    }
    // Paused between a turn and its drawing: the listeners go with the run, the player's too,
    // so the drawing that comes after brings nothing.
    screen.resize(390);
    screen.set({ scoreOnScreen: null });
    expect(live.added - live.removed, 'none once paused').toBe(0);
    expect(screen.framesAwaited()).toBe(0);
    screen.redrawn();
    screen.resize(844);
    screen.frame();
    screen.redrawn();
    expect(screen.taken()).toEqual([]);
    screen.resize(390);

    // Playing again, a turn, and the screen left before its frame or its drawing.
    screen.set({ scoreOnScreen: 'playing' });
    screen.taken();
    expect(live.added - live.removed, 'one again').toBe(1);
    screen.resize(844);
    screen.unmount();
    expect(live.added - live.removed, 'none once the screen has gone').toBe(0);
    expect(screen.framesAwaited()).toBe(0);
    screen.redrawn();
    expect(screen.taken()).toEqual([]);
  });

  it('the fold, a turn and the sheet closing before one frame: the score is brought once in that frame for each cause, never twice for one', () => {
    for (const strict of [false, true]) {
      const screen = setup({ scoreOnScreen: null, scoreCovered: true }, { strict });
      screen.set({ scoreOnScreen: 'playing' });
      expect(screen.taken(), `strict ${strict}: Play`).toEqual(['nearest smooth']);
      screen.resize(844);
      screen.set({ scoreCovered: false });
      expect(screen.taken(), `strict ${strict}: nothing before the frame`).toEqual([]);
      expect(screen.framesAwaited(), `strict ${strict}: the turn's frame and the sheet's`).toBe(2);
      screen.frame();
      expect(screen.taken(), `strict ${strict}: the frame`).toEqual([
        'nearest instant',
        'nearest instant',
      ]);
      screen.redrawn();
      expect(screen.taken(), `strict ${strict}: the turn's drawing`).toEqual(['nearest instant']);
      screen.frame();
      screen.redrawn();
      expect(screen.taken(), `strict ${strict}: nothing more`).toEqual([]);
      screen.unmount();
    }
  });
});

describe('useJamMode, the sheet over the score going while it plays (20.4a)', () => {
  it('brings the score on screen once more, at once, in the next frame', () => {
    const screen = setup({ scoreOnScreen: null, scoreCovered: true });
    // Play in the bar with a count-in: the controls fold, and the sheet closes a render later.
    screen.set({ scoreOnScreen: 'playing' });
    expect(screen.taken()).toEqual(['nearest smooth']);
    screen.set({ scoreCovered: false });
    expect(screen.taken()).toEqual([]);
    screen.frame();
    expect(screen.taken()).toEqual(['nearest instant']);
    expect(screen.framesAwaited()).toBe(0);
  });

  it('“Play loop”: the fold and the sheet closing in one render bring it smoothly, then make sure of it', () => {
    const screen = setup({ scoreOnScreen: null, scoreCovered: true });
    screen.set({ scoreOnScreen: 'playing', scoreCovered: false });
    expect(screen.taken()).toEqual(['nearest smooth']);
    screen.frame();
    expect(screen.taken()).toEqual(['nearest instant']);
  });

  it('the sheet opened while playing (for the loop’s speed) brings nothing', () => {
    const screen = setup({ scoreOnScreen: 'playing', scoreCovered: false });
    screen.taken();
    screen.set({ scoreCovered: true });
    screen.frame();
    expect(screen.taken()).toEqual([]);
  });

  it('the sheet closed while paused brings nothing, then or at the next Play beyond Play’s own', () => {
    const screen = setup({ scoreOnScreen: null, scoreCovered: true });
    screen.set({ scoreCovered: false });
    screen.frame();
    expect(screen.taken()).toEqual([]);
    screen.set({ scoreOnScreen: 'playing' });
    screen.frame();
    expect(screen.taken()).toEqual(['nearest smooth']);
  });

  it('paused, or the screen left, before that frame: nothing is brought', () => {
    const screen = setup({ scoreOnScreen: 'playing', scoreCovered: true });
    screen.taken();
    screen.set({ scoreCovered: false });
    screen.set({ scoreOnScreen: null });
    screen.frame();
    expect(screen.taken()).toEqual([]);

    screen.set({ scoreOnScreen: 'playing', scoreCovered: true });
    screen.taken();
    screen.set({ scoreCovered: false });
    screen.unmount();
    expect(screen.framesAwaited()).toBe(0);
  });

  it('under StrictMode the sheet going still brings it once', () => {
    const { player } = loopPlayer();
    const brought: string[] = [];
    let frames: FrameRequestCallback[] = [];
    vi.stubGlobal('requestAnimationFrame', (run: FrameRequestCallback) => frames.push(run));
    vi.stubGlobal('cancelAnimationFrame', (id: number) => {
      frames[id - 1] = () => {};
    });
    function Screen({ covered }: { covered: boolean }) {
      const scrollRef = useRef<HTMLDivElement>(null);
      const stickyBarRef = useRef<HTMLDivElement>(null);
      useJamMode(
        player,
        { scrollRef, stickyBarRef },
        { seekOnTap: true, scoreOnScreen: 'playing', scoreCovered: covered },
      );
      return (
        <div
          ref={(element) => {
            scrollRef.current = element;
            if (element) {
              element.scrollIntoView = (options) =>
                brought.push((options as ScrollIntoViewOptions).behavior ?? '');
            }
          }}
        />
      );
    }
    const view = render(<Screen covered />, { reactStrictMode: true });
    brought.length = 0;
    view.rerender(<Screen covered={false} />);
    const due = frames;
    frames = [];
    for (const run of due) run(0);
    expect(brought).toEqual(['instant']);
  });
});
