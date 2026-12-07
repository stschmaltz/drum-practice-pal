import { describe, expect, it } from 'vitest';
import type { BarTicks } from '@/features/player/barTicks';
import { beatAtTick } from './clickBeat';

describe('beatAtTick', () => {
  // Two bars of 4/4 from tick 0, then one of 7/8 (an eighth is 480 ticks).
  const bars: BarTicks[] = [
    { barIndex: 0, start: 0, end: 3840 },
    { barIndex: 1, start: 3840, end: 7680 },
    { barIndex: 2, start: 7680, end: 11040 },
  ];

  it.each([
    [0, 1],
    [959, 1],
    [960, 2],
    [1920, 3],
    [2880, 4],
    [3839, 4],
    [3840, 1],
    [5000, 2],
  ])('tick %i of a 4/4 bar is beat %i', (tick, beat) => {
    expect(beatAtTick(bars, tick, 4)).toBe(beat);
  });

  it.each([
    [7680, 1],
    [8159, 1],
    [8160, 2],
    [10560, 7],
    [11039, 7],
  ])('tick %i of the 7/8 bar is beat %i', (tick, beat) => {
    expect(beatAtTick(bars, tick, 7)).toBe(beat);
  });

  it('is nothing outside every bar, before the ticks are in, or with no beats to a bar', () => {
    expect(beatAtTick(bars, 11040, 4)).toBeNull();
    expect(beatAtTick(bars, -1, 4)).toBeNull();
    expect(beatAtTick([], 0, 4)).toBeNull();
    expect(beatAtTick(bars, 0, 0)).toBeNull();
    expect(beatAtTick([{ barIndex: 0, start: 10, end: 10 }], 10, 4)).toBeNull();
  });
});
