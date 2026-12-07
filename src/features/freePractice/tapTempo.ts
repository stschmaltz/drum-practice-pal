/**
 * Tap tempo (Unit 23): tap along and the BPM follows. Pure, over the whole run
 * of taps: the page keeps the list and gives each tap's time.
 *
 * The BPM is the mean gap between the last few taps. A run is forgotten after
 * `TAP_FORGET_MS` without a tap, so a tap long after the last starts a new
 * run and never reads as one very slow beat. That limit is also the slowest
 * tempo a tap can give: two seconds a beat is 30 BPM, the page's own floor.
 */
import { clampBpm } from './freeTempo';

/** A run of taps ends when this long passes without one. */
export const TAP_FORGET_MS = 2000;

/** How many of the latest taps the mean is taken over: enough to steady it, few enough to follow a change. */
export const TAP_WINDOW = 5;

/**
 * The run of taps with one more at `now` (ms): the taps of the run it carries
 * on, the latest `TAP_WINDOW` of them, or a new run of this one tap when the
 * last was too long ago, or the clock went back.
 */
export function withTap(taps: readonly number[], now: number): number[] {
  const last = taps.at(-1);
  const carriesOn = last !== undefined && now >= last && now - last <= TAP_FORGET_MS;
  return carriesOn ? [...taps, now].slice(-TAP_WINDOW) : [now];
}

/**
 * The BPM a run of taps gives: 60 seconds over the mean gap, as a whole BPM
 * inside the page's bounds. Null until there are two taps, and for taps in
 * the same instant (no gap to measure).
 */
export function tappedBpm(taps: readonly number[]): number | null {
  const first = taps[0];
  const last = taps.at(-1);
  if (first === undefined || last === undefined || taps.length < 2) return null;
  const meanGapMs = (last - first) / (taps.length - 1);
  return meanGapMs > 0 ? clampBpm(60_000 / meanGapMs) : null;
}
