import type { Drill } from '../drill';
import { drillBar, kitBeats, rests, strokeBar, times, type NoteValue } from '../drillTex';

/** Two beats of singles, alternating, for each value of the ladders below. */
const RUNGS: Record<'4' | '8' | '8t' | '16' | '16q' | '16s' | '32', string> = {
  '4': '>R >L',
  '8': times(2, '>R L'),
  '8t': '>R L R >L R L',
  '16': times(2, '>R L R L'),
  '16q': '>R L R L R >L R L R L',
  '16s': times(2, '>R L R L R L'),
  '32': times(2, '>R L R L R L R L'),
};

const rung = (value: keyof typeof RUNGS & NoteValue): string => strokeBar(2, value, RUNGS[value]);

/** Four beats with the same sixteenths of each beat played, alternate hands keeping their places. */
const sixteenths = (marks: string, by: string): string =>
  drillBar(4, kitBeats(4, { snare: marks.repeat(4) }, by.repeat(4)));

/** Where the notes fall against the click. */
export const TIMING: readonly Drill[] = [
  {
    key: 'subdivision-ladder',
    name: 'Subdivision ladder',
    group: 'timing',
    trains: 'Changing speed without moving the beat.',
    how: 'Two beats each of quarters, eighths, triplets, sixteenths, sextuplets and thirty-seconds, then back down. Accent the click all the way.',
    startBpm: 55,
    beatsPerBar: 2,
    bars: (['4', '8', '8t', '16', '16s', '32', '16s', '16', '8t', '8'] as const).map(rung),
  },
  {
    key: 'fours-fives-sixes',
    name: 'Fours, fives and sixes',
    group: 'timing',
    trains: 'Placing five even notes between four and six.',
    how: 'Say a five-syllable word to feel the fives, such as "hippopotamus". The lead swaps on each beat of five.',
    startBpm: 60,
    beatsPerBar: 2,
    bars: (['16', '16q', '16s', '16q'] as const).map(rung),
  },
  {
    key: 'on-and-off-the-beat',
    name: 'On the beat, off the beat',
    group: 'timing',
    trains: 'Playing in the gaps between clicks.',
    how: 'One bar on the click, one bar exactly between. Tap a foot on the click through both.',
    startBpm: 70,
    beatsPerBar: 4,
    bars: [
      drillBar(4, kitBeats(2, { snare: 'x. x. x. x.' }, 'R. L. R. L.')),
      drillBar(4, kitBeats(2, { snare: '.x .x .x .x' }, '.R .L .R .L')),
    ],
  },
  {
    key: 'one-sixteenth-at-a-time',
    name: 'One sixteenth at a time',
    group: 'timing',
    trains: 'Finding each sixteenth without playing the others.',
    how: 'Count "one e and a" aloud and play one of them in each bar. The "e" and the "a" are the hard ones.',
    startBpm: 60,
    beatsPerBar: 4,
    bars: [
      sixteenths('x...', 'R...'),
      sixteenths('.x..', '.L..'),
      sixteenths('..x.', '..R.'),
      sixteenths('...x', '...L'),
    ],
  },
  {
    key: 'one-sixteenth-missing',
    name: 'One sixteenth missing',
    group: 'timing',
    trains: 'Leaving a clean hole in a run of sixteenths.',
    how: 'The hands keep alternating, and one of them misses the drum on purpose. The hole moves along the beat every bar.',
    startBpm: 65,
    beatsPerBar: 4,
    bars: [
      sixteenths('.xxx', '.LRL'),
      sixteenths('x.xx', 'R.RL'),
      sixteenths('xx.x', 'RL.L'),
      sixteenths('xxx.', 'RLR.'),
    ],
  },
  {
    key: 'two-bars-in-two-bars-out',
    name: 'Two bars in, two bars out',
    group: 'timing',
    trains: 'Holding the time through a silence.',
    how: 'Play two bars, count two bars of rest, and come back in on beat one. The click keeps going, and tells you whether you did.',
    startBpm: 70,
    beatsPerBar: 4,
    bars: [
      strokeBar(4, '16', times(4, '>R L R L')),
      strokeBar(4, '16', times(4, '>R L R L')),
      drillBar(4, rests(4)),
      drillBar(4, rests(4)),
    ],
  },
  {
    key: 'three-over-two',
    name: 'Three over two',
    group: 'timing',
    trains: 'Three even notes in one hand against two in the other.',
    how: 'Right hand on the floor tom, left on the snare, or both on a pad. The left plays with the click while the right spreads three notes over it, then they swap.',
    startBpm: 60,
    beatsPerBar: 2,
    bars: [
      drillBar(2, kitBeats(3, { floor: 'x.x .x.', snare: 'x.. x..' }, 'B.R LR.')),
      drillBar(2, kitBeats(3, { floor: 'x.x .x.', snare: 'x.. x..' }, 'B.R LR.')),
      drillBar(2, kitBeats(3, { floor: 'x.. x..', snare: 'x.x .x.' }, 'B.L RL.')),
      drillBar(2, kitBeats(3, { floor: 'x.. x..', snare: 'x.x .x.' }, 'B.L RL.')),
    ],
  },
  {
    key: 'four-over-three',
    name: 'Four over three',
    group: 'timing',
    trains: 'Four even notes in one hand against three in the other.',
    how: 'Right hand on the floor tom, left on the snare, or both on a pad. The left plays with the click while the right plays every third sixteenth, then they swap.',
    startBpm: 60,
    beatsPerBar: 3,
    bars: [
      drillBar(
        3,
        kitBeats(4, { floor: 'x..x ..x. .x..', snare: 'x... x... x...' }, 'B..R L.R. LR..'),
      ),
      drillBar(
        3,
        kitBeats(4, { floor: 'x... x... x...', snare: 'x..x ..x. .x..' }, 'B..L R.L. RL..'),
      ),
    ],
  },
];
