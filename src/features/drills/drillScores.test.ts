import { readFileSync } from 'node:fs';
import { DRILLS } from './catalogue';
import { drillScoreBytes } from './drillScores';

describe('drillScoreBytes', () => {
  it('has every drill’s file, byte for byte as committed', () => {
    for (const { key } of DRILLS) {
      const file = readFileSync(`src/features/drills/scores/${key}.gp`);
      expect(Buffer.from(drillScoreBytes(key)!).equals(file), key).toBe(true);
    }
  });

  it('gives the same array each time, so a drill opened again is not decoded again', () => {
    expect(drillScoreBytes('flam')).toBe(drillScoreBytes('flam'));
  });

  it('gives null for a drill the app does not have', () => {
    expect(drillScoreBytes('no-such-drill')).toBeNull();
    expect(drillScoreBytes('../click')).toBeNull();
  });
});
