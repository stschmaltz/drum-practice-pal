import type { Drill } from '../drill';
import { accented, strokeBar, times } from '../drillTex';

const SINGLES = times(8, 'R L');
const PARADIDDLES = times(2, 'R L R R L R L L');

/** Two heights: an accent from high, taps from low, and the change between them. */
export const ACCENTS: readonly Drill[] = [
  {
    key: 'one-accent-moved',
    name: 'One accent, four places',
    group: 'accents',
    trains: 'An accent on each sixteenth of the beat in turn.',
    how: 'The hands never stop alternating. Only the accent moves, from the beat to the last sixteenth.',
    startBpm: 70,
    beatsPerBar: 4,
    bars: [1, 2, 3, 4].map((place) => strokeBar(4, '16', accented(SINGLES, 4, [place]))),
  },
  {
    key: 'two-accents-moved',
    name: 'Two accents, six places',
    group: 'accents',
    trains: 'Every pair of accents a beat of sixteenths can hold.',
    how: 'One bar for each pair. Keep the two unaccented notes as low in the last bar as in the first.',
    startBpm: 65,
    beatsPerBar: 4,
    bars: [
      [1, 2],
      [2, 3],
      [3, 4],
      [1, 4],
      [1, 3],
      [2, 4],
    ].map((places) => strokeBar(4, '16', accented(SINGLES, 4, places))),
  },
  {
    key: 'triplet-accents-moved',
    name: 'Triplet accents, three places',
    group: 'accents',
    trains: 'An accent on each note of the triplet in turn.',
    how: 'Alternate the hands throughout. In every bar the accent swaps hands from one beat to the next.',
    startBpm: 75,
    beatsPerBar: 4,
    bars: [1, 2, 3].map((place) =>
      strokeBar(4, '8t', accented(times(2, 'R L R L R L'), 3, [place])),
    ),
  },
  {
    key: 'accent-tap',
    name: 'Accent and tap, one hand',
    group: 'accents',
    trains: 'Dropping from high to low, and lifting back up.',
    how: 'After the accent, stop the stick low for the tap. After the tap, lift for the next accent. Then swap which one is on the beat.',
    startBpm: 80,
    beatsPerBar: 4,
    bars: ['R', 'L'].flatMap((hand) =>
      [1, 2].map((place) => strokeBar(4, '8', accented(times(8, hand), 2, [place]))),
    ),
  },
  {
    key: 'one-hand-triplets',
    name: 'Triplets on one hand',
    group: 'accents',
    trains: 'Three notes from one arm movement.',
    how: 'Whip the accent down, let the second note bounce, and play the third as the arm comes back up.',
    startBpm: 65,
    beatsPerBar: 4,
    bars: ['R', 'L'].map((hand) => strokeBar(4, '8t', accented(times(12, hand), 3, [1]))),
  },
  {
    key: 'paradiddle-accents-moved',
    name: 'Paradiddle, accent moved',
    group: 'accents',
    trains: 'Control of every note in the paradiddle.',
    how: 'The sticking is the same in all four bars. The accent goes to the first note, the second, then each half of the double.',
    startBpm: 60,
    beatsPerBar: 4,
    bars: [1, 2, 3, 4].map((place) => strokeBar(4, '16', accented(PARADIDDLES, 4, [place]))),
  },
];
