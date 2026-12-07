/**
 * How the Free practice page sets its player up (Unit 23). Pure. The page's
 * player is the song screens' (`usePlayer`), over the click score, with the
 * options that have nothing to act on there fixed.
 */
import type { PlayerOptions } from '@/features/player/playerOptions';
import type { BarRange, PlayerError } from '@/features/player/PlayerService';
import { clickSectionOf, type FreeMeter } from './clickScore';
import { ratioOfBpm } from './freeTempo';

/**
 * The player's starting options: the account's metronome volume and sounds,
 * at the page's BPM. The metronome is always on (off would be silence that
 * still counts as practice) and there is no count-in (it would be more of the
 * same click); neither has a control here.
 */
export function freePlayerOptions(options: PlayerOptions, bpm: number): PlayerOptions {
  return {
    ...options,
    speedRatio: ratioOfBpm(bpm),
    metronomeOn: true,
    countInBars: 0,
    drumsMuted: false,
  };
}

/** The bars the player loops for a meter: its section of the click score. Null for a meter the score lacks. */
export function clickRangeOf(meter: FreeMeter): BarRange | null {
  const section = clickSectionOf(meter);
  return section && { startBar: section.startBar, endBar: section.endBar };
}

/**
 * All the hidden score ever draws: its first bar. The score is never shown,
 * so laying out its hundreds of bars of rests would be work for nothing; every
 * bar still plays.
 */
export const CLICK_SCORE_DRAWN_BARS: BarRange = { startBar: 1, endBar: 1 };

/** The player's failures in this page's words: there is no song here to reload or upload again. */
export const FREE_PLAYER_ERROR_MESSAGES: Record<PlayerError, string> = {
  score: "The metronome couldn't start. Reload the page to try again.",
  engine: "The metronome couldn't start. Check your connection and reload the page.",
  soundFont:
    "The metronome's sounds couldn't be loaded. They load by themselves when you're back online, or reload the page.",
};
