import { useCallback, useLayoutEffect, useRef, useState } from 'react';
import { canChangeOptions, canPlay } from '@/features/player/controlGates';
import { isRunning, type PlayerService } from '@/features/player/PlayerService';
import { NOTHING_SAID, saying } from '@/lib/announcement';
import { BPM_STEP, clampBpm } from './freeTempo';
import { tappedBpm, withTap } from './tapTempo';
import { useFreePracticeShortcuts } from './useFreePracticeShortcuts';
import { useIdleStop } from './useIdleStop';

/**
 * The idle stop's pause, and whether to say so. Apart from the presses, because
 * the tracker needs `countsUntil` before a screen knows what its presses may do.
 */
export function useIdlePause(player: PlayerService | null) {
  const [idlePaused, setIdlePaused] = useState(false);
  const onIdle = useCallback(() => {
    player?.stop();
    setIdlePaused(true);
  }, [player]);
  const { countsUntil } = useIdleStop(player, onIdle);
  const clearIdlePause = useCallback(() => setIdlePaused(false), []);
  return {
    /** The idle stop paused the click, and nothing has started it since. */
    idlePaused,
    clearIdlePause,
    /** The moment past which sound no longer counts (`FreePracticeFeed.countsUntil`). */
    countsUntil,
  };
}

/**
 * What a screen that plays to the click does with its presses: Play/Pause,
 * the tempo's keys, M with a band, and Tap.
 * The Free practice page's metronome and a drill's screen (Unit 33) are the
 * two; each keeps its own setting and says how it changes.
 */
export function useClickControls({
  player,
  bpm,
  changeBpm,
  onStart,
  limit = clampBpm,
  blocked = false,
  keysOff = false,
  withBand = false,
}: {
  player: PlayerService | null;
  /** The BPM on show. */
  bpm: number;
  /** The screen's one way to change it, which asks its gate itself. Two calls before a render add up. */
  changeBpm: (next: (bpm: number) => number) => void;
  /** Just before the player is told to play: the screen settles on the setting on show. */
  onStart: () => void;
  /** The BPMs the screen can play at, when a backing allows fewer. */
  limit?: (bpm: number) => number;
  /** Nothing is ready to play, so no press does anything (a routine's step). */
  blocked?: boolean;
  /** The screen shows something else over its controls: the keys are the browser's. */
  keysOff?: boolean;
  /** A band plays, so the click can go off: M. */
  withBand?: boolean;
}) {
  /**
   * Play/Pause, for the button and Space. Pausing stops the click and goes
   * back to the start of its bars, so the next Play begins on beat one. Called
   * straight from the press with nothing awaited: iOS starts audio only there.
   */
  const togglePlay = () => {
    if (!player || blocked) return;
    const now = player.getSnapshot();
    if (!canPlay(player, now)) return;
    if (isRunning(now.status)) {
      player.stop();
      return;
    }
    onStart();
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
    if (blocked || !player || !canChangeOptions(player, player.getSnapshot())) return;
    const next = limit(shownBpm.current + direction * BPM_STEP);
    if (next === shownBpm.current) return;
    shownBpm.current = next;
    changeBpm(() => next);
    setAnnouncement((last) => saying(last, `${next} BPM`));
  };
  const toggleMetronome = () => {
    if (blocked || !player || !canChangeOptions(player, player.getSnapshot())) return;
    const on = !player.getSnapshot().metronomeOn;
    player.setMetronomeOn(on);
    setAnnouncement((last) => saying(last, on ? 'Metronome on' : 'Metronome off'));
  };
  const shortcuts = useFreePracticeShortcuts({
    disabled: keysOff,
    togglePlay,
    stepTempo,
    toggleMetronome: withBand ? toggleMetronome : undefined,
  });

  const taps = useRef<number[]>([]);
  const tap = () => {
    taps.current = withTap(taps.current, Date.now());
    const tapped = tappedBpm(taps.current);
    if (tapped !== null) changeBpm(() => tapped);
  };
  /** Another thing to practise: the next tap is the first of its own tempo. */
  const forgetTaps = () => {
    taps.current = [];
  };

  return {
    togglePlay,
    tap,
    forgetTaps,
    shortcuts,
    /** What a key changed, for the screen's live region. */
    announcement,
  };
}
