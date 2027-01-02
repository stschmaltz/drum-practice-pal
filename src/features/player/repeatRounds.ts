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

/** After how many of their beats two forms of different lengths both begin again together. */
function sharedBeats(a: number, b: number): number {
  let [larger, smaller] = [a, b];
  while (smaller > 0) [larger, smaller] = [smaller, larger % smaller];
  return (a * b) / larger;
}

/**
 * How often `beats` go round before the seam: at least once, however long they
 * are. With a backing under them (`backingBeats`, the length of its form) the
 * seam falls where the backing's form ends too, or the band would be cut off
 * mid-phrase each time alphaTab loops.
 */
export function roundsFor(beats: number, backingBeats = 0): number {
  if (beats <= 0) return 1;
  const unit = backingBeats > 0 ? sharedBeats(beats, backingBeats) : beats;
  return Math.max(1, Math.ceil(ROUNDS_MIN_BEATS / unit)) * (unit / beats);
}

/**
 * Puts every bar of the score in one repeat. False for a score with repeats of
 * its own, which is left as it is.
 */
export function repeatRounds(score: model.Score, backingBeats = 0): boolean {
  const bars = score.masterBars;
  const first = bars[0];
  if (!first || bars.some((bar) => bar.isRepeatStart || bar.isRepeatEnd)) return false;
  first.isRepeatStart = true;
  setRounds(score, backingBeats);
  score.rebuildRepeatGroups();
  return true;
}

/** How many rounds the repeat is played, for the next MIDI made: another backing is another number. */
export function setRounds(score: model.Score, backingBeats = 0): void {
  const beats = score.masterBars.reduce((sum, bar) => sum + bar.timeSignatureNumerator, 0);
  const last = score.masterBars.at(-1);
  if (last) last.repeatCount = roundsFor(beats, backingBeats);
}
