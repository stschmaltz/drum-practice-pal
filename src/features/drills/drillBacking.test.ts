import { GROOVES } from '@/features/freePractice/grooves/catalogue';
import { DRILLS, drillOf } from './catalogue';
import type { Drill } from './drill';
import {
  backingsFor,
  forgetBacking,
  openingBacking,
  rememberBacking,
  type BandChoice,
} from './drillBacking';
import { drillBar, strokeBar, strokes } from './drillTex';

const keysFor = (drill: Drill) => backingsFor(drill).map((groove) => groove.key);
const keysOf = (key: string) => keysFor(drillOf(key)!);

const EVEN = ['rock', 'funk', 'pop', 'reggae', 'bossa'];
const SWUNG = ['shuffle', 'swing'];

/** A drill of these bars; the rest of it is nobody's business here. */
const drillWith = (beatsPerBar: Drill['beatsPerBar'], ...bars: string[]): Drill => ({
  ...DRILLS[0]!,
  beatsPerBar,
  bars,
});

describe('backingsFor', () => {
  it('has the bands that divide the beat as the drill does', () => {
    expect(keysOf('single-paradiddle')).toEqual(EVEN);
    expect(keysOf('double-stroke-open-roll')).toEqual(EVEN);
    expect(keysOf('triplet-singles')).toEqual(SWUNG);
    expect(keysOf('shuffle')).toEqual(SWUNG);
    // Six to a beat has a note halfway and one two thirds along, and a flam on each beat neither.
    for (const key of ['double-paradiddle', 'flam', 'drag']) {
      expect(keysOf(key).sort(), key).toEqual([...EVEN, ...SWUNG].sort());
    }
    // Sixteenths and sextuplets, or a half beat in sixteenth triplets: halfway is all they share.
    expect(keysOf('sixteenths-to-sextuplets')).toEqual(EVEN);
    expect(keysOf('single-stroke-four')).toEqual(EVEN);
  });

  it('puts 2/4 under a band in 4/4, and nothing under 3/4 or 5/4', () => {
    expect(keysOf('flam-tap')).toEqual(EVEN);
    expect(drillOf('flam-tap')!.beatsPerBar).toBe(2);
    for (const drill of DRILLS) {
      if (drill.beatsPerBar === 3 || drill.beatsPerBar === 5)
        expect(keysFor(drill), drill.key).toEqual([]);
    }
    // Four bars of three are three bars of four, and the accents still fall apart.
    const waltz = strokeBar(3, '8', 'R L R L R L');
    expect(keysFor(drillWith(3, waltz, waltz, waltz, waltz))).toEqual([]);
  });

  it('has none for a round that would begin halfway through the band’s bar every other time', () => {
    const bar = strokeBar(2, '16', 'R L R L R L R L');
    expect(keysFor(drillWith(2, bar))).toEqual(EVEN);
    expect(keysFor(drillWith(2, bar, bar))).toEqual(EVEN);
    expect(keysFor(drillWith(2, bar, bar, bar))).toEqual([]);
  });

  it('has none for a drill that goes between twos and threes, or cuts a beat in five', () => {
    const both = drillBar(2, strokes('8', 'R L'), strokes('8t', 'R L R'));
    expect(keysFor(drillWith(2, both))).toEqual([]);
    for (const key of ['subdivision-ladder', 'fours-fives-sixes']) expect(keysOf(key)).toEqual([]);
  });

  it('never has the 12/8, whose clicks are eighths, and has every other band for some drill', () => {
    const offered = new Set(DRILLS.flatMap(keysFor));
    expect([...offered].sort()).toEqual(
      GROOVES.map((groove) => groove.key)
        .filter((key) => key !== 'blues')
        .sort(),
    );
  });
});

describe('the last choice', () => {
  beforeEach(forgetBacking);

  const open = (key: string): BandChoice => openingBacking(backingsFor(drillOf(key)!));

  it('is none at first, the band’s drums off', () => {
    expect(open('single-paradiddle')).toEqual({ key: null, drums: false, volume: 1 });
  });

  it('is there on the next drill it fits, and still there after one it doesn’t', () => {
    rememberBacking({ key: 'funk', drums: true, volume: 0.3 });
    expect(open('flam-tap')).toEqual({ key: 'funk', drums: true, volume: 0.3 });
    expect(open('triplet-singles').key).toBeNull();
    expect(open('four-over-three').key).toBeNull();
    expect(open('single-paradiddle').key).toBe('funk');
  });

  it('is none again once None is chosen', () => {
    rememberBacking({ key: 'funk', drums: false, volume: 1 });
    rememberBacking({ key: null, drums: false, volume: 1 });
    expect(open('single-paradiddle').key).toBeNull();
  });
});
