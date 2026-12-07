import { useCallback, useEffect, useRef } from 'react';
import { isRunning, type PlayerService } from '@/features/player/PlayerService';
import { freePracticeIdleMs, idleDeadline, isIdleAt, type IdleClock } from './idleStop';

/** A timer only wakes the check up; it asks the clock again at least this often. */
const RECHECK_MS = 60_000;

/**
 * Watches for the click being left running (idleStop.ts has the rule) and
 * calls `onIdle` when its deadline comes: the page pauses it there.
 *
 * - Any tap, key or pedal press on the page starts the wait again. Heard on
 *   the window in the capture phase, so no control can keep a press from it.
 * - When the click starts and stops is heard from the player itself, not from
 *   a render: the clock is right before any effect of that render reads it.
 * - `countsUntil` is the deadline as it stands at the call (null before the
 *   click has ever started). The session tracker counts nothing after it, so
 *   a timer that fires late (a laptop that slept with the click on) ends the
 *   session at the deadline, not hours later. It keeps its identity.
 */
export function useIdleStop(player: PlayerService | null, onIdle: () => void) {
  const clock = useRef<IdleClock>({ soundingSince: null, lastInputAt: null });
  const countsUntil = useCallback(() => idleDeadline(clock.current, freePracticeIdleMs()), []);

  const latestOnIdle = useRef(onIdle);
  useEffect(() => {
    latestOnIdle.current = onIdle;
  }, [onIdle]);

  useEffect(() => {
    const onInput = () => {
      const now = Date.now();
      // A press once the hour is up takes nothing back (23 Test): on a laptop that slept
      // with the click on, the first press can come before any timer has run, and it
      // would otherwise start a new hour from now and count the night in between.
      if (isIdleAt(now, idleDeadline(clock.current, freePracticeIdleMs()))) return;
      clock.current = { ...clock.current, lastInputAt: now };
    };
    window.addEventListener('pointerdown', onInput, true);
    window.addEventListener('keydown', onInput, true);
    return () => {
      window.removeEventListener('pointerdown', onInput, true);
      window.removeEventListener('keydown', onInput, true);
    };
  }, []);

  useEffect(() => {
    if (!player) return;
    let wasSounding = false;
    let timer: ReturnType<typeof setTimeout> | undefined;

    const check = () => {
      clearTimeout(timer);
      timer = undefined;
      // Stopped since the timer was set (a late timer after a pause): nothing to stop.
      if (!isRunning(player.getSnapshot().status)) return;
      const deadline = countsUntil();
      if (deadline === null) return;
      const now = Date.now();
      if (isIdleAt(now, deadline)) {
        latestOnIdle.current();
        return;
      }
      // Re-checked against the clock: a press meanwhile has moved the deadline on.
      timer = setTimeout(check, Math.min(deadline - now, RECHECK_MS));
    };

    const onPlayerChange = () => {
      const sounding = isRunning(player.getSnapshot().status);
      if (sounding && !wasSounding) {
        // Kept after the stop too, until the next start: the tracker hears of a stop a
        // render later, and its limit must still be this run's.
        clock.current = { ...clock.current, soundingSince: Date.now() };
        check();
      }
      if (!sounding && wasSounding) {
        clearTimeout(timer);
        timer = undefined;
      }
      wasSounding = sounding;
    };
    onPlayerChange();
    const stopListening = player.subscribe(onPlayerChange);
    // A page that was frozen or asleep has timers that are late: ask as it comes back.
    const onVisibilityChange = () => check();
    document.addEventListener('visibilitychange', onVisibilityChange);
    window.addEventListener('pageshow', onVisibilityChange);
    return () => {
      stopListening();
      clearTimeout(timer);
      document.removeEventListener('visibilitychange', onVisibilityChange);
      window.removeEventListener('pageshow', onVisibilityChange);
    };
  }, [player, countsUntil]);

  return { countsUntil };
}
