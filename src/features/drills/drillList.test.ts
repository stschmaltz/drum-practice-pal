import { describe, expect, it } from 'vitest';
import type { Drill } from './drill';
import { drillGroupFrom, neighboursOf } from './drillList';

const drill = (key: string): Drill => ({
  key,
  name: key,
  group: 'flams',
  trains: '',
  how: '',
  startBpm: 60,
  beatsPerBar: 4,
  bars: [],
});

describe('drillGroupFrom', () => {
  it.each([
    ['flams', 'flams'],
    ['hands', 'hands'],
    ['Flams', null],
    ['', null],
    ['constructor', null],
    [null, null],
  ])('%s is the filter %s', (value, group) => {
    expect(drillGroupFrom(value)).toBe(group);
  });
});

describe('neighboursOf', () => {
  const three = [drill('a'), drill('b'), drill('c')];

  it.each([
    ['a', 'c', 'b', 1],
    ['b', 'a', 'c', 2],
    ['c', 'b', 'a', 3],
  ])('%s sits between %s and %s', (key, previous, next, position) => {
    const found = neighboursOf(three, key);
    expect([found.previous?.key, found.next?.key, found.position]).toEqual([
      previous,
      next,
      position,
    ]);
  });

  it('has none for a drill alone in its group, or one that isn’t in it', () => {
    expect(neighboursOf([drill('a')], 'a')).toEqual({ previous: null, next: null, position: 1 });
    expect(neighboursOf(three, 'z')).toEqual({ previous: null, next: null, position: 0 });
  });
});
