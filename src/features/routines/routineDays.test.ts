import { describe, expect, it } from 'vitest';
import { freeTarget, loopTarget, wholeSongTarget } from '@/features/practice/sessionTracker';
import { addDays, dayKeyOf } from '@/features/stats/days';
import type { RoutineStep } from './routine';
import {
  playedFirst,
  playedLine,
  playedRoutines,
  routineDayKey,
  routinePractised,
  type SavedRoutineDay,
} from './routineDays';

// A Friday, with the year turning inside the week before it.
const now = new Date(2027, 0, 1, 20, 0);
const ago = (days: number) => dayKeyOf(addDays(now, -days));
const held = (routineId: string, days: number, since = ago(days)): SavedRoutineDay => ({
  routineId,
  day: ago(days),
  since,
});
const line = (saved: SavedRoutineDay[] | null | undefined, here: number[] = []) => {
  const waiting = here.map((days) => ({ routineId: 'a', day: ago(days) }));
  const played = playedRoutines(saved, waiting, now).get('a');
  return played && playedLine(played, now);
};

describe('what a routine says it has been played', () => {
  it('counts days and names the last, in the words of a drummer', () => {
    expect(line([held('a', 0)])).toBe('Played on 1 day · today');
    expect(line([held('a', 1)])).toBe('Played on 1 day · yesterday');
    expect(line([held('a', 3)])).toBe('Played on 1 day · on Tuesday');
    expect(line([held('a', 9), held('a', 5), held('a', 3)])).toBe(
      'Played on 3 days · last on Tuesday',
    );
    expect(line([held('a', 3), held('a', 0)])).toBe('Played on 2 days · last today');
    expect(line([held('a', 6)])).toBe('Played on 1 day · on Saturday');
    expect(line([held('a', 7), held('a', 8)])).toBe('Played on 2 days · last on Dec 25, 2026');
  });

  it('counts a day once, whatever said it and however often, and one ahead of the clock as today', () => {
    expect(line([held('a', 0), held('a', 0), held('b', 1)], [0, 0])).toBe(
      'Played on 1 day · today',
    );
    expect(line([held('a', -1), held('a', 0)])).toBe('Played on 1 day · today');
  });

  it('says a day at once, before the server has it', () => {
    expect(line([held('a', 1)], [0])).toBe('Played on 2 days · last today');
    expect(line([], [0])).toBe('Played on 1 day · today');
  });

  it('claims no count it never read, and nothing without the table or a day', () => {
    expect(line(undefined, [0])).toBe('Played today');
    expect(line(undefined)).toBeUndefined();
    expect(line(null, [0])).toBeUndefined();
    expect(line([held('b', 0)])).toBeUndefined();
  });
});

describe('the order of the routines', () => {
  const plans = ['a', 'b', 'c', 'd'].map((id) => ({ id }));
  const order = (
    saved: SavedRoutineDay[],
    here: string[] = [],
    last: { routineId: string; day: string } | null = null,
  ) =>
    playedFirst(
      plans,
      playedRoutines(
        saved,
        here.map((routineId) => ({ routineId, day: ago(0) })),
        now,
      ),
      last,
    )
      .map(({ id }) => id)
      .join('');

  it('puts the played ones first, the last played on top, and the others as they were', () => {
    expect(order([])).toBe('abcd');
    expect(order([held('d', 2), held('b', 1), held('d', 5)])).toBe('bdac');
    // One deleted since has no place to be put.
    expect(order([held('gone', 0), held('c', 3)])).toBe('cabd');
  });

  it('of two on one day takes the one played last here, then the one begun last', () => {
    const both = [held('a', 0, '2027-01-01T18:00Z'), held('b', 0, '2027-01-01T17:00Z')];
    expect(order(both)).toBe('abcd');
    expect(order([...both].reverse())).toBe('abcd');
    expect(order(both, ['c'])).toBe('cabd');
    expect(order([], ['b', 'a'])).toBe('abcd');
    // A, B, then A again: its day was there already, and it is the last all the same.
    expect(order([], ['a', 'b'], { routineId: 'a', day: ago(0) })).toBe('abcd');
    expect(order(both, [], { routineId: 'b', day: ago(0) })).toBe('bacd');
    // What was last here on an earlier day says nothing of this one.
    expect(order(both, [], { routineId: 'b', day: ago(1) })).toBe('abcd');
    expect(order([held('a', 0), held('c', 1)], [], { routineId: 'c', day: ago(1) })).toBe('acbd');
  });
});

describe('the routine a session is practice from', () => {
  const plan = { id: 'morning', name: 'Morning', revision: 2 };
  const step = (fields: Partial<RoutineStep>) => fields as RoutineStep;
  const click = step({ practiceId: 'doubles' });

  it('is the saved one whose step was played', () => {
    const loop = step({ song: { kind: 'loop', songId: 's', loopId: 'l' } });
    const first = step({ song: { kind: 'first', songId: 's' } });
    expect(routinePractised(plan, click, freeTarget('doubles'))).toBe('morning');
    expect(routinePractised(plan, loop, loopTarget('l'))).toBe('morning');
    expect(routinePractised(plan, first, wholeSongTarget('s', 'tab'))).toBe('morning');
    expect(routinePractised(plan, step({ drillKey: 'flam' }), freeTarget(null, 'flam'))).toBe(
      'morning',
    );
  });

  it('is none for a draft or the riff, off a routine, or for another part than the planned one', () => {
    const loop = step({ song: { kind: 'loop', songId: 's', loopId: 'l' } });
    expect(routinePractised(undefined, click, freeTarget('doubles'))).toBeNull();
    expect(routinePractised(plan, null, freeTarget())).toBeNull();
    expect(routinePractised(plan, loop, loopTarget('another'))).toBeNull();
    expect(routinePractised(plan, loop, wholeSongTarget('s', 'tab'))).toBeNull();
    expect(routinePractised(plan, step({ drillKey: 'flam' }), freeTarget(null, 'drag'))).toBeNull();
  });
});

it('has one key for a routine and a day', () => {
  expect(routineDayKey({ routineId: 'a', day: '2027-01-01' })).toBe(
    routineDayKey(held('a', 0, 'any')),
  );
  expect(routineDayKey(held('a', 1))).not.toBe(routineDayKey(held('a', 0)));
});
