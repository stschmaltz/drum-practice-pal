import { exerciseScale } from './scoreTheme';

describe('exerciseScale', () => {
  it.each([
    // The score box's width, and the height it may grow to, on each device.
    ['a phone', 358, 380, 1],
    ['a small phone: never smaller, whatever fits', 288, 256, 1],
    ['a tablet', 556, 708, 1.5],
    ['a laptop', 1152, 540, 2],
    ['a phone on its side, where two lines have to fit', 580, 234, 1.25],
  ])('%s: %i px wide, up to %i px tall', (_device, width, maxHeight, scale) => {
    expect(exerciseScale(width, maxHeight)).toBe(scale);
  });

  it('has no height to mind when the box has none set', () => {
    expect(exerciseScale(556)).toBe(1.5);
  });

  it('only grows with the width, in steps, and stops at twice', () => {
    let last = 0;
    const seen = new Set<number>();
    for (let width = 0; width <= 3000; width += 7) {
      const scale = exerciseScale(width);
      expect(scale).toBeGreaterThanOrEqual(last);
      seen.add(scale);
      last = scale;
    }
    expect([...seen]).toEqual([1, 1.25, 1.5, 1.75, 2]);
  });
});
