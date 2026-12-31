import { useEffect, useState } from 'react';
import { ratioOfBpm } from '@/features/freePractice/freeTempo';
import type { PlayerOptions } from '@/features/player/playerOptions';
import { usePlayer } from '@/features/player/usePlayer';
import { DRILL_TRACK_INDEX, drillPlayerOptions } from './drillPlayer';

/**
 * A drill's player: its whole score, round and round, kept on the screen's
 * BPM (the player's speed, so a change never stops it). Render `scrollRef` and
 * `scoreRef` on the first render, as for any player.
 */
export function useDrillPlayer(fileBytes: Uint8Array, initialOptions: PlayerOptions, bpm: number) {
  // Read once by usePlayer; the effect below keeps the player on the screen's BPM after that.
  const [startOptions] = useState(() => drillPlayerOptions(initialOptions, bpm));
  const view = usePlayer({
    fileBytes,
    drumTrackIndex: DRILL_TRACK_INDEX,
    initialOptions: startOptions,
    pageLayout: true,
  });
  const { player } = view;
  const { barCount } = view.snapshot;

  useEffect(() => {
    player?.setSpeed(ratioOfBpm(bpm));
  }, [player, bpm]);
  useEffect(() => {
    if (!player || barCount === null) return;
    // Every bar, so the end of the last runs into the first with nothing between.
    player.setRange({ startBar: 1, endBar: barCount });
    player.setLooping(true);
  }, [player, barCount]);

  return view;
}
