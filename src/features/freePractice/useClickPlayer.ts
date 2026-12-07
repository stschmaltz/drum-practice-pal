import { useEffect, useState } from 'react';
import type { PlayerOptions } from '@/features/player/playerOptions';
import { usePlayer } from '@/features/player/usePlayer';
import { isValidBarRange } from '@/lib/schema';
import { clickScoreBytes } from './clickScoreFile';
import { CLICK_SCORE_DRAWN_BARS, clickRangeOf, freePlayerOptions } from './freePlayer';
import type { FreeSetting } from './freeSetting';
import { ratioOfBpm } from './freeTempo';

/**
 * The Free practice page's player (Unit 23): the song screens' (`usePlayer`)
 * over the click score, kept on the page's setting. The BPM is the player's
 * speed and the meter its range (the meter's section of the score, looping),
 * so a change of either is live and never stops the click.
 *
 * Render `scrollRef` and `scoreRef` on the first render, as for any player:
 * the score is never shown, but alphaTab needs its element (`HiddenScore`).
 */
export function useClickPlayer(initialOptions: PlayerOptions, { bpm, meter }: FreeSetting) {
  // Read once by usePlayer; the effects below keep the player on the page's setting after that.
  const [startOptions] = useState(() => freePlayerOptions(initialOptions, bpm));
  const view = usePlayer({
    fileBytes: clickScoreBytes(),
    drumTrackIndex: null,
    initialOptions: startOptions,
    initialVisibleBars: CLICK_SCORE_DRAWN_BARS,
    // Nobody reads the score: nothing scrolls it to its cursor.
    readAlong: true,
  });
  const { player } = view;

  useEffect(() => {
    player?.setLooping(true);
  }, [player]);
  useEffect(() => {
    player?.setSpeed(ratioOfBpm(bpm));
  }, [player, bpm]);
  const { beatsPerBar, beatUnit } = meter;
  const { barCount } = view.snapshot;
  useEffect(() => {
    if (!player) return;
    const range = clickRangeOf({ beatsPerBar, beatUnit });
    if (!range) return;
    // Kept by the player until the score's bars are in; once they are, only a range it has.
    if (barCount !== null && !isValidBarRange(range.startBar, range.endBar, barCount)) return;
    // Live: alphaTab carries on from the new range's first bar, so a change of meter never stops the click.
    player.setRange(range);
  }, [player, beatsPerBar, beatUnit, barCount]);

  return view;
}
