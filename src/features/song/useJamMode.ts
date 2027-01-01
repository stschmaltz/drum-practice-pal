import { useEffect, useRef, type RefObject } from 'react';
import { canPlay } from '@/features/player/controlGates';
import type { PlayerService } from '@/features/player/PlayerService';
import { createTurnWatch } from './turnWatch';

/** Space left between the sticky bar and the score box after the scroll. */
const GAP_BELOW_STICKY_BAR_PX = 8;

interface JamModeRefs {
  /** The score box alphaTab scrolls inside. */
  scrollRef: RefObject<HTMLElement | null>;
  /** The sticky bar (readout and Pause) at the top of the window. */
  stickyBarRef: RefObject<HTMLElement | null>;
  /** The controls bar, which sticks under the sticky bar while folded (playing). */
  stickyControlsRef?: RefObject<HTMLElement | null>;
}

/**
 * When the score box is brought into the window. `playing`: whenever the
 * controls fold away while playback runs (its start, and Hide controls), as
 * close as it needs to move to be fully visible. `picking-bars`: its top right under the
 * sticky bar, because below 1024 px the loop sheet covers the lower part of the
 * window and the staff is at the top of the box.
 */
export type ScoreOnScreen = 'playing' | 'picking-bars' | null;

export interface JamModeOptions {
  /** False while taps mean something else: picking a loop's bars (useLoopPractice). */
  seekOnTap: boolean;
  scoreOnScreen: ScoreOnScreen;
  /**
   * Something lies over the score and takes room on the page while it does
   * (the Tab page's open loop sheet), or a routine's step is about to join the
   * sticky bar above it (the practice screen). When it goes while the score is
   * `playing`, the score is brought on screen once more: the page under the
   * window has just changed, and whatever kept the score where it was through
   * that (`useStaysOnScreen`) may have broken off the scroll that was bringing
   * it on.
   */
  scoreCovered?: boolean;
  /**
   * Playback is running (playing or counting in) on a score this screen
   * shows, whatever `scoreOnScreen` says: a turn of the device then brings the
   * score back (13.29). It is its own flag because `scoreOnScreen` is null
   * while the song plays on with the controls shown ("Show controls"), which
   * asks for no scroll at a start but is still a count-in or a bar being
   * played. Left out, it is `scoreOnScreen === 'playing'`.
   */
  running?: boolean;
}

/**
 * Jam mode's behaviour on top of the player: a tapped bar is where playback
 * goes next (playing or paused), and the score box comes on screen when
 * playback starts or the user is about to pick bars on it.
 */
export function useJamMode(
  player: PlayerService | null,
  refs: JamModeRefs,
  { seekOnTap, scoreOnScreen, scoreCovered = false, running }: JamModeOptions,
): void {
  useSeekOnTap(player, seekOnTap);
  useScoreOnScreen(refs, scoreOnScreen, scoreCovered);
  // Never while bars are being picked: the score is where the form put it, above the sheet.
  const turnsBringScore =
    running === undefined
      ? scoreOnScreen === 'playing'
      : running && scoreOnScreen !== 'picking-bars';
  useScoreOnScreenAfterTurn(player, refs, turnsBringScore);
}

function useSeekOnTap(player: PlayerService | null, enabled: boolean): void {
  useEffect(() => {
    if (!player || !enabled) return;
    return player.on('barTapped', ({ barNumber }) => {
      // Taps arrive once the score is drawn (they pick a loop's bars then); a seek waits for the song.
      if (!canPlay(player, player.getSnapshot())) return;
      player.seekToBar(barNumber);
    });
  }, [player, enabled]);
}

/**
 * alphaTab keeps the cursor in view inside the box (scrollElement); this makes
 * sure the box itself is in the window, which on a short screen it may not
 * be, without sliding it under the sticky bar.
 */
