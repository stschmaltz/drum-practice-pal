/**
 * What a player screen is practising at one moment, as the session tracker
 * takes it in (Unit 21). Pure: usePracticeTracker reads the page and calls it
 * at every change, so the choice between a loop, the tab's whole song and a
 * recording is made in one place, with its tests.
 */
import type { PlayerStatus } from '@/features/player/PlayerService';
import { clampSpeedRatio } from '@/features/player/speed';
import {
  loopTarget,
  recordingPhase,
  trackerPhase,
  wholeSongTarget,
  type PracticeTarget,
  type TrackerPhase,
} from './sessionTracker';

/** A YouTube recording playing in the app: the Original or the Drumless. */
export interface RecordingPlayback {
  source: 'original' | 'drumless';
  /** The video's own state (`RecordingPlayer`), so an advert before it starts doesn't count. */
  playing: boolean;
  /** Stalled to load more, meaning to play on: a gap in the session, not its end (`recordingPhase`). */
  buffering: boolean;
  /** The video's rate, which is its speed: 1 is as recorded. */
  rate: number;
}

/**
 * The play screen's whole song (`/songs/:id/play`): with no loop set it is
 * what is practised. Not passed on a loop's practice screen, where "Show
 * whole song" is still the loop's time (Unit 16).
 */
export interface WholeSong {
  songId: string;
  /** The recording on show (the source switch on Original or Drumless), or null on the tab. */
  recording: RecordingPlayback | null;
}

export interface TrackerFeedInput {
  /** The loop set on the tab's player, or null. */
  loopId: string | null;
  /** The tab's player. */
  status: PlayerStatus;
  /** The tab's speed. */
  speedRatio: number;
  wholeSong: WholeSong | null;
  pageHidden: boolean;
}

export interface TrackerFeed {
  target: PracticeTarget | null;
  phase: TrackerPhase;
  speedRatio: number;
}

/**
 * What a screen is practising:
 * - A recording on show is practice of that source. The tab sits silent
 *   under it and never counts at the same time, a loop left set up on it
 *   included.
 * - Otherwise a loop set on the tab is practice of the loop.
 * - Otherwise, on the play screen, the tab is practice of the whole song.
 * One rule for the tracker (`trackerFeed`) and for what the screen names the
 * sitting it sums up (`useSittingRecorder`).
 */
export function practiceTargetOf(
  loopId: string | null,
  wholeSong: WholeSong | null,
): PracticeTarget | null {
  if (wholeSong?.recording) return wholeSongTarget(wholeSong.songId, wholeSong.recording.source);
  if (loopId !== null) return loopTarget(loopId);
  return wholeSong === null ? null : wholeSongTarget(wholeSong.songId, 'tab');
}

/**
 * The target (`practiceTargetOf`), whether it sounds and at what speed. A
 * recording is timed from the video alone (`recordingPhase`: a hidden page
 * doesn't stop it), at its rate; the tab and loops keep the hidden-page rule
 * (`trackerPhase`) and the tab's speed.
 */
export function trackerFeed({
  loopId,
  status,
  speedRatio,
  wholeSong,
  pageHidden,
}: TrackerFeedInput): TrackerFeed {
  const target = practiceTargetOf(loopId, wholeSong);
  const recording = wholeSong?.recording ?? null;
  if (recording !== null) {
    return {
      target,
      phase: recordingPhase(recording.playing, recording.buffering),
      speedRatio: clampSpeedRatio(recording.rate),
    };
  }
  return { target, phase: trackerPhase(status, pageHidden), speedRatio };
}
