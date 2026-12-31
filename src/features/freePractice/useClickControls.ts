import { useCallback, useLayoutEffect, useRef, useState } from 'react';
import { canChangeOptions, canPlay } from '@/features/player/controlGates';
import { isRunning, type PlayerService } from '@/features/player/PlayerService';
import { NOTHING_SAID, saying } from '@/lib/announcement';
import { BPM_STEP, nudgeBpm } from './freeTempo';
import { tappedBpm, withTap } from './tapTempo';
import { useFreePracticeShortcuts } from './useFreePracticeShortcuts';
import { useIdleStop } from './useIdleStop';

/**
 * What a screen that plays to the click does with its presses: Play/Pause,
 * the tempo's keys, Tap, and the idle stop that pauses a click left running.
 * The Free practice page's metronome and a drill's screen (Unit 26) are the
 * two; each keeps its own setting and says how it changes.
 */
export function useClickControls({
  player,
  bpm,
  changeBpm,
  onStart,
}: {
  player: PlayerService | null;
  /** The BPM on show. */
  bpm: number;
  /** The screen's one way to change it, which asks its gate itself. Two calls before a render add up. */
  changeBpm: (next: (bpm: number) => number) => void;
  /** Just before the player is told to play: the screen settles on the setting on show. */
  onStart: () => void;
}) {
  const [idlePaused, setIdlePaused] = useState(false);
  const onIdle = useCallback(() => {
    player?.stop();
    setIdlePaused(true);
  }, [player]);
  const { countsUntil } = useIdleStop(player, onIdle);

  /**
   * Play/Pause, for the button and Space. Pausing stops the click and goes
   * back to the start of its bars, so the next Play begins on beat one. Called
   * straight from the press with nothing awaited: iOS starts audio only there.
   */
  const togglePlay = () => {
    if (!player) return;
    const now = player.getSnapshot();
    if (!canPlay(player, now)) return;
    if (isRunning(now.status)) {
      player.stop();
      return;
    }
    onStart();
    setIdlePaused(false);
    player.play();
  };

  // The BPM on show, kept ahead of the render for the keys: a held arrow steps from the last step.
  const shownBpm = useRef(bpm);
  useLayoutEffect(() => {
    shownBpm.current = bpm;
  });
  // A key's change is said: focus is rarely on the stepper when an arrow is pressed.
  const [announcement, setAnnouncement] = useState(NOTHING_SAID);
  const stepTempo = (direction: 1 | -1) => {
    if (!player || !canChangeOptions(player, player.getSnapshot())) return;
    const next = nudgeBpm(shownBpm.current, direction * BPM_STEP);
    if (next === shownBpm.current) return;
    shownBpm.current = next;
    changeBpm(() => next);
    setAnnouncement((last) => saying(last, `${next} BPM`));
  };
  const shortcuts = useFreePracticeShortcuts({ togglePlay, stepTempo });

  const taps = useRef<number[]>([]);
  const tap = () => {
    taps.current = withTap(taps.current, Date.now());
    const tapped = tappedBpm(taps.current);
    if (tapped !== null) changeBpm(() => tapped);
  };

  return {
    togglePlay,
    tap,
    shortcuts,
    /** A key's change of tempo, for the screen's live region. */
    announcement,
    /** The idle stop paused the click, and nothing has started it since. */
    idlePaused,
    /** The moment past which sound no longer counts (`FreePracticeFeed.countsUntil`). */
    countsUntil,
  };
}
