import { grooveFor } from '@/features/freePractice/backing';
import { DEFAULT_FREE_METER } from '@/features/freePractice/clickScore';
import { randomUuid } from '@/lib/randomUuid';
import type { PortablePlan, PortableRoutine, PortableStep } from './portablePlan';
import type { RoutineStep } from './routine';
import type { RoutineWrite } from './savedRoutine';
import type { SongTarget } from './songStep';

export type Binding = { label: string } & ({ practiceId: string } | { song: SongTarget });
export type Material = Pick<PortableStep, 'label' | 'startBar' | 'endBar' | 'source'> & {
  kind: Exclude<PortableStep['kind'], 'drill'>;
  key: string;
  occurrences: number;
};

export function materialKey(step: PortableStep, routineIndex: number, stepIndex: number) {
  if (step.targetKey) return step.targetKey;
  // A click or public backing needs no personal material unless it names a practice, and a
  // drill is the app's own.
  if (step.kind === 'click' || step.kind === 'groove' || step.kind === 'drill') return null;
  return 'Routine ' + (routineIndex + 1) + ' step ' + (stepIndex + 1);
}

export function importMaterials(plan: PortablePlan) {
  const materials = new Map<string, Material>();
  for (const [routineIndex, routine] of plan.routines.entries()) {
    for (const [stepIndex, step] of routine.steps.entries()) {
      const key = materialKey(step, routineIndex, stepIndex);
      if (!key || step.kind === 'drill') continue;
      const previous = materials.get(key);
      if (previous) {
        previous.occurrences++;
        // A shared chart must meet the more restrictive requirement of First listen.
        if (step.kind === 'first') previous.kind = 'first';
        previous.source ??= step.source;
        previous.startBar ??= step.startBar;
        previous.endBar ??= step.endBar;
      } else {
        const { kind, label, source, startBar, endBar } = step;
        materials.set(key, { key, kind, label, source, startBar, endBar, occurrences: 1 });
      }
    }
  }
  return [...materials.values()];
}

function mapStep(
  step: PortableStep,
  key: string | null,
  bindings: ReadonlyMap<string, Binding>,
): RoutineStep {
  const { kind, label, cue, minutes, grooveKey, drillKey, suggestedBpm, beatsPerBar, beatUnit } =
    step;
  const result: RoutineStep = {
    id: randomUuid(),
    label,
    cue: cue ?? '',
    minutes: minutes ?? null,
    practiceId: null,
    meter:
      beatsPerBar && beatUnit
        ? { beatsPerBar, beatUnit }
        : (grooveFor(grooveKey)?.meter ?? DEFAULT_FREE_METER),
    grooveKey: grooveKey ?? null,
    suggestedBpm: suggestedBpm ?? null,
    ...(drillKey !== undefined && { drillKey }),
  };
  if (!key || kind === 'drill') return result;
  const target = bindings.get(key);
  if (!target) return { ...result, unavailable: kind };
  if (kind === 'click' || kind === 'groove') {
    if ('practiceId' in target) return { ...result, practiceId: target.practiceId };
  } else if ('song' in target) {
    const { song } = target;
    if ((kind === 'first' || kind === 'tab') && (song.kind === 'tab' || song.kind === 'first')) {
      return { ...result, song: { kind, songId: song.songId } };
    }
    if (
      song.kind === kind &&
      (song.kind !== 'recording' || !step.source || step.source === song.kindName)
    ) {
      return { ...result, song };
    }
  }
  throw new Error('Incompatible plan material');
}

/** Allocate every ID once, before the first write. A retry uses these exact objects. */
export function prepareImport(
  routines: readonly PortableRoutine[],
  bindings: ReadonlyMap<string, Binding>,
  selected?: ReadonlySet<number>,
): RoutineWrite[] {
  const writes: RoutineWrite[] = [];
  for (const [routineIndex, routine] of routines.entries()) {
    if (selected && !selected.has(routineIndex)) continue;
    writes.push({
      id: randomUuid(),
      writeId: randomUuid(),
      revision: 0,
      name: routine.name,
      steps: routine.steps.map((step, stepIndex) =>
        mapStep(step, materialKey(step, routineIndex, stepIndex), bindings),
      ),
    });
  }
  return writes;
}
