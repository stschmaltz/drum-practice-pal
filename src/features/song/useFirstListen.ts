import { useLayoutEffect, useRef, useState } from 'react';
import {
  isRunning,
  type PlayerService,
  type PlayerSnapshot,
} from '@/features/player/PlayerService';
import { isBacking, listenGate, replayLeadIn, replayStart } from './firstListen';

function restoreMix(player: PlayerService, prior: PlayerSnapshot) {
  // The kit last: every percussion track shares one synth channel, and the last mute sent to it
  // is the one heard, so another one's "on" would bring back drums the switch says are muted.
  const percussion = prior.tracks.filter((track) => !isBacking(track));
  for (const track of [...percussion.filter((t) => !t.drums), ...percussion.filter((t) => t.drums)])
    player.setTrackMuted(track.index, track.muted);
  player.setDrumsOnly(prior.drumsOnly);
  player.setAllMuted(prior.allMuted);
  player.setSongVolume(prior.songVolume);
}

/** One visit, one engine. The pause, mix and replay changes all run inside the gesture. */
export function useFirstListen(requested: boolean, player: PlayerService | null) {
  const [hidden, setHidden] = useState(requested);
  const [revealedBar, setRevealedBar] = useState<number | null>(null);
  /** The bar a replay leads in to: where Reveal stopped, then the last bar chosen since. */
  const [replayBar, setReplayBar] = useState<number | null>(null);
  const prior = useRef<PlayerSnapshot | null>(null);
  const ended = useRef(false);
  const replayButton = useRef<HTMLButtonElement>(null);

  useLayoutEffect(() => {
    if (!hidden || !player) return;
    const off = player.on('finished', () => {
      ended.current = true;
    });
    return () => {
      off();
      if (prior.current) {
        player.pauseForReveal();
        restoreMix(player, prior.current);
        prior.current = null;
      }
    };
  }, [player, hidden]);

  useLayoutEffect(() => {
    if (revealedBar === null || !player) return;
    replayButton.current?.focus({ preventScroll: true });
    // The expanded mixer above the revealed bar may fill a phone's entire screen.
    replayButton.current?.scrollIntoView?.({ block: 'center' });
    return player.showBar(revealedBar);
  }, [player, revealedBar]);

  // A bar tapped on the score or stepped to with a key is the next one to replay. Playing on
  // isn't a choice, and neither is a loop's own seek, made with its range set.
  useLayoutEffect(() => {
    if (revealedBar === null || !player) return;
    return player.on('barSought', ({ barNumber }) => {
      if (!player.getSnapshot().range) setReplayBar(barNumber);
    });
  }, [player, revealedBar]);

  function prepareMix(expectedGate: 'confirm' | 'ready') {
    if (!player || !hidden) return false;
    const current = player.getSnapshot();
    if (listenGate(current) !== expectedGate) return false;
    prior.current ??= current;
    // The guide and other percussion must already be out before the first sample.
    for (const track of current.tracks) {
      if (!isBacking(track) && !track.muted) player.setTrackMuted(track.index, true);
    }
    if (expectedGate === 'confirm') {
      player.setAllMuted(false);
      player.setDrumsOnly(false);
      if (!current.songVolume) player.setSongVolume(1);
    }
    return true;
  }

  function toggle() {
    if (!player || !hidden) return;
    if (isRunning(player.getSnapshot().status)) player.pause();
    else if (prepareMix('ready')) {
      ended.current = false;
      player.play();
    }
  }

  function reveal() {
    if (!player || !hidden || listenGate(player.getSnapshot()) !== 'ready') return;
    player.pauseForReveal();
    // At a natural ending the cursor can already have returned to bar one.
    const lastPlayed = ended.current ? player.playedBars().at(-1) : undefined;
    const bar = lastPlayed ? lastPlayed.barIndex + 1 : (player.getSnapshot().barNumber ?? 1);
    if (ended.current) player.seekToBar(bar);
    if (prior.current) restoreMix(player, prior.current);
    prior.current = null;
    setRevealedBar(bar);
    setReplayBar(bar);
    setHidden(false);
  }

  function replay() {
    if (!player || replayBar === null) return false;
    const current = player.getSnapshot();
    if (current.status !== 'ready' || current.range) return false;
    if (!player.seekToBar(replayStart(replayBar))) return false;
    // The lead-in was sought, not chosen: the next replay is of the same bar.
    setReplayBar(replayBar);
    // Explicitly requested. Leave every other track's own mute in place.
    player.setDrumsOnly(false);
    player.setDrumsMuted(false);
    player.setAllMuted(false);
    if (!current.songVolume) player.setSongVolume(1);
    player.play();
    return true;
  }

  return {
    hidden,
    /** Where a replay would start, in words; null until Reveal. */
    leadIn: replayBar === null ? null : replayLeadIn(replayBar),
    replayButton,
    replay,
    toggle,
    reveal,
    accept: () => prepareMix('confirm'),
  };
}
