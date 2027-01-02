import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import type { PlayerOptions } from '@/features/player/playerOptions';
import { bpmToRatio } from '@/features/player/speed';
import { usePlayer } from '@/features/player/usePlayer';
import { isValidBarRange } from '@/lib/schema';
import { grooveRange, type PracticeSetting } from './backing';
import { clickScoreBytes } from './clickScoreFile';
import { CLICK_SCORE_DRAWN_BARS, clickRangeOf, freePlayerOptions } from './freePlayer';
import { ratioOfBpm } from './freeTempo';

/** Click and band share one score. Changing sections never replaces the player or its clock. */
export function useClickPlayer(
  initialOptions: PlayerOptions,
  { bpm, meter, groove }: PracticeSetting,
) {
  const [startOptions] = useState(() => freePlayerOptions(initialOptions, bpm));
  const view = usePlayer({
    fileBytes: clickScoreBytes(),
    drumTrackIndex: 0,
    backingGuide: true,
    initialOptions: startOptions,
    initialVisibleBars: CLICK_SCORE_DRAWN_BARS,
    readAlong: !groove,
  });
  const { player } = view;
  const bandOptions = useRef(initialOptions);

  useEffect(() => {
    player?.setLooping(true);
  }, [player]);

  // Layout effects apply the new range and tempo before a second press can start playback.
  useLayoutEffect(() => {
    player?.setSpeed(groove ? (bpmToRatio(bpm, groove.bpm) ?? 1) : ratioOfBpm(bpm));
  }, [player, bpm, groove]);

  const { beatsPerBar, beatUnit } = meter;
  const { barCount } = view.snapshot;
  useLayoutEffect(() => {
    if (!player) return;
    const range = groove ? grooveRange(groove) : clickRangeOf({ beatsPerBar, beatUnit });
    if (!range || (barCount !== null && !isValidBarRange(range.startBar, range.endBar, barCount)))
      return;
    const before = player.getSnapshot();
    const wasBand =
      before.visibleBars && before.visibleBars.startBar !== CLICK_SCORE_DRAWN_BARS.startBar;
    const recount = before.status === 'countingIn';
    player.setRange(range);
    player.setVisibleBars(groove ? range : CLICK_SCORE_DRAWN_BARS);
    if (groove) {
      // A new backing starts muted. A late bar count must keep a mix chosen while loading.
      if (before.visibleBars?.startBar !== range.startBar) player.setDrumsMuted(true);
      if (!wasBand) {
        player.setMetronomeOn(bandOptions.current.metronomeOn);
        player.setCountInBars(bandOptions.current.countInBars);
      }
    } else if (wasBand) {
      bandOptions.current = before;
      player.setMetronomeOn(true);
      player.setCountInBars(0);
    }
    // setRange cancels a count-in. A live switch needs a new downbeat in the new meter.
    if (recount) {
      player.seekToBar(range.startBar);
      player.play();
    }
  }, [player, beatsPerBar, beatUnit, groove, barCount]);

  return view;
}
