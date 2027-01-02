import { expect, it } from 'vitest';
import { drillOf, DRILLS } from '@/features/drills/catalogue';
import { stepFromRow, stepToRow, validatePlan } from './savedRoutine';
import type { RoutineStep } from './routine';
import { applyEdit, swapChoices, swapToDrill, swapToPractice, swapToSong } from './stepEdit';

const FOUR = { beatsPerBar: 4, beatUnit: 4 };
const singles: RoutineStep = {
  id: 'one',
  label: 'Singles and doubles',
  practiceId: 'mixed',
  grooveKey: null,
  meter: FOUR,
  suggestedBpm: 80,
  capturedBpm: 90,
  minutes: 5,
  cue: 'One bar of each',
};
const practice = (id: string, name: string) => ({
  id,
  name,
  last_practiced_at: null,
  created_at: '',
});
const paradiddle =
  drillOf('single-paradiddle') ?? DRILLS.find((d) => d.name === 'Single paradiddle')!;
const words = ({ label, cue, minutes }: RoutineStep) => ({ label, cue, minutes });
const swapped = (step: RoutineStep, swap: ReturnType<typeof swapToPractice>) =>
  applyEdit(step, { words: { ...words(step), label: swap.label, cue: swap.cue }, swap });

it('new words keep the occurrence, the exercise and its tempo, and stop the name following a rename', () => {
  const step = applyEdit(singles, {
    words: { label: ' Just doubles ', cue: 'Even', minutes: null },
    swap: null,
  });
  expect(step).toEqual({
    ...singles,
    label: 'Just doubles',
    cue: 'Even',
    minutes: null,
    ownLabel: true,
  });
  expect(applyEdit(singles, { words: { ...words(singles), cue: 'Even' }, swap: null })).toEqual({
    ...singles,
    cue: 'Even',
  });
});

it('another exercise brings its name and meter, and leaves the old instruction and suggestion', () => {
  const swap = swapToPractice(singles, practice('ghosts', 'Ghost notes'), {
    beatsPerBar: 6,
    beatUnit: 8,
  });
  const step = swapped(singles, swap);
  expect(step).toMatchObject({
    id: 'one',
    label: 'Ghost notes',
    cue: '',
    practiceId: 'ghosts',
    suggestedBpm: null,
    meter: { beatsPerBar: 6, beatUnit: 8 },
    minutes: 5,
  });
  expect(step.ownLabel).toBeUndefined();
  // Never played: nothing says what meter it has, so the step keeps its own.
  expect(swapped(singles, swapToPractice(singles, practice('x', 'New'), null)).meter).toEqual(FOUR);
});

it('a drill is the step itself, on a click, over a backing and where an exercise was lost', () => {
  const rock = { ...singles, grooveKey: 'rock', suggestedBpm: null, capturedBpm: undefined };
  const lost = { ...singles, practiceId: null, unavailable: 'click' as const };
  for (const drill of DRILLS) {
    for (const step of [singles, rock, lost]) {
      const made = swapped(step, swapToDrill(drill));
      // Its own screen has its notation, how it is played and its last tempo.
      expect(made).toEqual({
        id: 'one',
        label: drill.name,
        drillKey: drill.key,
        practiceId: null,
        grooveKey: null,
        meter: FOUR,
        suggestedBpm: null,
        minutes: 5,
        cue: '',
      });
      expect(validatePlan('Hands', [made]), drill.name).toBeNull();
      expect(stepFromRow(stepToRow(made))).toEqual(made);
    }
  }
});

it('an exercise in a drill’s place takes the drill away, and says how to play one of its name', () => {
  const drill = swapped(singles, swapToDrill(paradiddle));
  const swap = swapToPractice(drill, practice('mine', paradiddle.name), null);
  const step = swapped(drill, swap);
  expect(step.drillKey).toBeUndefined();
  expect(stepToRow(step)).toMatchObject({ kind: 'click', drill: null, practice_id: 'mine' });
  expect(step.cue).toBe(paradiddle.how);
});

it('an exercise keeps the backing', () => {
  const rock = { ...singles, grooveKey: 'rock', suggestedBpm: null };
  expect(
    swapped(rock, swapToPractice(rock, practice('ghosts', 'Ghost notes'), FOUR)).grooveKey,
  ).toBe('rock');
});

it('a step matched again to what it lost keeps its words, tempo and meter', () => {
  const lost: RoutineStep = {
    ...singles,
    practiceId: null,
    unavailable: 'click',
    meter: { beatsPerBar: 6, beatUnit: 8 },
  };
  const expected = {
    label: singles.label,
    cue: singles.cue,
    suggestedBpm: 80,
    meter: { beatsPerBar: 6, beatUnit: 8 },
  };
  const step = swapped(lost, swapToPractice(lost, practice('mine', 'Mine'), FOUR));
  expect(step).toMatchObject({ ...expected, practiceId: 'mine', ownLabel: true });
  expect(step.unavailable).toBeUndefined();
});

it('another part of the same song keeps the instruction, and another song starts without one', () => {
  const song = { ...singles, practiceId: null, song: { kind: 'tab', songId: 's' } as const };
  const loop = { kind: 'loop', songId: 's', loopId: 'l' } as const;
  expect(swapped(song, swapToSong(song, loop, 'Song · Intro'))).toMatchObject({
    song: loop,
    label: 'Song · Intro',
    cue: 'One bar of each',
  });
  expect(swapToSong(song, { kind: 'tab', songId: 'other' }, 'Other').cue).toBe('');
});

it('offers the drummer’s exercises in their order, then the drills, near ones first and never what the step is', () => {
  const mine = [practice('mixed', 'Singles and doubles'), practice('p', paradiddle.name)];
  const all = swapChoices(singles, mine, '');
  expect(all.practices.map((p) => p.id)).toEqual(['p']);
  for (const [label, first] of [
    ['Singles and doubles', ['Single stroke roll', 'Doubles in sixteenths']],
    ['Doubles', ['Doubles in sixteenths', 'Double stroke open roll']],
    ['Even doubles', ['Doubles in sixteenths', 'Double stroke open roll']],
  ] as const)
    expect(
      swapChoices({ practiceId: null, label }, [], '')
        .close.slice(0, 2)
        .map((d) => d.name),
    ).toEqual(first);
  expect([...all.close, ...all.drills]).toHaveLength(DRILLS.length);
  const found = swapChoices(singles, mine, 'PARA did');
  expect(found.practices.map((p) => p.id)).toEqual(['p']);
  expect(found.close).toEqual([]);
  expect(found.drills.length).toBeGreaterThan(2);
  expect(found.drills.every((d) => /paradiddle/i.test(d.name))).toBe(true);
  // The exercise has a tempo and the drill its notation, so one name can be two choices.
  expect(found.drills).toContain(paradiddle);
  const from = { practiceId: null, drillKey: paradiddle.key, label: paradiddle.name };
  const others = swapChoices(from, mine, '');
  expect([...others.close, ...others.drills]).toHaveLength(DRILLS.length - 1);
  expect(others.close).not.toContain(paradiddle);
});

it('a plural typed finds an exercise and a drill named in the singular, and the other way round', () => {
  const mine = [practice('a', 'Double strokes'), practice('b', 'Left hand doubles')];
  const from = { practiceId: null, label: 'Anything' };
  for (const query of ['doubles', 'double']) {
    const found = swapChoices(from, mine, query);
    expect(found.practices.map((p) => p.id)).toEqual(['a', 'b']);
    expect(found.drills.slice(0, 2).map((d) => d.name)).toEqual([
      'Doubles in sixteenths',
      'Double stroke open roll',
    ]);
  }
});
