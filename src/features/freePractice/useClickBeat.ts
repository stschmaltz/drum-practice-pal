import { useEffect, useState } from 'react';
import type { PlayerService } from '@/features/player/PlayerService';
import { beatAtTick } from './clickBeat';

/**
 * The beat of the bar the click is on, 1-based, while it sounds; null while it
 * doesn't. From the player's own position, so it is the beat being heard, and
 * it re-renders only when the beat changes, not at every position.
 *
 * Only a position reported for samples played is a beat. The synth also
 * reports where it moved to (a change of tempo, a new range: `seek`), sound
 * or no sound, and with the sound refused that move stood on show as beat one
 * (23 QA round 2, issue 7).
 */
export function useClickBeat(
  player: PlayerService | null,
  sounding: boolean,
  beatsPerBar: number,
): number | null {
  const [beat, setBeat] = useState<number | null>(null);

  useEffect(() => {
    if (!player || !sounding) return;
    const stopListening = player.on('position', ({ tick, seek }) => {
      if (seek) return;
      // Setting the beat it already shows renders nothing.
      setBeat(beatAtTick(player.playedBars(), tick, beatsPerBar));
    });
    return () => {
      stopListening();
      // The next run starts with no beat marked, not with the one this run ended on.
      setBeat(null);
    };
  }, [player, sounding, beatsPerBar]);

  return sounding ? beat : null;
}
