import type { Drill } from '../drill';
import { bothLeads, drillBar, strokeBar, strokes, times, type BarPart } from '../drillTex';

const PLAIN_BAR = strokeBar(2, '16', times(4, 'R L'));

/**
 * A beat of sixteenths, right then left, with a diddle on the notes at
 * `places` (1 to 4): two thirty-seconds on one hand in the space of the note.
 */
function diddledBeat(places: readonly number[]): BarPart[] {
  return ['R', 'L', 'R', 'L'].map((hand, index) =>
    places.includes(index + 1) ? strokes('32', `${hand} ${hand}`) : strokes('16', hand),
  );
}

/** For each set of places: a bar of plain sixteenths, then the same bar with its diddles in. */
const diddleGrid = (sets: readonly (readonly number[])[]): string[] =>
  sets.flatMap((places) => [
    PLAIN_BAR,
    drillBar(2, ...diddledBeat(places), ...diddledBeat(places)),
  ]);

const ONE = [[1], [2], [3], [4]];
const TWO_TOGETHER = [
  [1, 2],
  [2, 3],
  [3, 4],
  [1, 4],
];
const TWO_APART = [
  [1, 3],
  [2, 4],
];
const THREE = [
  [1, 2, 3],
  [2, 3, 4],
  [1, 3, 4],
  [1, 2, 4],
];
const FOUR = [[1, 2, 3, 4]];

/** Doubles, and the diddle put in every place of a beat of sixteenths. */
export const DOUBLES: readonly Drill[] = [
  {
    key: 'doubles-in-sixteenths',
    name: 'Doubles in sixteenths',
    group: 'doubles',
    trains: 'A second stroke as loud as the first, from both hands.',
    how: 'Two strokes from each hand, all at one volume. The right hand leads the first bar and the left leads the second. Slow down if the second stroke fades.',
    startBpm: 70,
    beatsPerBar: 4,
    bars: ['R R L L', 'L L R R'].map((pair) => strokeBar(4, '16', times(4, pair))),
  },
  {
    key: 'one-diddle',
    name: 'One diddle in the beat',
    group: 'doubles',
    trains: 'A double on each sixteenth of the beat in turn.',
    how: 'A bar of plain sixteenths, then the same bar with one note doubled. The hands keep moving as they did in the plain bar.',
    startBpm: 60,
    beatsPerBar: 2,
    bars: diddleGrid(ONE),
  },
  {
    key: 'two-diddles-together',
    name: 'Two diddles, side by side',
    group: 'doubles',
    trains: 'A double from each hand, one straight after the other.',
    how: 'Plain sixteenths, then a pair of doubles that moves along the beat. In the last bar the pair goes over the click.',
    startBpm: 60,
    beatsPerBar: 2,
    bars: diddleGrid(TWO_TOGETHER),
  },
  {
    key: 'two-diddles-apart',
    name: 'Two diddles, one hand',
    group: 'doubles',
    trains: 'Doubles on one hand while the other plays singles.',
    how: 'First the right hand doubles every note, then the left. The hand on singles sets the pace.',
    startBpm: 60,
    beatsPerBar: 2,
    bars: diddleGrid(TWO_APART),
  },
  {
    key: 'three-diddles',
    name: 'Three diddles in the beat',
    group: 'doubles',
    trains: 'A roll with one single in it, in four places.',
    how: 'Three notes are doubled and one is not. Give the single its full length, so the doubles do not rush.',
    startBpm: 55,
    beatsPerBar: 2,
    bars: diddleGrid(THREE),
  },
  {
    key: 'all-fifteen-diddles',
    name: 'All fifteen, straight through',
    group: 'doubles',
    trains: 'Every way to put diddles in a beat, end to end.',
    how: 'One, two, three and then four diddles, with a plain bar before each. Pick a tempo you can hold to the end.',
    startBpm: 55,
    beatsPerBar: 2,
    bars: diddleGrid([...ONE, ...TWO_TOGETHER, ...TWO_APART, ...THREE, ...FOUR]),
  },
  {
    key: 'doubles-doubling-up',
    name: 'Doubles, doubling up',
    group: 'doubles',
    trains: 'Doubles from slow wrist strokes up to a roll.',
    how: 'Eighths, sixteenths, then thirty-seconds. Two wrist strokes at the slow end become a stroke and a finger at the fast end.',
    startBpm: 50,
    beatsPerBar: 2,
    bars: [
      strokeBar(2, '8', 'R R L L'),
      strokeBar(2, '8', 'R R L L'),
      strokeBar(2, '16', times(2, 'R R L L')),
      strokeBar(2, '16', times(2, 'R R L L')),
      strokeBar(2, '32', times(4, 'R R L L')),
      strokeBar(2, '32', times(4, 'R R L L')),
    ],
  },
  {
    key: 'doubles-second-stroke',
    name: 'Accent the second stroke',
    group: 'doubles',
    trains: 'A stronger second note in each double.',
    how: 'Play the first stroke low and snap the second with the fingers. Then play plain doubles and hear if they have evened out.',
    startBpm: 65,
    beatsPerBar: 4,
    bars: [strokeBar(4, '16', times(4, 'R >R L >L')), strokeBar(4, '16', times(4, 'R R L L'))],
  },
  {
    key: 'paradiddle-inversions',
    name: 'Four paradiddle stickings',
    group: 'doubles',
    trains: 'The paradiddle with its double in each place.',
    how: 'The double comes last, then first, then in the middle, then across the beat. Accent every click and keep the rest level.',
    startBpm: 65,
    beatsPerBar: 4,
    bars: [
      strokeBar(4, '16', times(2, '>R L R R >L R L L')),
      strokeBar(4, '16', times(2, '>R R L R >L L R L')),
      strokeBar(4, '16', times(2, '>R L L R >L R R L')),
      strokeBar(4, '16', times(2, '>R L R L >L R L R')),
    ],
  },
  {
    key: 'six-stroke-triplets',
    name: 'Six strokes in triplets',
    group: 'doubles',
    trains: 'The six stroke roll as even triplets, slow then fast.',
    how: 'Four beats of triplets, then four of sextuplets with the same sticking. The two accents sit side by side at the join.',
    startBpm: 55,
    beatsPerBar: 2,
    bars: [
      strokeBar(2, '8t', '>R L L R R >L'),
      strokeBar(2, '8t', '>R L L R R >L'),
      strokeBar(2, '16s', times(2, '>R L L R R >L')),
      strokeBar(2, '16s', times(2, '>R L L R R >L')),
    ],
  },
  {
    key: 'paradiddle-diddle-chain',
    name: 'Paradiddle-diddle chain',
    group: 'doubles',
    trains: 'Swapping the lead without leaving a gap.',
    how: 'Three paradiddle-diddles, then one double paradiddle to hand over to the other side.',
    startBpm: 50,
    beatsPerBar: 2,
    bars: bothLeads((hand) => [
      strokeBar(2, '16s', hand(times(2, '>R L R R L L'))),
      strokeBar(2, '16s', hand('>R L R R L L >R L R L R R')),
    ]),
  },
];
