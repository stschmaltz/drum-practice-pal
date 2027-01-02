import { grooveFor } from '@/features/freePractice/backing';
import { DEFAULT_FREE_METER, offeredMeter } from '@/features/freePractice/clickScore';
import { drillOf } from '@/features/drills/catalogue';
import { isRecordingSource } from '@/features/recordings/songLinks';
import { randomUuid } from '@/lib/randomUuid';
import { DRILL_KEY_MAX_LENGTH, DRILL_KEY_PATTERN, FREE_BPM_MAX, FREE_BPM_MIN } from '@/lib/schema';
import { hasOwnScreen, type RoutineStep } from './routine';
import type { RoutinePosition } from './routinePosition';

export const routineKeys = {
  list: (userId: string) => ['routines', userId] as const,
  writes: (userId: string) => ['write-routine', userId] as const,
  days: (userId: string) => ['routine-days', userId] as const,
  /** Days this device has had confirmed, apart from the whole history, which it may never have read. */
  daysSent: (userId: string) => ['routine-days-sent', userId] as const,
  /** Apart from `writes`: a day on its way locks nothing in the library. */
  dayWrites: (userId: string) => ['write-routine-day', userId] as const,
};

export interface RoutineIdentity {
  id: string;
  revision: number;
  name: string;
}
export interface SavedRoutine extends RoutineIdentity {
  steps: readonly RoutineStep[];
}
export interface RoutineWrite extends SavedRoutine {
  writeId: string;
}

export const MAX_ROUTINE_NAME = 120;
export const MAX_CUE = 500;
export const MAX_STEPS = 100;
export const MAX_MINUTES = 180;

/** A drill taken out of the app leaves its key, and the step its label, to be replaced or skipped. */
export const isGoneDrill = ({ drillKey }: Pick<RoutineStep, 'drillKey'>) =>
  !!drillKey && !drillOf(drillKey);

// Removed backings retain their stored key even when all database references are intact.
export function stepUnavailable(step: RoutineStep) {
  return (
    !!step.unavailable ||
    isGoneDrill(step) ||
    (step.grooveKey !== null && !grooveFor(step.grooveKey))
  );
}

export function planSummary(steps: readonly RoutineStep[]) {
  const timed = steps.filter((step) => step.minutes !== null);
  const minutes = timed.reduce((sum, step) => sum + (step.minutes ?? 0), 0);
  const untimed = steps.length - timed.length;
  return [
    steps.length + ' ' + (steps.length === 1 ? 'step' : 'steps'),
    minutes && minutes + ' min',
    untimed && untimed + ' untimed',
  ]
    .filter(Boolean)
    .join(' · ');
}

/** Names and durations may match even when only the final instruction changed. */
export function routineHints(plans: readonly SavedRoutine[]) {
  const groups = new Map<string, SavedRoutine[]>();
  for (const plan of plans) {
    const name = plan.name.toLowerCase();
    const group = groups.get(name) ?? [];
    group.push(plan);
    groups.set(name, group);
  }
  const hints = new Map<string, string>();
  for (const group of groups.values()) {
    if (group.length > 1) addDistinctHints(group, hints);
  }
  return hints;
}

function addDistinctHints(group: SavedRoutine[], hints: Map<string, string>) {
  const counts = new Map<string, number>();
  const candidates = group.map((plan) => ({
    id: plan.id,
    descriptions: plan.steps.map((step, index) => {
      const text = [`Step ${index + 1}`, step.label, step.cue.trim()].filter(Boolean).join(' · ');
      counts.set(text, (counts.get(text) ?? 0) + 1);
      return text;
    }),
  }));

  candidates.forEach(({ id, descriptions }, index) => {
    const unique = descriptions.find((text) => counts.get(text) === 1);
    hints.set(
      id,
      unique ??
        [`Routine ${index + 1} of ${group.length}`, descriptions[0]].filter(Boolean).join(' · '),
    );
  });
}

export function resumeIndex(plan: SavedRoutine, position: RoutinePosition) {
  if (plan.id !== position.routineId || plan.revision !== position.revision) return null;
  const index = plan.steps.findIndex((step) => step.id === position.stepId);
  return index < 0 ? null : index;
}

function inBounds(n: number, min: number, max: number) {
  return Number.isInteger(n) && n >= min && n <= max;
}

