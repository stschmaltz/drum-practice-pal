import { clickSections, type FreeMeter } from '../clickScore.ts';

export interface Groove {
  key: string;
  name: string;
  style: string;
  meter: FreeMeter;
  bpm: number;
  bars: number;
  alphaTex: string;
}

type Parts = readonly [drums: string, bass: string, piano: string];
interface Arrangement extends Omit<Groove, 'bars' | 'alphaTex'> {
  music: readonly Parts[];
}

const commonTime = { beatsPerBar: 4, beatUnit: 4 };

// Read down each row as a bar of drums, matching bass line and piano comp.
// Each guide has a variation partway through and cues the return to one.
const hat = 'HiHatClosed';
const kick = '(KickHit HiHatClosed)';
const snare = '(SnareHit HiHatClosed)';
const crash = '(KickHit CrashHighHit)';
const ride = 'RideMiddle';
const rim = '(SnareSideStick HiHatClosed)';
const kickRim = '(KickHit SnareSideStick HiHatClosed)';
const kickSnare = '(KickHit SnareHit HiHatClosed)';
const kickRide = '(KickHit RideMiddle)';
const snareRide = '(SnareHit RideMiddle)';

function eighths(...hits: string[]): string {
  return hits.map((hit) => hit + '.8').join(' ');
}

function sixteenths(...hits: string[]): string {
  return hits.map((hit) => hit + '.16').join(' ');
}

// Write out the swing division so it survives export to Guitar Pro.
function swingPair(first: string, last: string): string {
  return first + '.4{tu 3} ' + last + '.8{tu 3}';
}

const rock = eighths(kick, hat, snare, hat, kick, kick, snare, hat);
const rockLift = eighths(crash, hat, snare, kick, hat, kick, snare, 'HiHatOpen');
const rockEnd = eighths(kick, hat, snare, kick, 'SnareHit', 'SnareHit', kick, 'HiHatOpen');
const funk = [
  sixteenths(kick, hat, hat, hat),
  sixteenths(snare, hat, kick, hat),
  sixteenths(hat, kick, hat, hat),
  sixteenths(snare, hat, 'HiHatOpen', hat),
].join(' ');
const funkAnswer = [
  sixteenths(kick, hat, hat, kick),
  sixteenths(snare, hat, hat, hat),
  sixteenths(kick, hat, hat, kick),
  sixteenths(snare, hat, hat, hat),
].join(' ');
const shuffleKick = swingPair(kick, hat);
const shuffleSnare = swingPair(snare, hat);
const shuffle = [shuffleKick, shuffleSnare, shuffleKick, shuffleSnare].join(' ');
const shuffleLift = [swingPair(crash, hat), shuffleSnare, swingPair(kick, kick), shuffleSnare].join(
  ' ',
);
const blues = eighths(
  kickRide,
  ride,
  ride,
  snareRide,
  ride,
  ride,
  kickRide,
  ride,
  ride,
  snareRide,
  ride,
  ride,
);
const bluesLift = eighths(
  crash,
  ride,
  ride,
  snareRide,
  ride,
  'RideBell',
  kickRide,
  ride,
  ride,
  snareRide,
  ride,
  'RideBell',
);
const pop = eighths(kick, hat, kickSnare, hat, kick, hat, kickSnare, 'HiHatOpen');
const drop = eighths(hat, 'HiHatOpen', hat, hat, kickRim, hat, hat, 'HiHatOpen');
const dropLift = eighths(hat, hat, hat, 'HiHatOpen', kickRim, hat, 'SnareSideStick', hat);
const bossaA = eighths(kickRim, hat, hat, kickRim, kick, hat, rim, kick);
const bossaB = eighths(kick, hat, rim, kick, rim, hat, hat, kick);
const skip = swingPair('(RideMiddle PedalHiHatHit)', ride);
const swing = [ride + '.4', skip, ride + '.4', skip].join(' ');
const swingLift = ['(KickHit RideBell).4', skip, swingPair(ride, 'SnareHit'), skip].join(' ');

