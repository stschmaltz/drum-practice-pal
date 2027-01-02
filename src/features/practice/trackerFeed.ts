/**
 * What a player screen is practising at one moment, as the session tracker
 * takes it in (Unit 21). Pure: usePracticeTracker reads the page and calls it
 * at every change, so the choice between a loop, the tab's whole song, a
 * recording and free practice (Unit 23) is made in one place, with its tests.
 */
import type { PlayerStatus } from '@/features/player/PlayerService';
import { clampSpeedRatio } from '@/features/player/speed';
import {
  freePhase,
  freeTarget,
  loopTarget,
  recordingPhase,
  trackerPhase,
  wholeSongTarget,
  type ClickSetting,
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

/**
 * The Free practice page (Unit 23): the metronome with no song; or a drill's
 * screen (Unit 33). Passed only there; their players have no loop and no song,
 * so it is all they practise.
 */
export interface FreePractice {
  practiceId?: string | null;
  naming?: boolean;
  /** What the click is set to now: it is logged with the session, as a loop's speed is. */
  click: ClickSetting;
  groove?: string | null;
  /** Nothing on the screen sounds (the metronome, any backing, a drill's written part): uncounted. */
  silent?: boolean;
  /** The drill on the screen; null or left out for the metronome alone. */
  drill?: string | null;
}

export interface TrackerFeedInput {
  /** The loop set on the tab's player, or null. */
  loopId: string | null;
  /** The tab's player (on the Free practice page, the click's). */
  status: PlayerStatus;
  /** The tab's speed. */
  speedRatio: number;
  wholeSong: WholeSong | null;
  /** Absent on every screen but the Free practice page. */
  free?: FreePractice | null;
  pageHidden: boolean;
}

/**
 * The tracker's input but for the time (`TrackerInput`): usePracticeTracker
 * hands it on whole, so a field the tracker should see is added to both.
 */
export interface TrackerFeed {
  target: PracticeTarget | null;
  phase: TrackerPhase;
  speedRatio: number;
  /** Free practice only: the click the time is banked under (`TrackerInput.click`). */
  click?: ClickSetting;
  groove?: string;
  /** Free practice only: its time counts only between the player's proofs of sound (`TrackerInput.needsProof`). */
  needsProof?: boolean;
  naming?: boolean;
}

/**
 * What a screen is practising:
 * - On the Free practice page, free practice: it has no song to be anything else.
 *   On a drill's screen, free practice of that drill.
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
  free: FreePractice | null = null,
): PracticeTarget | null {
  if (free !== null) return freeTarget(free.practiceId, free.drill);
  if (wholeSong?.recording) return wholeSongTarget(wholeSong.songId, wholeSong.recording.source);
  if (loopId !== null) return loopTarget(loopId);
  return wholeSong === null ? null : wholeSongTarget(wholeSong.songId, 'tab');
}

/**
 * The target (`practiceTargetOf`), whether it sounds and at what speed. A
 * recording is timed from the video alone (`recordingPhase`: a hidden page
 * doesn't stop it), at its rate; the tab and loops keep the hidden-page rule
 * (`trackerPhase`) and the tab's speed. Free practice is timed from its
 * player alone, hidden page or not (`freePhase`), under its click's setting,
 * and because it counts unseen it needs proof that the click sounds
 * (`proveSounding`): a machine that sleeps leaves the player saying it plays.
 */
export function trackerFeed({
  loopId,
  status,
  speedRatio,
  wholeSong,
  free = null,
  pageHidden,
}: TrackerFeedInput): TrackerFeed {
  const target = practiceTargetOf(loopId, wholeSong, free);
  if (free !== null) {
    return {
      target,
      phase: freePhase(status, free.silent),
      speedRatio,
      click: free.click,
      ...(free.groove ? { groove: free.groove } : {}),
      needsProof: true,
      ...(free.naming ? { naming: true } : {}),
    };
  }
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