export function validatePlan(name: string, steps: readonly RoutineStep[]) {
  if (!name.trim() || name.trim().length > MAX_ROUTINE_NAME)
    return 'Use a routine name of up to 120 characters.';
  if (!inBounds(steps.length, 1, MAX_STEPS)) return 'Choose between 1 and 100 steps.';
  if (new Set(steps.map((step) => step.id)).size !== steps.length)
    return 'Each step needs its own ID.';
  for (const step of steps) {
    if (!step.label.trim() || step.label.length > 1024 || step.cue.length > MAX_CUE)
      return 'Use a label of up to 1,024 characters and instructions of up to 500.';
    if (step.minutes !== null && !inBounds(step.minutes, 1, MAX_MINUTES))
      return 'Choose 1 to 180 minutes or Untimed.';
    if (step.grooveKey !== null && (!step.grooveKey.trim() || step.grooveKey.length > 64))
      return 'Choose a backing.';
    const { drillKey } = step;
    if (
      drillKey !== undefined &&
      (drillKey.length > DRILL_KEY_MAX_LENGTH || !DRILL_KEY_PATTERN.test(drillKey))
    )
      return 'Choose a drill.';
    if (!hasOwnScreen(step) && !step.grooveKey && !offeredMeter(step.meter))
      return 'Choose a supported meter.';
    for (const bpm of [step.capturedBpm, step.suggestedBpm]) {
      if (
        bpm != null &&
        (step.song || step.grooveKey || !inBounds(bpm, FREE_BPM_MIN, FREE_BPM_MAX))
      )
        return 'Use a click tempo from 30 to 240 BPM.';
    }
  }
  return null;
}

/** A named practice's label follows its current name, so a rename elsewhere is no edit here. */
function editedFields(steps: readonly RoutineStep[]) {
  return JSON.stringify(
    steps.map((step) => (step.practiceId && !step.ownLabel ? { ...step, label: undefined } : step)),
  );
}

/** Whether a save would write the same steps. */
export function sameSteps(a: readonly RoutineStep[], b: readonly RoutineStep[]) {
  return JSON.stringify(a.map(stepToRow)) === JSON.stringify(b.map(stepToRow));
}

/**
 * A lost response can leave a committed save. Until the draft is edited, a retry is that
 * same write whole: a new ID at the old revision would be refused as a competing edit.
 */
export function writeFor(draft: SavedRoutine, previous: RoutineWrite | null): RoutineWrite {
  if (
    previous?.id === draft.id &&
    previous.name === draft.name &&
    editedFields(previous.steps) === editedFields(draft.steps)
  )
    return previous;
  return { ...draft, writeId: randomUuid() };
}

export function stepToRow(step: RoutineStep) {
  const song = step.song;
  const kind =
    step.unavailable ??
    song?.kind ??
    (step.drillKey ? 'drill' : step.grooveKey ? 'groove' : 'click');
  const click = kind === 'click';
  return {
    id: step.id,
    kind,
    minutes: step.minutes,
    cue: step.cue,
    label: step.label,
    practice_id: step.practiceId,
    practice_required:
      !!step.practiceId || step.unavailable === 'click' || step.unavailable === 'groove',
    groove_key: step.grooveKey,
    beats_per_bar: click ? step.meter.beatsPerBar : null,
    beat_unit: click ? step.meter.beatUnit : null,
    suggested_bpm: click || kind === 'drill' ? step.suggestedBpm : null,
    captured_bpm: click ? (step.capturedBpm ?? null) : null,
    drill: kind === 'drill' ? (step.drillKey ?? null) : null,
    song_id: song?.songId ?? null,
    loop_id: song?.kind === 'loop' ? song.loopId : null,
    recording_kind: song?.kind === 'recording' ? song.kindName : null,
    link_id: song?.kind === 'recording' ? song.linkId : null,
    video_id: song?.kind === 'recording' ? song.videoId : null,
  };
}

type StepRow = Omit<ReturnType<typeof stepToRow>, 'kind' | 'recording_kind'> & {
  kind: string;
  recording_kind: string | null;
};
export function stepFromRow(row: StepRow): RoutineStep {
  const {
    id,
    label,
    minutes,
    cue,
    practice_id: practiceId,
    groove_key: grooveKey,
    kind,
    song_id: songId,
  } = row;
  const step: RoutineStep = {
    id,
    label,
    minutes,
    cue,
    practiceId,
    grooveKey,
    suggestedBpm: row.suggested_bpm,
    meter: grooveFor(grooveKey)?.meter ?? DEFAULT_FREE_METER,
  };
  if (kind === 'click' || kind === 'groove') {
    if (row.beats_per_bar && row.beat_unit)
      step.meter = { beatsPerBar: row.beats_per_bar, beatUnit: row.beat_unit };
    if (row.captured_bpm !== null) step.capturedBpm = row.captured_bpm;
    if (row.practice_required && !practiceId) step.unavailable = kind;
  } else if (kind === 'drill' && row.drill) {
    step.drillKey = row.drill;
  } else if (kind === 'tab' || kind === 'first') {
    if (songId) step.song = { kind, songId };
    else step.unavailable = kind;
  } else if (kind === 'loop') {
    if (songId && row.loop_id) step.song = { kind, songId, loopId: row.loop_id };
    else step.unavailable = kind;
  } else if (kind === 'recording') {
    if (songId && row.link_id && row.video_id && isRecordingSource(row.recording_kind)) {
      step.song = {
        kind,
        songId,
        linkId: row.link_id,
        kindName: row.recording_kind,
        videoId: row.video_id,
      };
    } else step.unavailable = kind;
  } else throw new Error('Unknown routine step');
  return step;
}
