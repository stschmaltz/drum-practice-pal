/**
 * Every drill in the app (Unit 33), in the order the list draws them. Pure and
 * with relative imports only: `npm run drills` writes each one's Guitar Pro
 * file from here, and tests/unit/drills.test.ts fails when the two drift.
 *
 * To add a drill: an entry in its group's file, then `npm run drills`. Its
 * `key` is stored on practice sessions, so it is never renamed or reused.
 */
import type { Drill, DrillGroupKey } from './drill';
import { ACCENTS } from './catalogue/accents';
import { BURSTS } from './catalogue/bursts';
import { DIDDLES } from './catalogue/diddles';
import { DOUBLES } from './catalogue/doubles';
import { DRAGS } from './catalogue/drags';
import { FLAMS } from './catalogue/flams';
import { HANDS } from './catalogue/hands';
import { KIT } from './catalogue/kit';
import { ROLLS } from './catalogue/rolls';
import { TIMING } from './catalogue/timing';

export const DRILLS: readonly Drill[] = [
  ...HANDS,
  ...BURSTS,
  ...DOUBLES,
  ...ACCENTS,
  ...TIMING,
  ...KIT,
  ...ROLLS,
  ...DIDDLES,
  ...FLAMS,
  ...DRAGS,
];

/** The drill with this key, or null: an address or an old session can name one the app doesn't have. */
export function drillOf(key: string): Drill | null {
  return DRILLS.find((drill) => drill.key === key) ?? null;
}

/** A group's drills, in their order. */
export function drillsInGroup(group: DrillGroupKey): Drill[] {
  return DRILLS.filter((drill) => drill.group === group);
}
