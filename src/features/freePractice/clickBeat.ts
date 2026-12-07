/**
 * Which beat of the bar the click is on (Unit 23), from the player's position.
 * Pure: the beat display asks it at every position the player reports.
 */
import { barAtTick, type BarTicks } from '@/features/player/barTicks';

/**
 * The 1-based beat of its bar that `tick` falls in, for a bar of
 * `beatsPerBar` equal beats. Null outside every bar (before the score's
 * ticks are in, or past its end), and for a bar with no length.
 */
export function beatAtTick(
  bars: readonly BarTicks[],
  tick: number,
  beatsPerBar: number,
): number | null {
  const bar = barAtTick(bars, tick);
  if (!bar || beatsPerBar < 1) return null;
  const length = bar.end - bar.start;
  if (length <= 0) return null;
  const beat = Math.floor(((tick - bar.start) * beatsPerBar) / length) + 1;
  // A tick on the bar's last unit can't round past its last beat.
  return Math.min(beatsPerBar, Math.max(1, beat));
}
