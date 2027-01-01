import {
  backingSetting,
  clickSetting,
  grooveFor,
  hasClick,
  type PracticeSetting,
} from '@/features/freePractice/backing';
import type { FreeMeter } from '@/features/freePractice/clickScore';
import type { FreeSession } from '@/features/practice/freeSessions';

export interface RoutineStep {
  /** Identifies this occurrence, even when several steps share their target. */
  id: string;
  practiceId: string | null;
  label: string;
  grooveKey: string | null;
  meter: FreeMeter;
  suggestedBpm: number | null;
  minutes: number | null;
  cue: string;
}

export interface PreparedStep {
  setting: PracticeSetting;
  source: string;
}

/** Resolve against today's playback when entering. Never write the result back into the plan. */
export function resolveStep(
  step: RoutineStep,
  rows: readonly FreeSession[],
  current: PracticeSetting,
  ready: boolean,
): PreparedStep | null {
  const history = step.practiceId ? rows.filter((row) => row.practice_id === step.practiceId) : [];
  if (step.grooveKey !== null) {
    const groove = grooveFor(step.grooveKey);
    if (!ready || !groove) return null;
    return {
      setting: {
        ...backingSetting(groove, history),
        previousClick: current.groove ? current.previousClick : current,
      },
      source: history.some((row) => row.groove === step.grooveKey)
        ? 'Last backing'
        : 'Backing tempo',
    };
  }
  const recalled = history.some(hasClick);
  const currentClick = current.groove ? (current.previousClick ?? clickSetting(history)) : current;
  const bpm = recalled ? clickSetting(history).bpm : (step.suggestedBpm ?? currentClick.bpm);
  const source = recalled
    ? 'Last click'
    : step.suggestedBpm !== null
      ? 'Suggested'
      : current.groove && !current.previousClick
        ? 'Default click'
        : 'Current click';
  return { setting: { bpm, meter: step.meter }, source };
}

export function timerLabel(minutes: number | null, elapsedMs: number): string {
  if (minutes === null) return 'Untimed';
  const seconds = Math.ceil((minutes * 60_000 - Math.max(elapsedMs, 0)) / 1000);
  if (seconds <= 0) return 'Time up';
  return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`;
}
