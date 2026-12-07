import { describe, expect, it } from 'vitest';
import { TAP_FORGET_MS, TAP_WINDOW, tappedBpm, withTap } from './tapTempo';

/** A run of taps, each `gapMs` after the last, as the page would have gathered them. */
function tapsEvery(gapMs: number, count: number, from = 10_000): number[] {
  let taps: number[] = [];
  for (let index = 0; index < count; index++) taps = withTap(taps, from + index * gapMs);
  return taps;
}

describe('tappedBpm', () => {
  it('is nothing until there are two taps', () => {
    expect(tappedBpm([])).toBeNull();
    expect(tappedBpm([1000])).toBeNull();
  });

  it.each([
    [2000, 30],
    [1000, 60],
    [750, 80],
    [500, 120],
    [400, 150],
    [250, 240],
  ])('taps %i ms apart are %i BPM', (gapMs, bpm) => {
    expect(tappedBpm(tapsEvery(gapMs, 2))).toBe(bpm);
    expect(tappedBpm(tapsEvery(gapMs, 4))).toBe(bpm);
  });

  it('is the mean gap of the run, so one early tap doesn’t swing it', () => {
    // Gaps of 500, 480, 520: a mean of 500.
    expect(tappedBpm([0, 500, 980, 1500])).toBe(120);
    // Gaps of 600 and 400.
    expect(tappedBpm([0, 600, 1000])).toBe(120);
  });

  it('rounds to a whole BPM', () => {
    // 60000 / 510 = 117.6.
    expect(tappedBpm([0, 510])).toBe(118);
  });

  it('keeps inside the page’s bounds: a faster tap is 240', () => {
    expect(tappedBpm([0, 100])).toBe(240);
    expect(tappedBpm([0, 249])).toBe(240);
  });

  it('is nothing for taps in the same instant', () => {
    expect(tappedBpm([500, 500])).toBeNull();
    expect(tappedBpm([500, 500, 500])).toBeNull();
  });
});

describe('withTap', () => {
  it('starts a run with the first tap', () => {
    expect(withTap([], 1000)).toEqual([1000]);
  });

  it('carries the run on while taps keep coming', () => {
    expect(withTap([1000], 1500)).toEqual([1000, 1500]);
    expect(withTap([1000, 1500], 2000)).toEqual([1000, 1500, 2000]);
  });

  it('forgets the run after two seconds without a tap', () => {
    expect(TAP_FORGET_MS).toBe(2000);
    // Exactly two seconds is still the run: 30 BPM, the page's floor.
    expect(withTap([1000, 1500], 3500)).toEqual([1000, 1500, 3500]);
    expect(withTap([1000, 1500], 3501)).toEqual([3501]);
    expect(tappedBpm(withTap([1000, 1500], 3501))).toBeNull();
  });

  it('a tap long after the last is never read as one very slow beat', () => {
    const taps = withTap(tapsEvery(500, 4), 60_000);
    expect(taps).toEqual([60_000]);
  });

  it('starts again when the clock goes back', () => {
    expect(withTap([1000, 1500], 1200)).toEqual([1200]);
  });

  it('keeps only the latest taps, so a change of tempo is followed', () => {
    const steady = tapsEvery(500, 12);
    expect(steady).toHaveLength(TAP_WINDOW);
    expect(tappedBpm(steady)).toBe(120);

    // Four slow taps after a fast run: within a window's taps the slow tempo is all it reads.
    let taps = tapsEvery(250, 6, 0);
    const last = taps.at(-1)!;
    for (let index = 1; index <= TAP_WINDOW - 1; index++) taps = withTap(taps, last + index * 1000);
    expect(tappedBpm(taps)).toBe(60);
  });

  it('never changes the run it was given', () => {
    const taps = [1000, 1500];
    withTap(taps, 2000);
    expect(taps).toEqual([1000, 1500]);
  });
});
