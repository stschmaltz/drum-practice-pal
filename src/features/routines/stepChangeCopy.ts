import type { ChangesSnapshot, UnsavedChange } from './stepChanges';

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
    : only.id === id
      ? 'Changed for this run'
      : `“${only.label}” is changed for this run`;
  const why = {
    offline: `not saved. Save ${only ? 'it' : 'them'} once you’re back online.`,
    failed: 'not saved.',
    gone: 'not saved. Something else in this routine was deleted. Fix that in Routines first.',
    drill: 'not saved. A drill can’t be saved in a routine yet.',
    conflict: 'not saved. This routine changed on another device.',
  }[problem];
  return `${what}, ${why}`;
}

/** What an ended run asked for and its routine still lacks, said where the routines are. */
export function leftCopy({ name, labels, problem }: UnsavedChange, online: boolean) {
  const one = labels.length === 1;
  const change = one
    ? `Your change to “${labels[0]}” in “${name}”`
    : `Your changes to ${labels.length} steps in “${name}”`;
  if (problem === 'conflict')
    return `${change} couldn’t be saved. The routine was changed on another device.`;
  if (problem === 'gone') return `${change} couldn’t be saved. Something else in it was deleted.`;
  if (problem === 'drill')
    return `${change} ${one ? 'isn’t' : 'aren’t'} saved. A drill can’t be saved in a routine yet.`;
  const later = one
    ? 'It will be once you’re back online.'
    : 'They will be once you’re back online.';
  return `${change} ${one ? 'isn’t' : 'aren’t'} saved yet.${online ? '' : ` ${later}`}`;
}
