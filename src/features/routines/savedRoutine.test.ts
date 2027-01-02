import { afterEach, describe, expect, it } from 'vitest';
import { DEFAULT_FREE_METER } from '@/features/freePractice/clickScore';
import {
  stepFromRow,
  stepToRow,
  stepUnavailable,
  routineHints,
  planSummary,
  validatePlan,
  resumeIndex,
  writeFor,
} from './savedRoutine';
import {
  positionFor,
  clearPosition,
  rememberPosition,
  checkPositionOwner,
} from './routinePosition';
import type { RoutineStep } from './routine';

const click: RoutineStep = {
  id: 'step-1',
  label: 'Doubles',
  practiceId: 'doubles',
  grooveKey: null,
  suggestedBpm: 111,
  minutes: 5,
  meter: DEFAULT_FREE_METER,
  cue: 'Stay quiet',
};
const loop: RoutineStep = {
  ...click,
  id: 'step-2',
  practiceId: null,
  suggestedBpm: null,
  minutes: null,
  song: { kind: 'loop', songId: 'song', loopId: 'loop' },
};
const plan = { id: 'routine', name: 'Morning', revision: 3, steps: [click, loop] };
const pointer = { routineId: 'routine', revision: 3, stepId: 'step-2' };

describe('saved routines', () => {
  it('only adds hints for matching names and finds the first unique cue or label', () => {
    const second = { ...plan, id: 'second', steps: [click, { ...loop, cue: 'Light touch' }] };
    const third = { ...plan, id: 'third', steps: [click, { ...loop, label: 'Outro' }] };
    const hints = routineHints([plan, second, third, { ...plan, id: 'fourth', name: 'Evening' }]);
    expect(hints.size).toBe(3);
    expect(hints.get(plan.id)).toBe('Step 2 · Doubles · Stay quiet');
    expect(hints.get(second.id)).toContain('Light touch');
    expect(hints.get(third.id)).toContain('Outro');
    const identical = routineHints([plan, { ...plan, id: 'other' }]);
    expect(identical.get(plan.id)).not.toEqual(identical.get('other'));
  });
  it('preserves occurrence order, click suggestions, meter and the material keys', () => {
    const rec = {
      ...loop,
      song: {
        kind: 'recording' as const,
        songId: 'song',
        linkId: 'link',
        videoId: 'ABCD1234567',
        kindName: 'original' as const,
      },
    };
    const drill = { ...click, practiceId: null, drillKey: 'flam-tap' };
    const gone = { ...drill, drillKey: 'not-in-the-app', suggestedBpm: null };
    for (const step of [
      click,
      loop,
      rec,
      drill,
      gone,
      { ...click, suggestedBpm: null, capturedBpm: 115 },
    ])
      expect(stepFromRow(stepToRow(step))).toEqual(step);
    expect(planSummary(plan.steps)).toBe('2 steps · 5 min · 1 untimed');
  });
  it('keeps a deleted target as a labelled slot instead of converting to a free click', () => {
    const slot = stepFromRow({ ...stepToRow(loop), loop_id: null });
    expect(slot).toMatchObject({ id: loop.id, unavailable: 'loop', label: loop.label });
    expect(stepFromRow(stepToRow(slot))).toEqual(slot);
    expect(stepFromRow({ ...stepToRow(click), practice_id: null }).unavailable).toBe('click');
  });
  it('a drill the app no longer has is a labelled step that can still be saved', () => {
    const drill = { ...click, practiceId: null, drillKey: 'flam-tap' };
    const gone = { ...drill, drillKey: 'not-in-the-app' };
    expect([drill, gone].map(stepUnavailable)).toEqual([false, true]);
    expect(validatePlan('Hands', [gone])).toBeNull();
    expect(stepToRow(gone)).toMatchObject({ kind: 'drill', drill: 'not-in-the-app' });
    for (const drillKey of ['', 'Flam tap', 'x'.repeat(65)])
      expect(validatePlan('Hands', [{ ...drill, drillKey }]), drillKey).toBeTruthy();
  });
  it('validates bounds and occurrence identity before a write', () => {
    expect(validatePlan(plan.name, plan.steps)).toBeNull();
    for (const bad of [
      [],
      [click, click],
      [{ ...click, minutes: 181 }],
      [{ ...click, cue: 'a'.repeat(501) }],
      [{ ...click, suggestedBpm: 241 }],
      [{ ...click, meter: { beatsPerBar: 7, beatUnit: 4 } }],
    ])
      expect(validatePlan(plan.name, bad)).toBeTruthy();
    expect(validatePlan('  ', plan.steps)).toBeTruthy();
  });
  it('resumes only the indicated occurrence in the matching revision', () => {
    expect(resumeIndex(plan, pointer)).toBe(1);
    expect(resumeIndex({ ...plan, revision: 4, steps: [loop, click] }, pointer)).toBeNull();
    expect(resumeIndex({ ...plan, id: 'other' }, pointer)).toBeNull();
    expect(resumeIndex({ ...plan, steps: [click] }, pointer)).toBeNull();
  });
  afterEach(() => clearPosition());
  it('keeps one position on this device and clears it after an account change', () => {
    rememberPosition('a', plan, loop.id);
    expect(positionFor('a')).toEqual(pointer);
    expect(positionFor('b')).toBeNull();
    checkPositionOwner('a');
    expect(positionFor('a')).toEqual(pointer);
    checkPositionOwner('b');
    expect(positionFor('a')).toBeNull();
    rememberPosition('b', plan, loop.id);
    clearPosition('a', plan.id);
    expect(positionFor('b')).toEqual(pointer);
    clearPosition('b', plan.id);
    expect(positionFor('b')).toBeNull();
  });
});

describe('retrying a save whose answer was lost', () => {
  const sent = writeFor({ id: 'plan', name: 'Hands', revision: 1, steps: [click, loop] }, null);

  it('sends the same write again when only the practice behind a step was renamed', () => {
    const renamed = { ...sent, steps: [{ ...click, label: 'Double strokes' }, loop] };
    expect(writeFor(renamed, sent)).toBe(sent);
  });

  it('makes a new write when a name typed for a step was typed again', () => {
    const typed = (label: string) => [{ ...click, label, ownLabel: true as const }, loop];
    const before = writeFor({ ...sent, steps: typed('Slow doubles') }, null);
    expect(writeFor({ ...sent, steps: typed('Slow doubles') }, before)).toBe(before);
    const next = writeFor({ ...sent, steps: typed('Even doubles') }, before);
    expect(next.writeId).not.toBe(before.writeId);
  });

  it.each([
    ['the name', { name: 'Feet' }],
    ['an instruction', { steps: [{ ...click, cue: 'Louder' }, loop] }],
    ['a duration', { steps: [{ ...click, minutes: null }, loop] }],
    ['the order', { steps: [loop, click] }],
    ['the practice itself', { steps: [{ ...click, practiceId: 'flams' }, loop] }],
    ['a label that is the step’s own', { steps: [click, { ...loop, label: 'Bridge' }] }],
  ])('makes a new write when %s changed', (_, change) => {
    const next = writeFor({ ...sent, ...change }, sent);
    expect(next).toMatchObject({ ...sent, ...change, writeId: next.writeId });
    expect(next.writeId).not.toBe(sent.writeId);
  });
});