function useScoreOnScreen(refs: JamModeRefs, when: ScoreOnScreen, covered: boolean): void {
  const { scrollRef, stickyBarRef, stickyControlsRef } = refs;
  useEffect(() => {
    if (when === null) return;
    // 'nearest' leaves the page alone when the box is already fully visible,
    // and only when the controls fold (a start, or Hide controls), so it never fights the user
    // scrolling the page while playing.
    bringScoreOnScreen(
      { scrollRef, stickyBarRef, stickyControlsRef },
      when === 'picking-bars' ? 'start' : 'nearest',
      'smooth',
    );
  }, [when, scrollRef, stickyBarRef, stickyControlsRef]);

  // Playback with a count-in closes the loop sheet a render after it folds the controls
  // (20.4a): the scroll above has started by then, and keeping the score still as the
  // sheet's room goes can end it part way, the score's top left under the sticky bars.
  // Only its going, never its coming: opening the sheet mid-play scrolls nothing.
  const playing = when === 'playing';
  const wasCovered = useRef(covered);
  useEffect(() => {
    const uncovered = wasCovered.current && !covered;
    wasCovered.current = covered;
    if (!playing || !uncovered) return;
    // At once, not animated: a second smooth scroll asked for just after the first was ended
    // doesn't run at all (Chromium with a touch screen, a tablet's page at its end). And in
    // the next frame, when the step the first was making has landed, so it isn't added on.
    const frame = requestAnimationFrame(() => {
      // That first scroll aims where the score was before the page changed. Where the score
      // is already in place the one below moves nothing, so it wouldn't end it.
      window.scrollTo({ top: window.scrollY, behavior: 'instant' });
      bringScoreOnScreen({ scrollRef, stickyBarRef, stickyControlsRef }, 'nearest', 'instant');
    });
    return () => cancelAnimationFrame(frame);
  }, [covered, playing, scrollRef, stickyBarRef, stickyControlsRef]);
}

/**
 * While playback runs, a turn of the device brings the score box on screen
 * again (13.29): the turn lays the whole page out anew, and the box, with the
 * count-in number or the beat cursor in it, was left below a window that is
 * now half as tall. Twice for a turn, as `createTurnWatch` says: once the
 * stylesheet has laid the page out (the frame of the resize, after every
 * `resize` listener, so the room `useStaysOnScreen` drops at a turn is gone),
 * and once more when alphaTab has drawn the score for the new width. At
 * once, not animated: the bar is being played now. Nothing else brings it
 * back, so a window the user scrolled away from the score stays theirs.
 */
function useScoreOnScreenAfterTurn(
  player: PlayerService | null,
  refs: JamModeRefs,
  running: boolean,
): void {
  const { scrollRef, stickyBarRef, stickyControlsRef } = refs;
  useEffect(() => {
    if (!player || !running) return;
    const bring = () =>
      bringScoreOnScreen({ scrollRef, stickyBarRef, stickyControlsRef }, 'nearest', 'instant');
    const turns = createTurnWatch(window.innerWidth);
    let frame: number | null = null;
    const onResize = () => {
      if (!turns.resized(window.innerWidth, performance.now())) return;
      if (frame !== null) cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() => {
        frame = null;
        bring();
      });
    };
    const offRendered = player.on('rendered', () => {
      if (turns.rendered(performance.now())) bring();
    });
    window.addEventListener('resize', onResize);
    return () => {
      if (frame !== null) cancelAnimationFrame(frame);
      offRendered();
      window.removeEventListener('resize', onResize);
    };
  }, [player, running, scrollRef, stickyBarRef, stickyControlsRef]);
}

/** Scrolls the window so the score box is in it, clear of the bars that stick at its top. */
function bringScoreOnScreen(
  { scrollRef, stickyBarRef, stickyControlsRef }: JamModeRefs,
  block: 'start' | 'nearest',
  behavior: 'smooth' | 'instant',
): void {
  const box = scrollRef.current;
  if (!box) return;
  // Measured, not a fixed class: the bar's height depends on wrapping and the safe area.
  // The controls fold in the same render that starts playback, so by now they are the strip.
  const barHeight =
    (stickyBarRef.current?.getBoundingClientRect().height ?? 0) +
    stickyHeight(stickyControlsRef?.current ?? null);
  box.style.scrollMarginTop = `${Math.ceil(barHeight) + GAP_BELOW_STICKY_BAR_PX}px`;
  // jsdom has no scrollIntoView.
  box.scrollIntoView?.({ block, behavior });
}

/** The height an element covers at the top of the window: its own when it sticks, else none. */
function stickyHeight(element: HTMLElement | null): number {
  if (!element || getComputedStyle(element).position !== 'sticky') return 0;
  return element.getBoundingClientRect().height;
}
