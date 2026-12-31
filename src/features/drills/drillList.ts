/** The list of drills (Unit 33) as pure rules: its filter, its groups' names, and a drill's neighbours. */
import { DRILL_GROUPS, type Drill, type DrillGroupKey } from './drill';

/** The group named in the address, or null for every group: anything that isn't one is no filter. */
export function drillGroupFrom(value: string | null): DrillGroupKey | null {
  return DRILL_GROUPS.find((group) => group.key === value)?.key ?? null;
}

export const drillGroupName = (key: DrillGroupKey) =>
  DRILL_GROUPS.find((group) => group.key === key)?.name ?? '';

/**
 * The drills before and after one in its group, going round at the ends, and
 * where it stands (from 1). No neighbours when the drill is alone or isn't there.
 */
export function neighboursOf(
  drills: readonly Drill[],
  key: string,
): { previous: Drill | null; next: Drill | null; position: number } {
  const index = drills.findIndex((drill) => drill.key === key);
  if (index === -1 || drills.length < 2) return { previous: null, next: null, position: index + 1 };
  return {
    previous: drills[(index - 1 + drills.length) % drills.length] ?? null,
    next: drills[(index + 1) % drills.length] ?? null,
    position: index + 1,
  };
}
