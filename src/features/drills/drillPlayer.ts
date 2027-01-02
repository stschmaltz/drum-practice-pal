/**
 * How a drill's screen sets its player up (Unit 33). Pure. The player is the
 * song screens' (`usePlayer`) over the drill's own score, written at
 * `DRILL_SCORE_BPM`, the tempo the click score is written at too, so a BPM is
 * the same speed ratio here as on the Free practice page (`ratioOfBpm`).
 */
import { ratioOfBpm } from '@/features/freePractice/freeTempo';
import type { PlayerOptions } from '@/features/player/playerOptions';
import type { PlayerError, PlayerSnapshot } from '@/features/player/PlayerService';

/** A drill's file has one track, the written part. "Hear it" is its mute. */
export const DRILL_TRACK_INDEX = 0;

/**
 * The player's starting options: the account's metronome volume and sounds and
 * its count-in, at the drill's BPM. The click is always on (off would be
 * silence that counts as practice) and the written part is silent: the drummer
 * plays it. The count-in is for a start only, whatever the account says: a
 * drill goes round every few bars, and a count before each round would be more
 * counting than playing.
 */
export function drillPlayerOptions(options: PlayerOptions, bpm: number): PlayerOptions {
  return {
    ...options,
    speedRatio: ratioOfBpm(bpm),
    metronomeOn: true,
    countInMode: 'start',
    drumsMuted: true,
  };
}

/**
 * Nothing sounds: the click is at volume 0, the written part isn't heard and no
 * band is. That time isn't practice. A band counts by itself, as on the Free
 * practice page (`practiceIsSilent`): with its drums off its bass and keys play.
 */
export function isDrillSilent({
  metronomeVolume,
  drumsMuted,
  backing,
  backingVolume,
}: Pick<PlayerSnapshot, 'metronomeVolume' | 'drumsMuted' | 'backing' | 'backingVolume'>): boolean {
  const bandHeard = backing !== null && backingVolume > 0;
  return metronomeVolume <= 0 && drumsMuted && !bandHeard;
}

/** The player's failures in this screen's words: there is no song here to upload again. */
export const DRILL_PLAYER_ERROR_MESSAGES: Record<PlayerError, string> = {
  score: "The drill couldn't be opened. Reload the page to try again.",
  engine: "The drill couldn't be opened. Check your connection and reload the page.",
  soundFont:
    "The drill's sounds couldn't be loaded. They load by themselves when you're back online, or reload the page.",
};
