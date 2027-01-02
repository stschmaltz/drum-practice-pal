import { describe, expect, it } from 'vitest';
import { DRILLS, drillOf } from './catalogue';
import type { Drill } from './drill';
import { drillGroupFrom, graceHandLine, neighboursOf, searchDrills } from './drillList';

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

describe('searchDrills', () => {
  it('finds a word of the name in every group: "paradiddle" is in twelve drills', () => {
    const found = searchDrills(DRILLS, 'paradiddle');
    expect(found).toHaveLength(12);
    expect(new Set(found.map((one) => one.group)).size).toBeGreaterThan(3);
    for (const { name } of found) expect(name.toLowerCase()).toContain('paradiddle');
  });

  it.each([
    ['FLAM tap', 'flam-tap'],
    ['ratama trip', 'triple-ratamacue'],
  ])('takes words in any case, order and part: "%s"', (query, key) => {
    expect(searchDrills(DRILLS, query).map((one) => one.key)).toContain(key);
  });

  it.each([
    ['doubles', ['doubles-in-sixteenths', 'double-stroke-open-roll']],
    ['double', ['doubles-in-sixteenths', 'double-stroke-open-roll']],
    ['singles', ['single-stroke-roll']],
    ['paradiddles', ['single-paradiddle']],
    ['triple kick', ['triple-kicks-eighths', 'triple-kicks-sixteenths']],
  ])('leads with the plainest drills for "%s"', (query, first) => {
    const keys = searchDrills(DRILLS, query).map((one) => one.key);
    expect(keys.slice(0, first.length)).toEqual(first);
  });

  it('finds as much for a plural as for one', () => {
    for (const word of ['double', 'single', 'flam', 'drag', 'paradiddle', 'roll', 'kick'])
      expect(searchDrills(DRILLS, `${word}s`), word).toEqual(searchDrills(DRILLS, word));
  });

  it('finds all of them for nothing typed, and none for what no name has', () => {
    expect(searchDrills(DRILLS, '  ')).toEqual(DRILLS);
    // By name alone: what a drill trains is read, not searched.
    expect(searchDrills(DRILLS, 'passed from hand')).toEqual([]);
  });
});

describe('graceHandLine', () => {
  it('is said of every flam and drag rudiment with a grace note, and of nothing without one', () => {
    const said = DRILLS.filter((one) => graceHandLine(one) !== null).map((one) => one.key);
    expect(said).toEqual(expect.arrayContaining(['flam', 'flam-drag', 'drag', 'triple-ratamacue']));
    // The dragadiddle doubles its first note and has no grace note.
    for (const key of ['single-dragadiddle', 'single-paradiddle', 'multiple-bounce-roll']) {
      expect(drillOf(key)).not.toBeNull();
      expect(said).not.toContain(key);
    }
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
