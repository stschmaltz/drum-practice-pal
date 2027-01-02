import { useEffect, useLayoutEffect, useState } from 'react';
import type { Groove } from '@/features/freePractice/grooves/catalogue';
import { ratioOfBpm } from '@/features/freePractice/freeTempo';
import type { PlayerOptions } from '@/features/player/playerOptions';
import { usePlayer } from '@/features/player/usePlayer';
import { DRILL_TRACK_INDEX, drillPlayerOptions } from './drillPlayer';

/**
 * A drill's player: its whole score, round and round, kept on the screen's
 * BPM (the player's speed, so a change never stops it), with the backing chosen
 * in the same MIDI, so drill, click and band have one clock. Render `scrollRef` and
 * `scoreRef` on the first render, as for any player.
 */
export function useDrillPlayer(
  fileBytes: Uint8Array,
  initialOptions: PlayerOptions,
  bpm: number,
  band: { groove?: Groove; drums: boolean; volume: number },
) {
  const { groove, drums, volume } = band;
  // Read once by usePlayer; the effect below keeps the player on the screen's BPM after that.
  const [startOptions] = useState(() => drillPlayerOptions(initialOptions, bpm));
  const view = usePlayer({
    fileBytes,
    drumTrackIndex: DRILL_TRACK_INDEX,
    initialOptions: startOptions,
    exercise: true,
    initialBacking: { backing: groove ?? null, drums, volume },
  });
  const { player } = view;

  useEffect(() => {
    player?.setSpeed(ratioOfBpm(bpm));
  }, [player, bpm]);
  // Layout effects: another band, or its drums off, is in before a next press can start playback.
  useLayoutEffect(() => {
    player?.setBacking(groove ?? null);
  }, [player, groove]);
  useLayoutEffect(() => {
    player?.setBackingDrumsMuted(!drums);
  }, [player, drums]);
  useLayoutEffect(() => {
    player?.setBackingVolume(volume);
  }, [player, volume]);
  useEffect(() => {
    // The whole score, with no range set: a range would play one round of the repeat the
    // engine wrote its bars into (repeatRounds.ts), and leave out a grace note before beat one.
    player?.setLooping(true);
  }, [player]);

  return view;
}
