/**
 * Free practice's tempo (Unit 23), as pure sums. The page shows and stores a
 * BPM: clicks a minute, a click being one beat of the meter. The player takes
 * a speed ratio over the click score's own tempo (`CLICK_SCORE_BPM`, 120 in
 * every meter: clickScore.ts), so a BPM is a ratio and a change of it is live.
 *
 * The bounds are the database's (`FREE_BPM_MIN`, `FREE_BPM_MAX`), which are
 * the speed ratio's bounds times 120: every BPM the page can show is one the
 * player can play and the table can take.
 */
import { bpmToRatio } from '@/features/player/speed';
import { FREE_BPM_MAX, FREE_BPM_MIN } from '@/lib/schema';
import { CLICK_SCORE_BPM } from './clickScore';

/** The page's first BPM, before any session says otherwise. */
export const DEFAULT_FREE_BPM = 120;

/** The big steps either side of the BPM, and what the up and down keys move it by. */
export const BPM_STEP = 5;
/** The small steps beside it. */
export const BPM_FINE_STEP = 1;

/** A whole BPM inside the bounds: the nearest to `bpm`, or the default for no number at all. */
export function clampBpm(bpm: number): number {
  if (!Number.isFinite(bpm)) return DEFAULT_FREE_BPM;
  return Math.min(FREE_BPM_MAX, Math.max(FREE_BPM_MIN, Math.round(bpm)));
}

/**
 * The speed ratio that plays the click at `bpm`. Exact for every whole BPM in
 * the bounds: the ratio times the click score's tempo rounds back to it. One
 * way only, on purpose: a BPM is what the user set, kept and logged as that
 * number, and is never worked back out of a ratio.
 */
export function ratioOfBpm(bpm: number): number {
  return bpmToRatio(clampBpm(bpm), CLICK_SCORE_BPM) ?? 1;
}

/** `bpm` moved by `delta`, kept inside the bounds: a step at an end does nothing. */
export function nudgeBpm(bpm: number, delta: number): number {
  return clampBpm(bpm + delta);
}

/**
 * A typed BPM ("96", " 132.4 ", "96 bpm") as a whole BPM inside the bounds,
 * or null when it isn't a positive number. Out of bounds it goes to the
 * nearest end, as the steps and a loop's typed BPM do.
 */
export function parseBpm(text: string): number | null {
  const trimmed = text
    .trim()
    .replace(/\s*bpm$/i, '')
    .trim();
  if (trimmed === '') return null;
  const value = Number(trimmed);
  return Number.isFinite(value) && value > 0 ? clampBpm(value) : null;
}
