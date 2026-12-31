import type { Drill } from '../drill';
import { drillBar, strokeBar, strokes } from '../drillTex';

/** The four diddle rudiments. */
export const DIDDLES: readonly Drill[] = [
  {
    key: 'single-paradiddle',
    name: 'Single paradiddle',
    group: 'diddles',
    trains: 'Two singles and a double, with the lead swapping hands.',
    how: 'Accent the first note of each four and keep the other three low and even.',
    startBpm: 70,
    beatsPerBar: 4,
    bars: [strokeBar(4, '16', '>R L R R >L R L L >R L R R >L R L L')],
  },
  {
    key: 'double-paradiddle',
    name: 'Double paradiddle',
    group: 'diddles',
    trains: 'Four singles and a double, six notes to the beat.',
    how: 'Accent the first note of each six. The lead swaps on every beat.',
    startBpm: 50,
    beatsPerBar: 2,
    bars: [strokeBar(2, '16s', '>R L R L R R >L R L R L L')],
  },
  {
    key: 'triple-paradiddle',
    name: 'Triple paradiddle',
    group: 'diddles',
    trains: 'Six singles and a double over two beats.',
    how: 'One accent every two beats. Keep the double at the end as quiet as the singles before it.',
    startBpm: 70,
    beatsPerBar: 4,
    bars: [strokeBar(4, '16', '>R L R L R L R R >L R L R L R L L')],
  },
  {
    key: 'single-paradiddle-diddle',
    name: 'Single paradiddle-diddle',
    group: 'diddles',
    trains: 'Two singles and two doubles that stay on one lead.',
    how: 'The lead does not swap by itself. The long note at the end of every second bar hands it over.',
    startBpm: 55,
    beatsPerBar: 2,
    bars: [
      strokeBar(2, '16s', '>R L R R L L >R L R R L L'),
      drillBar(2, strokes('16s', '>R L R R L L'), strokes('4', '>R')),
      strokeBar(2, '16s', '>L R L L R R >L R L L R R'),
      drillBar(2, strokes('16s', '>L R L L R R'), strokes('4', '>L')),
    ],
  },
];
