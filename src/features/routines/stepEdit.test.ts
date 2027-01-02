import { expect, it } from 'vitest';
import { drillOf, DRILLS } from '@/features/drills/catalogue';
import { MAX_CUE, validatePlan } from './savedRoutine';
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

it('a drill fills in how to play it, starts at its own tempo, and takes the exercise that has its name', () => {
  const made = swapToDrill(singles, paradiddle, [], () => 'made');
  expect(made.create).toEqual({ id: 'made', name: paradiddle.name });
  expect(swapped(singles, made)).toMatchObject({
    label: paradiddle.name,
    cue: paradiddle.how,
    practiceId: null,
    suggestedBpm: paradiddle.startBpm,
  });
  const named = swapToDrill(
    singles,
    paradiddle,
    [practice('mine', paradiddle.name.toUpperCase())],
    () => 'made',
  );
  expect(named.create).toBeUndefined();
  expect(named.fields.practiceId).toBe('mine');
  // The same exercise picked from the drummer's own list knows how it is played too.
  expect(swapToPractice(singles, practice('mine', paradiddle.name), null).cue).toBe(paradiddle.how);
});

it('every drill makes a step that can be saved, on a click and over a backing', () => {
  const rock = { ...singles, grooveKey: 'rock', suggestedBpm: null, capturedBpm: undefined };
  for (const drill of DRILLS) {
    expect(drill.how.length).toBeLessThanOrEqual(MAX_CUE);
    for (const step of [singles, rock])
      expect(
        validatePlan('Hands', [
          swapped(
            step,
            swapToDrill(step, drill, [], () => 'new'),
          ),
        ]),
        drill.name,
      ).toBeNull();
  }
});

it('a swap keeps the backing unless a drill’s bars cannot sit in it', () => {
  const rock = { ...singles, grooveKey: 'rock', suggestedBpm: null };
  const keeps = (beatsPerBar: 2 | 3 | 4 | 5) =>
    swapped(
      rock,
      swapToDrill(rock, { ...paradiddle, beatsPerBar }, [], () => 'new'),
    );
  expect([2, 4].map((beats) => keeps(beats as 2).grooveKey)).toEqual(['rock', 'rock']);
  expect(keeps(3)).toMatchObject({
    grooveKey: null,
    meter: { beatsPerBar: 3, beatUnit: 4 },
    suggestedBpm: paradiddle.startBpm,
  });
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
  for (const swap of [
    swapToPractice(lost, practice('mine', 'Mine'), FOUR),
    swapToDrill(lost, paradiddle, [practice('mine', paradiddle.name)], () => 'new'),
  ]) {
    const step = swapped(lost, swap);
    expect(step).toMatchObject({ ...expected, practiceId: 'mine', ownLabel: true });
    expect(step.unavailable).toBeUndefined();
  }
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

it('offers the drummer’s exercises in their order, then the drills, near ones first and none twice', () => {
  const mine = [practice('mixed', 'Singles and doubles'), practice('p', paradiddle.name)];
  const all = swapChoices(singles, mine, '');
  expect(all.practices.map((p) => p.id)).toEqual(['p']);
  for (const [label, first] of [
    ['Singles and doubles', ['Single stroke roll', 'Double stroke open roll']],
    ['Doubles', ['Double stroke open roll', 'Double paradiddle']],
    ['Even doubles', ['Double stroke open roll', 'Double paradiddle']],
  ] as const)
    expect(
      swapChoices({ practiceId: null, label }, [], '')
        .close.slice(0, 2)
        .map((d) => d.name),
    ).toEqual(first);
  expect([...all.close, ...all.drills]).toHaveLength(DRILLS.length - 1);
  const found = swapChoices(singles, mine, 'PARA did');
  expect(found.practices.map((p) => p.id)).toEqual(['p']);
  expect(found.close).toEqual([]);
  expect(found.drills.length).toBeGreaterThan(2);
  expect(found.drills.every((d) => /paradiddle/i.test(d.name))).toBe(true);
  expect(found.drills).not.toContain(paradiddle);
});