function shuffleBass(root: string, fifth: string, sixth: string): string {
  return [
    swingPair(root, fifth),
    swingPair(sixth, fifth),
    swingPair(root, fifth),
    swingPair(sixth, fifth),
  ].join(' ');
}

function skank(chord: string): string {
  return eighths('r', chord, 'r', chord, 'r', chord, 'r', chord);
}

const arrangements: Arrangement[] = [
  {
    key: 'rock',
    name: 'Straight-eighths rock',
    style: 'Rock',
    bpm: 112,
    meter: commonTime,
    music: [
      [rock, 'D2.4 A2.4 D2.8 D2.8 F#2.4', '(A3 D4 F#4).2 r.8 (A3 D4 F#4).4 r.8'],
      [rock, 'G1.4 D2.4 G1.8 A1.8 B1.4', '(G3 B3 D4).2 (G3 B3 E4).2'],
      [rock, 'B1.4 F#2.4 B1.8 B1.8 D2.4', '(F#3 B3 D4).2 r.8 (F#3 B3 D4).4 r.8'],
      [rock, 'A1.4 E2.4 A1.8 G2.8 E2.4', '(E3 A3 D4).2 (E3 A3 C#4).2'],
      [rockLift, 'G1.4 D2.8 B1.4 D2.8 G2.4', '(G3 B3 D4).4 r.8 (G3 B3 D4).4 r.8 (G3 B3 E4).4'],
      [rock, 'D2.4 A2.4 D2.8 D2.8 C#2.4', '(A3 D4 F#4).2 (A3 D4 E4).2'],
      [rock, 'E2.4 B1.4 E2.8 F#2.8 G2.4', '(G3 B3 E4).2 (G3 B3 D4).2'],
      [rockEnd, 'A1.4 E2.8 A2.8 G2.4 C#2.4', '(A3 D4 E4).4 r.8 (G3 C#4 E4).8 r.2'],
    ],
  },
  {
    key: 'funk',
    name: 'Funk in E',
    style: 'Funk',
    bpm: 96,
    meter: commonTime,
    music: [
      [
        funk,
        'E1.4 r.8 B1.8 r.16 D2.8{d} E2.8 r.8',
        'r.8 (G#3 D4 F#4).8 r.4 r.16 (G#3 D4 F#4).8{d} r.4',
      ],
      [
        funk,
        'E1.4 r.8 B1.8 r.16 D2.8{d} G#1.8 B1.8',
        'r.4 r.8 (D4 F#4 G#4).8 r.4 (G#3 D4 F#4).8 r.8',
      ],
      [
        funkAnswer,
        'E1.8 r.16 E2.16 r.4 D2.8 r.16 B1.16 G#1.4',
        '(G#3 D4 F#4).8 r.8 r.4 r.8 (D4 F#4 G#4).8 r.4',
      ],
      [
        funk,
        'E1.4 r.8 B1.8 r.16 D2.8{d} E2.8 r.8',
        'r.4 (G#3 D4 F#4).8 r.8 r.4 r.8 (D4 F#4 G#4).8',
      ],
      [
        funkAnswer,
        'E2.8 r.16 B1.16 r.4 E1.8 r.16 D2.16 B1.4',
        'r.8 (B3 D4 G#4).8 r.4 (B3 D4 G#4).8 r.8 r.4',
      ],
      [
        funk,
        'E1.4 r.8 G#1.8 r.16 B1.8{d} D2.8 E2.8',
        'r.4 r.8 (D4 F#4 G#4).8 r.4 (G#3 D4 F#4).8 r.8',
      ],
      [
        funkAnswer,
        'E1.8 r.16 E2.16 r.4 D2.8 r.16 B1.16 G#1.4',
        '(G#3 D4 F#4).8 r.8 r.4 r.8 (D4 F#4 G#4).8 r.4',
      ],
      [rockEnd, 'E1.4 r.8 E2.8 D2.8 B1.8 G#1.8 F#1.8', '(G#3 D4 F#4).4 r.8 (B3 D4 G#4).8 r.2'],
    ],
  },
  {
    key: 'shuffle',
    name: '12-bar shuffle',
    style: 'Blues',
    bpm: 108,
    meter: commonTime,
    music: [
      [shuffle, shuffleBass('A1', 'E2', 'F#2'), '(G3 C#4 E4).2 (F#3 C#4 E4).2'],
      [shuffle, shuffleBass('D2', 'A2', 'B2'), '(F#3 C4 D4).2 (F#3 B3 D4).2'],
      [shuffle, shuffleBass('A1', 'E2', 'F#2'), '(G3 C#4 E4).2 (F#3 C#4 E4).2'],
      [shuffle, 'A1.4 C#2.4 E2.4 G2.4', '(G3 C#4 E4).4 r.4 (G3 C#4 E4).2'],
      [shuffleLift, shuffleBass('D2', 'A2', 'B2'), '(F#3 C4 D4).2 (F#3 B3 D4).2'],
      [shuffle, 'D2.4 F#2.4 A2.4 C3.4', '(F#3 C4 D4).4 r.4 (F#3 C4 D4).2'],
      [shuffle, shuffleBass('A1', 'E2', 'F#2'), '(G3 C#4 E4).2 (F#3 C#4 E4).2'],
      [shuffle, 'A1.4 B1.4 C#2.4 D2.4', '(G3 C#4 E4).4 r.4 (G3 C#4 F#4).2'],
      [shuffleLift, shuffleBass('E1', 'B1', 'C#2'), '(G#3 D4 E4).2 (G#3 C#4 E4).2'],
      [shuffle, shuffleBass('D2', 'A2', 'B2'), '(F#3 C4 D4).2 (F#3 B3 D4).2'],
      [shuffle, 'A1.4 E2.4 G2.4 F#2.4', '(G3 C#4 E4).2 (F#3 C4 D4).2'],
      [
        [
          shuffleKick,
          shuffleSnare,
          swingPair('SnareHit', 'SnareHit'),
          swingPair(kick, 'HiHatOpen'),
        ].join(' '),
        'E2.4 D2.4 B1.4 G#1.4',
        '(G#3 D4 E4).4 r.4 (G#3 D4 F#4).4 r.4',
      ],
    ],
  },
  {
    key: 'blues',
    name: 'Slow 12/8 blues',
    style: 'Blues',
    // Eighth-note clicks: a dotted-quarter pulse of 60, and room to play it from 15 to 80.
    bpm: 180,
    meter: { beatsPerBar: 12, beatUnit: 8 },
    music: [
      [blues, 'E1.4{d} B1.4{d} E2.4{d} F#2.4{d}', '(G3 B3 D4).2{d} (G3 B3 E4).2{d}'],
      [blues, 'A1.4{d} E2.4{d} G2.4{d} F#2.4{d}', '(G3 C4 E4).2{d} (A3 C4 E4).2{d}'],
      [blues, 'E2.4{d} D2.4{d} B1.4{d} G1.4{d}', '(G3 B3 E4).2{d} (G3 B3 D4).2{d}'],
      [blues, 'B1.4{d} F#2.4{d} D#2.4{d} B1.4{d}', '(A3 D#4 F#4).2{d} (A3 D#4 B4).2{d}'],
      [bluesLift, 'C2.4{d} E2.4{d} G2.4{d} B2.4{d}', '(G3 C4 E4).2{d} (G3 B3 E4).2{d}'],
      [blues, 'A1.4{d} C2.4{d} E2.4{d} G2.4{d}', '(G3 C4 E4).2{d} (A3 C4 E4).2{d}'],
      [bluesLift, 'E1.4{d} G1.4{d} A1.4{d} A#1.4{d}', '(G3 B3 E4).2{d} (G3 C4 E4).2{d}'],
      [
        eighths(
          kick,
          hat,
          hat,
          snare,
          hat,
          hat,
          kick,
          'SnareHit',
          'SnareHit',
          snare,
          hat,
          'HiHatOpen',
        ),
        'B1.4{d} F#2.4{d} A2.4{d} F#2.8 D#2.8 B1.8',
        '(A3 D#4 F#4).2{d} (A3 D#4 B4).4{d} r.4{d}',
      ],
    ],
  },
  {
    key: 'pop',
    name: 'Pop progression',
    style: 'Pop',
    bpm: 116,
    meter: commonTime,
    music: [
      [pop, 'C2.4 C3.4 G2.4 C2.4', '(G3 C4 E4).2 (G3 C4 D4).2'],
      [pop, 'G1.4 G2.4 D2.4 G1.4', '(G3 B3 D4).2 (G3 B3 E4).2'],
      [pop, 'A1.4 A2.4 E2.4 A1.4', '(A3 C4 E4).2 (G3 C4 E4).2'],
      [rockLift, 'F1.4 C2.4 F2.4 G2.4', '(A3 C4 F4).2 (G3 C4 F4).2'],
      [pop, 'C2.4 G2.8 C3.8 G2.4 E2.4', skank('(C4 E4 G4)')],
      [pop, 'G1.4 D2.8 G2.8 D2.4 B1.4', skank('(B3 D4 G4)')],
      [pop, 'A1.4 E2.8 A2.8 G2.4 E2.4', skank('(C4 E4 A4)')],
      [rockEnd, 'F1.4 C2.4 F2.8 E2.8 D2.8 B1.8', '(A3 C4 F4).4 r.8 (A3 D4 F4).8 r.2'],
    ],
  },
  {
    key: 'reggae',
    name: 'Reggae one-drop',
    style: 'Reggae',
    bpm: 80,
    meter: commonTime,
    music: [
      [drop, 'r.8 G1.4{d} D2.4 B1.8 r.8', skank('(B3 D4 G4)')],
      [drop, 'r.4 E2.8 D2.8 C2.4 G1.4', skank('(C4 E4 G4)')],
      [drop, 'r.8 G1.4{d} D2.4 B1.8 r.8', skank('(B3 D4 G4)')],
      [dropLift, 'r.4 A1.8 C2.8 D2.4 F#2.4', skank('(A3 D4 F#4)')],
      [dropLift, 'r.8 E2.4{d} B1.4 G1.8 r.8', skank('(B3 E4 G4)')],
      [drop, 'r.4 E2.8 D2.8 C2.4 G1.4', skank('(C4 E4 G4)')],
      [drop, 'r.8 B1.4{d} D2.4 G2.8 r.8', skank('(B3 D4 G4)')],
      [
        eighths(hat, hat, hat, hat, kickRim, 'SnareHit', 'SnareHit', 'HiHatOpen'),
        'r.8 D2.4{d} C2.8 A1.8 F#1.4',
        'r.8 (A3 C4 F#4).8 r.8 (A3 C4 F#4).8 r.2',
      ],
    ],
  },
  {
    key: 'bossa',
    name: 'Bossa nova',
    style: 'Latin',
    bpm: 124,
    meter: commonTime,
    music: [
      [bossaA, 'D2.4{d} A1.8 D2.4{d} A1.8', '(F3 C4 E4).4{d} (F3 C4 E4).4{d} (F3 A3 C4).4'],
      [bossaB, 'G1.4{d} D2.8 G1.4{d} D2.8', 'r.4 (F3 B3 E4).4 (F3 B3 D4).2'],
      [bossaA, 'C2.4{d} G1.8 C2.4{d} G1.8', '(E3 B3 D4).4{d} (E3 B3 D4).4{d} (E3 G3 B3).4'],
      [bossaB, 'A1.4{d} E2.8 A1.4{d} E2.8', 'r.4 (G3 C#4 F4).4 (G3 C#4 E4).2'],
      [bossaA, 'D2.4{d} A1.8 F2.4{d} E2.8', '(F3 C4 E4).4{d} (F3 C4 E4).4{d} (F3 A3 C4).4'],
      [bossaB, 'G1.4{d} D2.8 B1.4{d} D2.8', 'r.4 (F3 B3 D4).4 (F3 B3 E4).2'],
      [bossaA, 'C2.4{d} G1.8 E2.4{d} B1.8', '(E3 A3 D4).4{d} (E3 A3 D4).4{d} (E3 G3 B3).4'],
      [
        eighths(kick, hat, rim, kick, rim, 'SnareSideStick', hat, 'HiHatOpen'),
        'A1.4{d} E2.8 G2.4 E2.8 C#2.8',
        'r.4 (G3 C#4 E4).4 (G3 C#4 F4).4 r.4',
      ],
    ],
  },
  {
    key: 'swing',
    name: 'Jazz swing',
    style: 'Jazz',
    bpm: 140,
    meter: commonTime,
    music: [
      [swing, 'F1.4 A1.4 C2.4 E2.4', 'r.4 (A3 C4 E4).4 r.2'],
      [swing, 'D2.4 F#2.4 A2.4 G#2.4', swingPair('r', '(F#3 C4 E4)') + ' r.4 (F#3 C4 E4).2'],
      [swing, 'G2.4 F2.4 D2.4 B1.4', '(F3 A#3 D4).2 r.2'],
      [swingLift, 'C2.4 G1.4 A1.4 B1.4', 'r.4 (E3 A#3 D4).4 r.4 (E3 A#3 C4).4'],
      [swingLift, 'A1.4 C2.4 E2.4 D#2.4', 'r.4 (G3 C4 E4).2 r.4'],
      [swing, 'D2.4 A1.4 B1.4 F#1.4', '(F#3 C4 E4).2 r.4 (F#3 C4 D4).4'],
      [swing, 'G1.4 A#1.4 D2.4 C#2.4', 'r.4 (F3 A#3 D4).4 r.2'],
      [
        [
          ride + '.4',
          skip,
          swingPair('SnareHit', 'SnareHit'),
          swingPair('RideBell', 'KickHit'),
        ].join(' '),
        'C2.4 A#1.4 G1.4 E1.4',
        swingPair('r', '(E3 A#3 D4)') + ' r.4 (E3 A#3 C4).4 r.4',
      ],
    ],
  },
];

