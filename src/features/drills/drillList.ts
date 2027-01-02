/** The list of drills (Unit 33) as pure rules: its filter, its groups' names, and a drill's neighbours. */
import { hasEveryWord, searchWords } from '@/lib/textSearch';
import { DRILL_GROUPS, type Drill, type DrillGroupKey } from './drill';

/** The group named in the address, or null for every group: anything that isn't one is no filter. */
export function drillGroupFrom(value: string | null): DrillGroupKey | null {
  return DRILL_GROUPS.find((group) => group.key === value)?.key ?? null;
}

export const drillGroupName = (key: DrillGroupKey) =>
  DRILL_GROUPS.find((group) => group.key === key)?.name ?? '';

/**
 * For a drill with flams or drags: whose hand its letters are, since a grace
 * note has none of its own (33 QA issue 8). Null for any other drill.
 */
export function graceHandLine(drill: Drill): string | null {
  return drill.bars.some((bar) => /\{gr /.test(bar))
    ? "Letter: the main stroke's hand. Grace: the other hand."
    : null;
}

/** The drills with every word of the query in their name; all of them for none. */
export function searchDrills(drills: readonly Drill[], query: string): Drill[] {
  const words = searchWords(query);
  return drills.filter((drill) => hasEveryWord(drill.name, words));
}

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
