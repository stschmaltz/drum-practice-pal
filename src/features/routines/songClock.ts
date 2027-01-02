import { createContext, useContext, useLayoutEffect, type ReactNode } from 'react';
import type { Song } from '@/features/library/songForm';
import type { Loop } from '@/features/loops/loopForm';
import type { PlayerService } from '@/features/player/PlayerService';
import type { PracticeTracker } from '@/features/practice/usePracticeTracker';
import type { RecordingPlayer } from '@/features/recordings/recordingPlayer';
import { sameTarget, type PracticeTarget } from '@/features/practice/sessionTracker';
import { usePlannedSong } from './visit';
import { currentSongLabel, practiceFor } from './songStep';

export interface SongClock {
  label: string | null;
  eligibleMs: () => number;
  /** Counts from the press where the tracker banks sound after the fact. `eligibleMs` else. */
  startTimer?: () => number;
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
  material,
  loops,
  tracker,
  player,
  video,
  current,
  available,
  running,
  inJamBar = false,
}: {
  material: Song;
  loops?: readonly Loop[];
  tracker: PracticeTracker;
  player: PlayerService | null;
  video?: RecordingPlayer | null;
  current: PracticeTarget | null;
  available: boolean;
  running: boolean;
  inJamBar?: boolean;
}) {
  const attach = useContext(SongClockContext);
  const song = usePlannedSong();
  const label = song ? currentSongLabel(material, song, loops) : null;
  const onTarget = !!song && sameTarget(practiceFor(song), current);
  const { eligibleMs } = tracker;
  useLayoutEffect(() => {
    if (!song || !attach || !available) return;
    const requested = practiceFor(song);
    attach({
      label,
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
  }, [attach, song, label, eligibleMs, player, video, running, onTarget, available, inJamBar]);
}

/** The same for a drill, whose screen practises nothing else: all the time it counts is the step's. */
export function useDrillClock({
  name,
  tracker,
  player,
  available,
  running,
}: {
  name: string;
  tracker: PracticeTracker;
  player: PlayerService | null;
  available: boolean;
  running: boolean;
}) {
  const attach = useContext(SongClockContext);
  const { eligibleMs, startTimer } = tracker;
  useLayoutEffect(() => {
    if (!attach || !available) return;
    attach({
      label: name,
      eligibleMs: () => eligibleMs(),
      startTimer,
      stop: () => player?.stopForStep(),
      running,
      inJamBar: true,
      onTarget: true,
    });
    return () => attach(null);
  }, [attach, name, eligibleMs, startTimer, player, running, available]);
}
