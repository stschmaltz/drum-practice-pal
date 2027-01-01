import { grooveFor } from '@/features/freePractice/backing';
import { importMaterials, materialKey, type Binding, type Material } from './planImport';
import type { PortablePlan, PortableStep } from './portablePlan';

// Adding another session can narrow a shared recording to one source, or require
// a drum track that a whole-tab match did not verify.
function stillFits(material: Material, target: Binding) {
  if (!('song' in target)) return true;
  const { song } = target;
  if (material.kind === 'first') return song.kind === 'first';
  if (material.source) return song.kind === 'recording' && material.source === song.kindName;
  return true;
}

export function importDuration(steps: readonly PortableStep[]) {
  const minutes = steps.reduce((total, step) => total + (step.minutes ?? 0), 0);
  const untimed = steps.filter((step) => !step.minutes).length;
  // Keep one-hour sessions in minutes, as in the routine list.
  const hours = Math.floor(minutes / 60);
  const shownMinutes = hours > 1 ? minutes % 60 : minutes;
  return [
    steps.length + (steps.length === 1 ? ' step' : ' steps'),
    hours > 1 && hours + ' hr',
    shownMinutes && shownMinutes + ' min',
    untimed && untimed + ' untimed',
  ]
    .filter(Boolean)
    .join(' · ');
}

export function importSelection(
  plan: PortablePlan,
  selected: ReadonlySet<number>,
  choices: ReadonlyMap<string, Binding>,
) {
  // Preserve file positions for the generated "Routine N step M" keys.
  const routines = plan.routines.map((routine, i) =>
    selected.has(i) ? routine : { ...routine, steps: [] },
  );
  const materials = importMaterials({ ...plan, routines });
  const bindings = new Map<string, Binding>();
  for (const material of materials) {
    const target = choices.get(material.key);
    if (target && stillFits(material, target)) bindings.set(material.key, target);
  }

  const open = routines.map(
    ({ steps }, i) =>
      steps.filter((step, j) => {
        const key = materialKey(step, i, j);
        return (
          (key && !bindings.has(key)) || (step.kind === 'groove' && !grooveFor(step.grooveKey))
        );
      }).length,
  );
  return {
    materials,
    bindings,
    open,
    totalOpen: open.reduce((total, count) => total + count, 0),
    duration: importDuration(routines.flatMap((routine) => routine.steps)),
  };
}
