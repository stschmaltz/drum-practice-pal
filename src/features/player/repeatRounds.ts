/**
 * An exercise's few bars played round and round (a drill, Unit 33). alphaTab's
 * own looping has a seam: it waits until every sample of the last bar has been
 * played before it makes any of the first again, so the click after it comes
 * late (some 20 ms on an idle laptop, more on a slow phone). In a song's loop
 * that is once every few bars; on a one-bar drill it would be the first beat
 * of every bar. So the bars are put in a repeat of many rounds before the MIDI
 * is made, and the synth plays them as one long score: every round follows the
 * last with nothing between, and the seam comes once in some 480 clicks, as on
 * the metronome page. The notation is still drawn once, between repeat signs,
 * and the cursor goes back to its start by itself.
 */
import type { model } from '@coderline/alphatab';

/** About how many clicks go by before alphaTab loops back to the first round. */
export const ROUNDS_MIN_BEATS = 480;

/** How often `beats` go round before the seam: at least once, however long they are. */
export function roundsFor(beats: number): number {
  return beats > 0 ? Math.max(1, Math.ceil(ROUNDS_MIN_BEATS / beats)) : 1;
}

/** Puts every bar of the score in one repeat. A score with repeats of its own is left as it is. */
export function repeatRounds(score: model.Score): void {
  const bars = score.masterBars;
  const first = bars[0];
  const last = bars.at(-1);
  if (!first || !last || bars.some((bar) => bar.isRepeatStart || bar.isRepeatEnd)) return;
  const beats = bars.reduce((sum, bar) => sum + bar.timeSignatureNumerator, 0);
  first.isRepeatStart = true;
  last.repeatCount = roundsFor(beats);
  score.rebuildRepeatGroups();
}
