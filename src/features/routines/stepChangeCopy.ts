import type { ChangesSnapshot } from './stepChanges';

/** What became of the change to this step, in a word beside its number. */
export function changeMark({ plan, kept, once, savedIds, saving }: ChangesSnapshot, id: string) {
  if (once[id]) return 'This run only';
  if (plan && kept[id]) return saving ? 'Saving…' : null;
  return savedIds.includes(id) ? (plan ? 'Saved' : 'Draft updated') : null;
}

/** Nothing when the routine has everything it was asked to take. */
export function unsavedCopy({ plan, kept, problem, saving }: ChangesSnapshot, id: string) {
  const waiting = Object.values(kept);
  if (!plan || saving || !problem || !waiting.length) return '';
  const only = waiting.length === 1 ? waiting[0] : undefined;
  const what = !only
    ? `${waiting.length} steps are changed for this run`
    : only.step.id === id
      ? 'Changed for this run'
      : `“${only.step.label}” is changed for this run`;
  const unnamed =
    only?.create && only.step.id === id ? ' It has no exercise name yet to keep its tempo.' : '';
  const why = {
    offline: 'not saved. Save it once you’re back online.',
    failed: 'not saved.',
    gone: 'not saved. Something else in this routine was deleted. Fix that in Routines first.',
    conflict: 'not saved. This routine changed on another device.',
  }[problem];
  return `${what}, ${why}${unnamed}`;
}
