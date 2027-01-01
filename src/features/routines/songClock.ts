import { createContext, useContext, useLayoutEffect, type ReactNode } from 'react';
import type { PlayerService } from '@/features/player/PlayerService';
import type { PracticeTracker } from '@/features/practice/usePracticeTracker';
import type { RecordingPlayer } from '@/features/recordings/recordingPlayer';
import { sameTarget, type PracticeTarget } from '@/features/practice/sessionTracker';
import { selectedStep, useRoutineVisit } from './visit';
import { practiceFor } from './songStep';

export interface SongClock {
  eligibleMs: () => number;
  stop: () => void;
  onTarget: boolean;
  inJamBar: boolean;
  running: boolean;
}

/** The whole-tab player measures the sticky bar including this row when it scrolls to the score. */
export const SongStripContext = createContext<ReactNode>(null);

export const SongClockContext = createContext<((clock: SongClock | null) => void) | null>(null);

/** The existing tracker owns both the saved time and the step's elapsed time. */
export function useSongClock({
  tracker,
  player,
  video,
  current,
  available,
  running,
  inJamBar = false,
}: {
  tracker: PracticeTracker;
  player: PlayerService | null;
  video?: RecordingPlayer | null;
  current: PracticeTarget | null;
  available: boolean;
  running: boolean;
  inJamBar?: boolean;
}) {
  const attach = useContext(SongClockContext);
  const song = selectedStep(useRoutineVisit()?.visit ?? null)?.song;
  const onTarget = !!song && sameTarget(practiceFor(song), current);
  const { eligibleMs } = tracker;
  useLayoutEffect(() => {
    if (!song || !attach || !available) return;
    const requested = practiceFor(song);
    attach({
      eligibleMs: () => eligibleMs(requested),
      stop: () => {
        video?.pause();
        player?.stopForStep();
      },
      running,
      inJamBar,
      onTarget,
    });
    return () => attach(null);
  }, [attach, song, eligibleMs, player, video, running, onTarget, available, inJamBar]);
}
