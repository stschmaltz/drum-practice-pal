import {
  backingSetting,
  grooveFor,
  hasClick,
  type PracticeSetting,
} from '@/features/freePractice/backing';
import type { FreeMeter } from '@/features/freePractice/clickScore';
import { recallSetting } from '@/features/freePractice/freePractices';
import { DEFAULT_FREE_SETTING } from '@/features/freePractice/freeSetting';
import type { FreeSession } from '@/features/practice/freeSessions';

import type { SongTarget } from './songStep';

export interface RoutineStep {
  /** Song playback owns its speed. Free settings never apply to a song target. */
  song?: SongTarget;
  /**
   * One of the app's drills, by its key. It has a screen, a tempo and a history of its own, so
   * such a step has no practice, backing or meter. A key the app no longer has is still kept.
   */
  drillKey?: string;
  /** A deleted reference is not an unnamed click. Keep its intent for repair. */
  unavailable?: SongTarget['kind'] | 'click' | 'groove';
  /** Identifies this occurrence, even when several steps share their target. */
  id: string;
  practiceId: string | null;
  label: string;
  /** The label was typed for this step: it no longer follows its practice's or song's name. */
  ownLabel?: true;
  grooveKey: string | null;
  meter: FreeMeter;
  /** The disabled suggestion must survive closing the draft while on a backing. */
  capturedBpm?: number;
  suggestedBpm: number | null;
  minutes: number | null;
  cue: string;
}

export interface PreparedStep {
  setting: PracticeSetting;
  source: string;
}

/** Whether the step is played on a screen of its own. The others share the metronome's page. */
export const hasOwnScreen = (step: Pick<RoutineStep, 'song' | 'drillKey'> | null | undefined) =>
  !!step?.song || !!step?.drillKey;

/** Resolve against today's playback when entering. Never write the result back into the plan. */
export function resolveStep(
  step: RoutineStep,
  rows: readonly FreeSession[],
  current: PracticeSetting,
  ready: boolean,
  currentPracticeId: string | null = null,
): PreparedStep | null {
  if (step.unavailable) return null;
  const history = step.practiceId ? rows.filter((row) => row.practice_id === step.practiceId) : [];
  if (step.grooveKey !== null) {
    const groove = grooveFor(step.grooveKey);
    if (!ready || !groove) return null;
    // A detour through a backing can only carry the same practice's current click.
    const currentClick = current.groove ? current.previousClick : current;
    return {
      setting: {
        ...backingSetting(groove, history),
        previousClick: step.practiceId === currentPracticeId ? currentClick : undefined,
      },
      source: history.some((row) => row.groove === step.grooveKey)
        ? 'Last backing'
        : 'Backing tempo',
    };
  }

  // A step always keeps its own meter, even when the BPM comes from history.
  function click(bpm: number, source: string): PreparedStep {
    return { setting: { bpm, meter: step.meter }, source };
  }

  const lastClick = history.find(hasClick);
  if (lastClick) return click(recallSetting(lastClick).bpm, 'Last click');
  if (step.suggestedBpm !== null) return click(step.suggestedBpm, 'Suggested');

  const currentClick = current.groove ? current.previousClick : current;
  return currentClick
    ? click(currentClick.bpm, 'Current click')
    : click(DEFAULT_FREE_SETTING.bpm, 'Default click');
}

export function timerLabel(minutes: number | null, elapsedMs: number): string {
  if (minutes === null) return 'Untimed';
  const seconds = Math.ceil((minutes * 60_000 - Math.max(elapsedMs, 0)) / 1000);
  if (seconds <= 0) return 'Time up';
  return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`;
}
