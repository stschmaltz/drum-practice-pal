import { describe, expect, it } from 'vitest';
import { CLICK_SCORE_BPM } from '@/features/freePractice/clickScore';
import { DEFAULT_PLAYER_OPTIONS } from '@/features/player/playerOptions';
import { DRILL_KEY_MAX_LENGTH, DRILL_KEY_PATTERN, FREE_BPM_MAX, FREE_BPM_MIN } from '@/lib/schema';
import { DRILLS } from './catalogue';
import { DRILL_GROUPS, DRILL_SCORE_BPM } from './drill';
import { drillGroupName } from './drillList';
import { drillName, GONE_DRILL_NAME } from './drillNames';
import { drillPlayerOptions, isDrillSilent } from './drillPlayer';

describe('drillPlayerOptions', () => {
  it('has the click on and the written part silent, whatever the account’s settings', () => {
    const options = drillPlayerOptions(
      { ...DEFAULT_PLAYER_OPTIONS, metronomeOn: false, drumsMuted: false, metronomeVolume: 0.3 },
      60,
    );
    expect(options).toMatchObject({
      metronomeOn: true,
      drumsMuted: true,
      metronomeVolume: 0.3,
      speedRatio: 0.5,
    });
  });

  it('counts in as many bars as the account says, at a start only', () => {
    const options = drillPlayerOptions(
      { ...DEFAULT_PLAYER_OPTIONS, countInBars: 2, countInMode: 'every_repeat' },
      60,
    );
    expect(options).toMatchObject({ countInBars: 2, countInMode: 'start' });
  });

  it('works a BPM out over the click score’s tempo, which is the one drills are written at', () => {
    expect(DRILL_SCORE_BPM).toBe(CLICK_SCORE_BPM);
  });
});

describe('isDrillSilent', () => {
  it.each([
    ['the click heard', 0.8, true, false],
    ['the click at its quietest step', 0.05, true, false],
    ['the click at 0 and the part heard', 0, false, false],
    ['both heard', 0.8, false, false],
    ['the click at 0 and the part silent', 0, true, true],
  ])('%s', (_name, metronomeVolume, drumsMuted, silent) => {
    const none = { backing: null, backingVolume: 1 };
    expect(isDrillSilent({ metronomeVolume, drumsMuted, ...none })).toBe(silent);
  });

  it.each([
    ['the click at 0 under a band that is heard', 0, 0.5, false],
    ['the click at 0 and the band at 0', 0, 0, true],
    ['the click heard and the band at 0', 0.8, 0, false],
  ])('%s', (_name, metronomeVolume, backingVolume, silent) => {
    const band = { backing: 'rock', backingVolume };
    expect(isDrillSilent({ metronomeVolume, drumsMuted: true, ...band })).toBe(silent);
  });
});

describe('the catalogue, as this app uses it', () => {
  it('has keys the database takes, a name for each and a tempo the screen can open at', () => {
    expect(DRILLS.length).toBeGreaterThan(40);
    for (const drill of DRILLS) {
      expect(drill.key).toMatch(DRILL_KEY_PATTERN);
      expect(drill.key.length, drill.key).toBeLessThanOrEqual(DRILL_KEY_MAX_LENGTH);
      expect(drillName(drill.key)).toBe(drill.name);
      expect(drill.startBpm, drill.key).toBeGreaterThanOrEqual(FREE_BPM_MIN);
      expect(drill.startBpm, drill.key).toBeLessThanOrEqual(FREE_BPM_MAX);
    }
    expect(new Set(DRILLS.map((drill) => drill.key)).size).toBe(DRILLS.length);
  });

  it('names every group, and says so of a drill it doesn’t have', () => {
    for (const group of DRILL_GROUPS) expect(drillGroupName(group.key)).toBe(group.name);
    expect(drillName('a-drill-from-later')).toBe(GONE_DRILL_NAME);
    expect(drillName('')).toBe(GONE_DRILL_NAME);
  });
});
