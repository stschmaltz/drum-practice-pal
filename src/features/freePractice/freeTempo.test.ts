import { describe, expect, it } from 'vitest';
import { clampSpeedRatio } from '@/features/player/speed';
import { FREE_BPM_MAX, FREE_BPM_MIN, SPEED_RATIO_MAX, SPEED_RATIO_MIN } from '@/lib/schema';
import { CLICK_SCORE_BPM } from './clickScore';
import {
  BPM_FINE_STEP,
  BPM_STEP,
  clampBpm,
  DEFAULT_FREE_BPM,
  nudgeBpm,
  parseBpm,
  ratioOfBpm,
} from './freeTempo';

describe('the BPM bounds', () => {
  it('are the speed ratio’s bounds over the click score’s tempo', () => {
    expect(FREE_BPM_MIN).toBe(SPEED_RATIO_MIN * CLICK_SCORE_BPM);
    expect(FREE_BPM_MAX).toBe(SPEED_RATIO_MAX * CLICK_SCORE_BPM);
    expect([FREE_BPM_MIN, FREE_BPM_MAX]).toEqual([30, 240]);
  });

  it('start at 120, and step by 5 and by 1', () => {
    expect([DEFAULT_FREE_BPM, BPM_STEP, BPM_FINE_STEP]).toEqual([120, 5, 1]);
  });
});

describe('ratioOfBpm', () => {
  /** The whole BPM the click plays at for a ratio: what the app itself never works out (a BPM is what was set). */
  const playedBpm = (ratio: number) => Math.round(ratio * CLICK_SCORE_BPM);

  it.each([
    [30, 0.25],
    [60, 0.5],
    [90, 0.75],
    [120, 1],
    [180, 1.5],
    [240, 2],
    [85, 0.708333],
    [105, 0.875],
    [106, 0.883333],
    [123, 1.025],
    [124, 1.033333],
  ])('%i BPM is a ratio of %f', (bpm, ratio) => {
    expect(ratioOfBpm(bpm)).toBe(ratio);
    expect(playedBpm(ratio)).toBe(bpm);
  });

  it('gives every whole BPM in the bounds back exactly, as a ratio the player takes', () => {
    for (let bpm = FREE_BPM_MIN; bpm <= FREE_BPM_MAX; bpm++) {
      const ratio = ratioOfBpm(bpm);
      expect(clampSpeedRatio(ratio)).toBe(ratio);
      expect(playedBpm(ratio)).toBe(bpm);
    }
  });

  it.each([
    [10, 0.25],
    [400, 2],
    [Number.NaN, 1],
  ])('a BPM of %s outside the bounds is the nearest end’s ratio', (bpm, ratio) => {
    expect(ratioOfBpm(bpm)).toBe(ratio);
  });
});

describe('clampBpm', () => {
  it.each([
    [120, 120],
    [119.5, 120],
    [119.4, 119],
    [29, 30],
    [0, 30],
    [-5, 30],
    [241, 240],
    [1000, 240],
    [Number.NaN, 120],
    [Number.POSITIVE_INFINITY, 120],
  ])('%s is %i', (bpm, clamped) => {
    expect(clampBpm(bpm)).toBe(clamped);
  });
});

describe('nudgeBpm', () => {
  it.each([
    [120, 5, 125],
    [120, -5, 115],
    [120, 1, 121],
    [120, -1, 119],
    [238, 5, 240],
    [240, 5, 240],
    [240, 1, 240],
    [32, -5, 30],
    [30, -5, 30],
    [30, -1, 30],
  ])('%i moved by %i is %i', (bpm, delta, next) => {
    expect(nudgeBpm(bpm, delta)).toBe(next);
  });
});

describe('parseBpm', () => {
  it.each([
    ['96', 96],
    [' 96 ', 96],
    ['132.4', 132],
    ['132.5', 133],
    ['96 bpm', 96],
    ['96BPM', 96],
    ['20', 30],
    ['500', 240],
  ])('"%s" is %i', (text, bpm) => {
    expect(parseBpm(text)).toBe(bpm);
  });

  it.each(['', '   ', 'fast', '0', '-90', '12a', 'bpm', '1e999', 'NaN'])(
    '"%s" is no tempo',
    (text) => {
      expect(parseBpm(text)).toBeNull();
    },
  );
});
