import type { Drill } from '../drill';
import { drillBar, strokeBar, strokes, times } from '../drillTex';

/** The same bar for the right hand, then the left. */
const eachHand = (bar: (hand: 'R' | 'L') => string): string[] => [bar('R'), bar('L')];

/** One hand at a time: endurance and a matched stroke before the hands work together. */
export const HANDS: readonly Drill[] = [
  {
    key: 'three-on-a-hand',
    name: 'Three on a hand',
    group: 'hands',
    trains: 'Short threes on one hand, with a breath between them.',
    how: 'Two quick notes and a longer one on every beat. Stay loose, and let the stick rebound on the long note.',
    startBpm: 80,
    beatsPerBar: 4,
    bars: eachHand((hand) =>
      drillBar(
        4,
        ...Array.from({ length: 4 }, () => [
          strokes('16', `${hand} ${hand}`),
          strokes('8', hand),
        ]).flat(),
      ),
    ),
  },
  {
    key: 'four-on-a-hand',
    name: 'Four on a hand',
    group: 'hands',
    trains: 'Doubling the speed of one hand for a single beat.',
    how: 'A beat of eighths, then a beat of sixteenths, all on one hand. The sticks stay at the same height when the notes speed up.',
    startBpm: 75,
    beatsPerBar: 4,
    bars: eachHand((hand) =>
      drillBar(
        4,
        strokes('8', times(2, hand)),
        strokes('16', times(4, hand)),
        strokes('8', times(2, hand)),
        strokes('16', times(4, hand)),
      ),
    ),
  },
  {
    key: 'eight-on-a-hand',
    name: 'Eight on a hand',
    group: 'hands',
    trains: 'Two beats of sixteenths on one hand.',
    how: 'Two beats of eighths to relax, then two of sixteenths. Let the fingers help as the hand gets tired.',
    startBpm: 70,
    beatsPerBar: 4,
    bars: eachHand((hand) =>
      drillBar(4, strokes('8', times(4, hand)), strokes('16', times(8, hand))),
    ),
  },
  {
    key: 'twelve-on-a-hand',
    name: 'Twelve on a hand',
    group: 'hands',
    trains: 'Three beats of sixteenths on one hand.',
    how: 'One beat of eighths to reset, then three of sixteenths. Stop if the forearm tightens, and carry on slower.',
    startBpm: 65,
    beatsPerBar: 4,
    bars: eachHand((hand) =>
      drillBar(4, strokes('8', times(2, hand)), strokes('16', times(12, hand))),
    ),
  },
  {
    key: 'sixteen-on-a-hand',
    name: 'Sixteen on a hand',
    group: 'hands',
    trains: 'A whole bar of sixteenths on one hand.',
    how: 'One bar right, one bar left. The hand that is not playing should be resting, not gripping.',
    startBpm: 60,
    beatsPerBar: 4,
    bars: eachHand((hand) => strokeBar(4, '16', times(16, hand))),
  },
  {
    key: 'sixteen-on-a-hand-accents',
    name: 'Sixteen on a hand, accents on the beat',
    group: 'hands',
    trains: 'One accent and three low taps, without stopping the hand.',
    how: 'Throw the first note of each four and let the next three follow from its rebound, lower and lighter.',
    startBpm: 60,
    beatsPerBar: 4,
    bars: eachHand((hand) => strokeBar(4, '16', times(4, `>${hand} ${times(3, hand)}`))),
  },
  {
    key: 'hands-in-unison',
    name: 'Hands in unison',
    group: 'hands',
    trains: 'Matching the weaker hand to the stronger one.',
    how: 'Right alone, left alone, then both together for two bars. B means both hands, and they should sound like one stick.',
    startBpm: 80,
    beatsPerBar: 4,
    bars: ['R', 'L', 'B', 'B'].map((hand) =>
      drillBar(
        4,
        strokes('8', times(4, hand)),
        strokes('16', times(2, hand)),
        strokes('8', hand),
        strokes('16', times(2, hand)),
        strokes('8', hand),
      ),
    ),
  },
  {
    key: 'hand-to-hand-fours',
    name: 'Fours, hand to hand',
    group: 'hands',
    trains: 'Handing a run of sixteenths over without a bump.',
    how: 'Four on the right, four on the left. Nobody listening should hear where the hands change.',
    startBpm: 70,
    beatsPerBar: 4,
    bars: [strokeBar(4, '16', times(2, 'R R R R L L L L'))],
  },
  {
    key: 'eight-eight-sixteen',
    name: 'Eight, eight, sixteen',
    group: 'hands',
    trains: 'Making singles sound as even as one hand does.',
    how: 'Eight on the right, eight on the left, then sixteen from alternate hands. The second bar should sound just like the first.',
    startBpm: 65,
    beatsPerBar: 4,
    bars: [
      strokeBar(4, '16', `${times(8, 'R')} ${times(8, 'L')}`),
      strokeBar(4, '16', times(8, 'R L')),
    ],
  },
];
