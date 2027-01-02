import type { Drill } from '../drill';
import { drillBar, kitBeats } from '../drillTex';

/** A bar of plain eighth-note time, to lead into a fill. */
const TIME = drillBar(
  4,
  kitBeats(2, { hat: 'xx xx xx xx', snare: '.. x. .. x.', kick: 'x. .. xx ..' }),
);
/** The same with a crash on beat one, where the fill before it lands. */
const TIME_FROM_CRASH = drillBar(
  4,
  kitBeats(2, {
    crash: 'x. .. .. ..',
    hat: '.x xx xx xx',
    snare: '.. x. .. x.',
    kick: 'x. .. xx ..',
  }),
);
/** Half a bar of the same time, for the fills written two beats at a time. */
const HALF_TIME_BAR = drillBar(2, kitBeats(2, { hat: 'xx xx', snare: '.. x.', kick: 'x. ..' }));
const HALF_FROM_CRASH = drillBar(
  2,
  kitBeats(2, { crash: 'x. ..', hat: '.x xx', snare: '.. x.', kick: 'x. ..' }),
);

/** Hands and feet together: linear patterns, beats and fills. */
export const KIT: readonly Drill[] = [
  {
    key: 'linear-three',
    name: 'Right, left, kick',
    group: 'kit',
    trains: 'Passing a triplet between the hands and the foot.',
    how: 'One note at a time, all at the same volume. K is the kick. The second bar takes the hands to the toms.',
    startBpm: 70,
    beatsPerBar: 4,
    bars: [
      drillBar(
        4,
        kitBeats(
          3,
          { hat: 'x..'.repeat(4), snare: '.x.'.repeat(4), kick: '..x'.repeat(4) },
          'RLK'.repeat(4),
        ),
      ),
      drillBar(
        4,
        kitBeats(
          3,
          { floor: 'x..'.repeat(4), high: '.x.'.repeat(4), kick: '..x'.repeat(4) },
          'RLK'.repeat(4),
        ),
      ),
    ],
  },
  {
    key: 'linear-five',
    name: 'Fives across the beat',
    group: 'kit',
    trains: 'A five-note pattern that starts on the beat, then off it.',
    how: 'Right, left, right, left, kick, twice in a bar of five. The accent marks each start: first on the click, then between two clicks.',
    startBpm: 80,
    beatsPerBar: 5,
    bars: [
      drillBar(
        5,
        kitBeats(
          2,
          { hat: 'X.x.. X.x..', snare: '.x.x. .x.x.', kick: '....x ....x' },
          'RLRLK RLRLK',
        ),
      ),
      drillBar(
        5,
        kitBeats(
          2,
          { floor: 'X.x.. X.x..', high: '.x.x. .x.x.', kick: '....x ....x' },
          'RLRLK RLRLK',
        ),
      ),
    ],
  },
  {
    key: 'paradiddle-beat',
    name: 'Paradiddle beat',
    group: 'kit',
    trains: 'A paradiddle split between the hi-hat and snare.',
    how: 'Right hand on the hi-hat, left on the snare. Play the accents as the backbeat, and keep the notes in brackets very quiet.',
    startBpm: 65,
    beatsPerBar: 2,
    bars: ['x... ....', 'x.x. ....'].map((kick) =>
      drillBar(2, kitBeats(4, { hat: 'x.xx .x..', snare: '.g.. X.gg', kick }, 'RLRR LRLL')),
    ),
  },
  {
    key: 'hi-hat-foot',
    name: 'Hi-hat foot against a beat',
    group: 'kit',
    trains: 'A left foot that keeps its own time.',
    how: 'Play the beat on the ride. The hi-hat foot plays every click, then two and four, then the off-beats, then all the eighths.',
    startBpm: 65,
    beatsPerBar: 4,
    bars: ['x. x. x. x.', '.. x. .. x.', '.x .x .x .x', 'xx xx xx xx'].map((foot) =>
      drillBar(
        4,
        kitBeats(2, { ride: 'xx xx xx xx', snare: '.. x. .. x.', kick: 'x. .. x. ..', foot }),
      ),
    ),
  },
  {
    key: 'kick-on-every-sixteenth',
    name: 'Kick on every sixteenth',
    group: 'kit',
    trains: 'Placing the kick between steady hands.',
    how: 'The hands stay the same in all four bars. The kick starts on beats one and three and moves one sixteenth later each bar.',
    startBpm: 60,
    beatsPerBar: 4,
    bars: ['x...', '.x..', '..x.', '...x'].map((kick) =>
      drillBar(
        4,
        kitBeats(4, {
          hat: 'x.x. x.x. x.x. x.x.',
          snare: '.... x... .... x...',
          kick: `${kick} .... ${kick} ....`,
        }),
      ),
    ),
  },
  {
    key: 'rock-beat',
    name: 'Rock beat',
    group: 'kit',
    trains: 'Kick, snare and hi-hat landing as one.',
    how: 'Eighths on the hi-hat, snare on two and four. Where two parts share a beat, aim for one sound.',
    startBpm: 80,
    beatsPerBar: 4,
    bars: [
      TIME,
      drillBar(4, kitBeats(2, { hat: 'xx xx xx xx', snare: '.. x. .. x.', kick: 'x. .x x. ..' })),
    ],
  },
  {
    key: 'triple-kicks-eighths',
    name: 'Triple kicks in eighths',
    group: 'kit',
    trains: 'Three kicks in a row with one foot, evenly.',
    how: 'Eighths on the hi-hat, snare on two and four. After each snare the foot plays three in a row, across the bar line too. Make the third as loud as the first.',
    startBpm: 80,
    beatsPerBar: 4,
    bars: [
      drillBar(4, kitBeats(2, { hat: 'xx xx xx xx', snare: '.. x. .. x.', kick: 'xx .x xx .x' })),
    ],
  },
  {
    key: 'triple-kicks-sixteenths',
    name: 'Triple kicks in sixteenths',
    group: 'kit',
    trains: 'Three fast kicks in a row under steady hands.',
    how: 'The hands stay the same in both bars. The foot plays three sixteenths from beat one, then from beat three. Stay relaxed, and slow down if the third one fades.',
    startBpm: 60,
    beatsPerBar: 4,
    bars: ['xxx. .... x... ....', 'x... .... xxx. ....'].map((kick) =>
      drillBar(4, kitBeats(4, { hat: 'x.x. x.x. x.x. x.x.', snare: '.... x... .... x...', kick })),
    ),
  },
  {
    key: 'funk-beat',
    name: 'Funk beat with ghost notes',
    group: 'kit',
    trains: 'Loud and very quiet snare notes in one bar.',
    how: 'The notes in brackets are ghost notes: drop the stick from just above the head. Hit two and four hard.',
    startBpm: 65,
    beatsPerBar: 4,
    bars: [
      drillBar(
        4,
        kitBeats(4, {
          hat: 'x.x. x.x. x.x. x.x.',
          snare: '.... X..g .g.. X..g',
          kick: 'x.x. .... ..x. ....',
        }),
      ),
      drillBar(
        4,
        kitBeats(4, {
          hat: 'x.x. x.x. x.x. x.x.',
          snare: '.... X..g .... X..g',
          kick: 'x..x .... .xx. ....',
        }),
      ),
    ],
  },
  {
    key: 'shuffle',
    name: 'Shuffle',
    group: 'kit',
    trains: 'A steady long and short on the hi-hat.',
    how: 'Each beat is a triplet with its middle note left out. Lean on the click and keep the short note light.',
    startBpm: 80,
    beatsPerBar: 4,
    bars: ['x.. ... x.. ...', 'x.. ..x x.. ...'].map((kick) =>
      drillBar(4, kitBeats(3, { hat: 'x.x x.x x.x x.x', snare: '... x.. ... x..', kick })),
    ),
  },
  {
    key: 'half-time-shuffle',
    name: 'Half-time shuffle',
    group: 'kit',
    trains: 'Ghost notes inside a shuffle.',
    how: 'The left hand ghosts the middle of the triplet, and the one loud snare is on beat three. Learn the hands alone first.',
    startBpm: 65,
    beatsPerBar: 4,
    bars: [
      drillBar(
        4,
        kitBeats(3, {
          hat: 'x.x x.x x.x x.x',
          snare: '.g. .g. X.. .g.',
          kick: 'x.. ..x ... ..x',
        }),
      ),
    ],
  },
  {
    key: 'bossa-nova',
    name: 'Bossa nova',
    group: 'kit',
    trains: 'A two-bar side-stick pattern over steady feet.',
    how: 'Start with the feet, add the ride, then the side stick. Keep all of it soft.',
    startBpm: 80,
    beatsPerBar: 4,
    bars: ['s. .s .. s.', '.. s. .s ..'].map((snare) =>
      drillBar(
        4,
        kitBeats(2, {
          ride: 'xx xx xx xx',
          snare,
          kick: 'x. .x x. .x',
          foot: '.. x. .. x.',
        }),
      ),
    ),
  },
  {
    key: 'train-beat',
    name: 'Train beat',
    group: 'kit',
    trains: 'Accents inside constant sixteenths on the snare.',
    how: 'Alternate the hands on the snare and accent the off-beats. Keep every other note low, with the kick on each click.',
    startBpm: 80,
    beatsPerBar: 4,
    bars: [
      drillBar(
        4,
        kitBeats(
          4,
          { snare: 'xxXx xxXx xxXx xxXx', kick: 'x... x... x... x...' },
          'RLRL RLRL RLRL RLRL',
        ),
      ),
    ],
  },
  {
    key: 'fill-sixteenths-round-the-kit',
    name: 'Fill: sixteenths round the kit',
    group: 'kit',
    trains: 'Moving between drums without losing time.',
    how: 'Three bars of time, then four notes on each drum from the snare down. Come back in with a crash on beat one.',
    startBpm: 75,
    beatsPerBar: 4,
    bars: [
      TIME_FROM_CRASH,
      TIME,
      TIME,
      drillBar(
        4,
        kitBeats(
          4,
          {
            snare: 'xxxx .... .... ....',
            high: '.... xxxx .... ....',
            mid: '.... .... xxxx ....',
            floor: '.... .... .... xxxx',
          },
          'RLRL RLRL RLRL RLRL',
        ),
      ),
    ],
  },
  {
    key: 'fill-hands-and-kick',
    name: 'Fill: hands and kick in sixes',
    group: 'kit',
    trains: 'Right, left, kick at the speed of a fill.',
    how: 'Six beats of time, then two beats of right, left, kick. The right hand starts on the high tom and moves to the floor tom.',
    startBpm: 60,
    beatsPerBar: 2,
    bars: [
      HALF_FROM_CRASH,
      HALF_TIME_BAR,
      HALF_TIME_BAR,
      drillBar(
        2,
        kitBeats(
          6,
          {
            high: 'x..x.. ......',
            floor: '...... x..x..',
            snare: '.x..x. .x..x.',
            kick: '..x..x ..x..x',
          },
          'RLKRLK RLKRLK',
        ),
      ),
    ],
  },
  {
    key: 'six-stroke-round-the-kit',
    name: 'Six stroke roll round the kit',
    group: 'kit',
    trains: 'Accents on the toms, doubles on the snare.',
    how: 'Play it all on the snare first. Then move the accents: right hand to the floor tom, left to the high tom. The kick joins each right-hand accent.',
    startBpm: 50,
    beatsPerBar: 2,
    bars: [
      drillBar(2, kitBeats(6, { snare: 'XxxxxX XxxxxX' }, 'RLLRRL RLLRRL')),
      drillBar(
        2,
        kitBeats(
          6,
          {
            floor: 'X..... X.....',
            high: '.....X .....X',
            snare: '.xxxx. .xxxx.',
            kick: 'x..... x.....',
          },
          'RLLRRL RLLRRL',
        ),
      ),
    ],
  },
];
