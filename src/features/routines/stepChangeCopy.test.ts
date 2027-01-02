import { expect, it } from 'vitest';
import { DEFAULT_FREE_METER } from '@/features/freePractice/clickScore';
import { changeMark, leftCopy, unsavedCopy } from './stepChangeCopy';
import type { ChangesSnapshot, SaveProblem } from './stepChanges';

const step = {
  id: 'a',
  label: 'Doubles',
  practiceId: null,
  grooveKey: null,
  meter: DEFAULT_FREE_METER,
  suggestedBpm: null,
  minutes: null,
  cue: '',
};
const snapshot = (patch: Partial<ChangesSnapshot>): ChangesSnapshot => ({
  plan: { id: 'p', name: 'Hands', revision: 1, steps: [step] },
  kept: { a: step },
  once: {},
  savedIds: [],
  saving: false,
  problem: 'failed',
  busy: false,
  unsaved: [],
  ...patch,
});

it('says what is not saved on its own step, by name on another, and by number for several', () => {
  const copy = (id: string, patch = {}) => unsavedCopy(snapshot(patch), id);
  expect(copy('a')).toBe('Changed for this run, not saved.');
  expect(copy('b')).toBe('“Doubles” is changed for this run, not saved.');
  expect(copy('a', { kept: { a: step, b: step } })).toMatch(/^2 steps are changed/);
  for (const problem of ['offline', 'gone', 'drill', 'conflict'] as SaveProblem[])
    expect(copy('a', { problem })).toMatch(/^Changed for this run, not saved\. ./);
});

it('speaks of several steps as several', () => {
  const two = { a: step, b: step };
  expect(unsavedCopy(snapshot({ kept: two, problem: 'offline' }), 'a')).toBe(
    '2 steps are changed for this run, not saved. Save them once you’re back online.',
  );
});

it('says what an ended run still has to save, and whether it ever will be', () => {
  const left = { planId: 'p', name: 'Hands', labels: ['Doubles'], problem: 'offline' as const };
  expect(leftCopy(left, false)).toBe(
    'Your change to “Doubles” in “Hands” isn’t saved yet. It will be once you’re back online.',
  );
  expect(leftCopy({ ...left, labels: ['A', 'B'], problem: 'failed' }, true)).toBe(
    'Your changes to 2 steps in “Hands” aren’t saved yet.',
  );
  expect(leftCopy({ ...left, problem: 'conflict' }, true)).toBe(
    'Your change to “Doubles” in “Hands” couldn’t be saved. The routine was changed on another device.',
  );
  expect(leftCopy({ ...left, problem: 'gone' }, true)).toMatch(/Something else in it was deleted/);
  expect(leftCopy({ ...left, problem: 'drill' }, true)).toBe(
    'Your change to “Doubles” in “Hands” isn’t saved. A drill can’t be saved in a routine yet.',
  );
});

it('says nothing with nothing to say', () => {
  for (const patch of [{ problem: null }, { saving: true }, { kept: {} }, { plan: null }])
    expect(unsavedCopy(snapshot(patch), 'a')).toBe('');
});

it('marks a changed step, and no other', () => {
  const mark = (patch: Partial<ChangesSnapshot>, id = 'a') =>
    changeMark(snapshot({ kept: {}, problem: null, ...patch }), id);
  expect(mark({ saving: true, kept: { a: step } })).toBe('Saving…');
  expect(mark({ savedIds: ['a'] })).toBe('Saved');
  expect(mark({ savedIds: ['a'], once: { a: step } })).toBe('This run only');
  expect(mark({ savedIds: ['a'], plan: null })).toBe('Draft updated');
  expect(mark({ savedIds: ['a'] }, 'b')).toBeNull();
});