function sectionHeader(meter: FreeMeter, quarterTempo: number) {
  return '\\ts (' + meter.beatsPerBar + ' ' + meter.beatUnit + ') \\tempo ' + quarterTempo;
}

function section({ meter, bpm, music }: Arrangement): Parts {
  // In 12/8 the display counts eighths. alphaTab's tempo always counts quarters.
  const tempo = (bpm * 4) / meter.beatUnit;
  const header = sectionHeader(meter, tempo);
  const bars = (track: 0 | 1 | 2) => music.map((bar) => bar[track] + ' |').join('\n');
  return [header + '\n' + bars(0), bars(1), bars(2)];
}

function score(name: string, sections: readonly Parts[]): string {
  return [
    '\\title "' + name + '"',
    '\\track "Drums" \\instrument percussion \\clef neutral \\articulation defaults',
    ...sections.map(([drums]) => drums),
    '\\track "Bass" \\instrument 33',
    ...sections.map(([, bass]) => bass),
    '\\track "Electric piano" \\instrument 4',
    ...sections.map(([, , piano]) => piano),
  ].join('\n');
}

export const GROOVES: readonly Groove[] = arrangements.map((arrangement) => {
  const { music, ...info } = arrangement;
  return { ...info, bars: music.length, alphaTex: score(info.name, [section(arrangement)]) };
});

export function combinedScoreTex(): string {
  // Keep the existing click range on every track so a live switch only moves the loop.
  const clicks = clickSections().map(({ meter, startBar, endBar, quarterTempo }): Parts => {
    const rest = ('r.' + meter.beatUnit + ' ').repeat(meter.beatsPerBar) + '| ';
    const bars = rest.repeat(endBar - startBar + 1);
    const header = sectionHeader(meter, quarterTempo);
    return [header + '\n' + bars, bars, bars];
  });
  return score('Free practice', [...clicks, ...arrangements.map(section)]);
}
