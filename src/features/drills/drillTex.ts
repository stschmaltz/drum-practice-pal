/**
 * How drills are written (Unit 33): small helpers that turn a compact line of
 * strokes into alphaTex, and the whole score of a drill. Pure, with relative
 * imports only: the generator (`npm run drills`) runs this under node.
 *
 * A bar is built from parts that know how long they are, and `drillBar` throws
 * when they don't fill it, so a bar that doesn't add up can't be in the catalogue.
 */
import { DRILL_SCORE_BPM, type Drill } from './drill';

/** alphaTab's ticks to a quarter note. */
const QUARTER_TICKS = 960;

/**
 * The note values drills use: alphaTex's duration, the tuplet it belongs to
 * and how long it lasts. A `t` is a triplet (three in the time of two), `16s`
 * a sextuplet's sixteenth (six to a beat), `16q` a quintuplet's (five).
 */
const NOTE_VALUES = {
  '4': { duration: 4, ticks: QUARTER_TICKS },
  '8.': { duration: 8, dotted: true, ticks: (QUARTER_TICKS * 3) / 4 },
  '8': { duration: 8, ticks: QUARTER_TICKS / 2 },
  '16.': { duration: 16, dotted: true, ticks: (QUARTER_TICKS * 3) / 8 },
  '16': { duration: 16, ticks: QUARTER_TICKS / 4 },
  '32': { duration: 32, ticks: QUARTER_TICKS / 8 },
  '4t': { duration: 4, tuplet: 3, ticks: (QUARTER_TICKS * 2) / 3 },
  '8t': { duration: 8, tuplet: 3, ticks: QUARTER_TICKS / 3 },
  '16t': { duration: 16, tuplet: 3, ticks: QUARTER_TICKS / 6 },
  '16s': { duration: 16, tuplet: 6, ticks: QUARTER_TICKS / 6 },
  '16q': { duration: 16, tuplet: 5, ticks: QUARTER_TICKS / 5 },
} as const satisfies Record<
  string,
  { duration: number; ticks: number; dotted?: boolean; tuplet?: number }
>;

export type NoteValue = keyof typeof NOTE_VALUES;

/** Part of a bar: its alphaTex and how long it lasts. */
export interface BarPart {
  tex: string;
  ticks: number;
}

/** One beat (a note, a chord or a rest). Stems go up, as drum parts are written. */
function beatTex(notes: string, value: NoteValue, effects: readonly string[] = []): string {
  const spec: { duration: number; dotted?: boolean; tuplet?: number } = NOTE_VALUES[value];
  const all = [
    ...(spec.dotted ? ['d'] : []),
    ...(spec.tuplet ? [`tu ${spec.tuplet}`] : []),
    ...effects,
    ...(notes === 'r' ? [] : ['beam up']),
  ];
  return `${notes}.${spec.duration}${all.length > 0 ? ` {${all.join(' ')}}` : ''}`;
}

const lyric = (hand: string) => `lyrics "${hand}"`;

/**
 * A grace note before the beat: one is a flam, two are a drag. It carries no
 * sticking of its own, and is played much softer than the note it leads into
 * (`pp` against `f`, a third as loud), which is what makes it one.
 */
const GRACE = 'SnareHit.16 {gr bb dy pp beam up}';
/** The note a grace note leads into. alphaTex carries a dynamic on to what follows, so it is set back here. */
const AFTER_GRACE = 'dy f';

/** `>` accent; then `f` flam, `d` drag or `z` buzz; then the hand: R, L or B for both. Or `-`, a rest. */
const STROKE = /^(>?)([fdz]?)([RLB])$/;

/**
 * Strokes on the snare or pad, all of one value, with the sticking under each:
 * `strokes('16', '>R L R R >L R L L')`. A flam or a drag is named by its main
 * note's hand, so `fR` is a right flam.
 */
export function strokes(value: NoteValue, pattern: string): BarPart {
  const tokens = pattern.split(' ').filter((token) => token !== '');
  const beats = tokens.map((token) => {
    if (token === '-') return beatTex('r', value);
    const match = STROKE.exec(token);
    if (!match) throw new Error(`Not a stroke: "${token}" in "${pattern}"`);
    const [, accent, ornament, hand] = match;
    const graces = ornament === 'f' ? 1 : ornament === 'd' ? 2 : 0;
    const main = beatTex(accent ? 'SnareHit {ac}' : 'SnareHit', value, [
      // Three slashes: as many bounces as the stick gives.
      ...(ornament === 'z' ? ['tp 3'] : []),
      ...(graces > 0 ? [AFTER_GRACE] : []),
      lyric(hand!),
    ]);
    return [...Array.from({ length: graces }, () => GRACE), main].join(' ');
  });
  return { tex: beats.join(' '), ticks: tokens.length * NOTE_VALUES[value].ticks };
}

/** The same strokes from the other hand: every R an L and every L an R. */
export function otherHand(pattern: string): string {
  return pattern.replace(/[RL]/g, (hand) => (hand === 'R' ? 'L' : 'R'));
}

/** A function that keeps a pattern's hands as they are, or swaps every one of them. */
type HandChoice = (pattern: string) => string;

/**
 * What `write` gives from the right hand, then the same from the left: whole
 * bars, or the parts of one, for a pattern that has to be practised both ways.
 */
export function bothLeads<Written>(write: (hand: HandChoice) => Written[]): Written[] {
  return [...write((pattern) => pattern), ...write(otherHand)];
}

/** A line of the kit in `kitBeats`, and the note each of its marks is. */
const KIT_LINES = {
  crash: { x: 'CrashHighHit' },
  ride: { x: 'RideMiddle' },
  hat: { x: 'HiHatClosed', o: 'HiHatOpen' },
  high: { x: 'HighTomHit' },
  mid: { x: 'MidTomHit' },
  floor: { x: 'VeryLowTomHit' },
  snare: { x: 'SnareHit', g: 'SnareHit {g}', s: 'SnareSideStick' },
  kick: { x: 'KickHit' },
  foot: { x: 'PedalHiHatHit' },
} as const satisfies Record<string, Record<string, string>>;

export type KitLine = keyof typeof KIT_LINES;

/** How many equal steps a beat is cut into, and what a note that lasts n steps is written as. */
const STEP_VALUES: Record<number, readonly (NoteValue | null)[]> = {
  1: ['4'],
  2: ['8', '4'],
  3: ['8t', '4t', '4'],
  4: ['16', '8', '8.', '4'],
  6: ['16s', '8t', '8', '4t', null, '4'],
};

/**
 * Beats on the kit, drawn as a grid: one line of marks per drum or cymbal, a
 * mark per step, `steps` steps to a beat. `x` is a hit, `X` an accented one,
 * `.` nothing; the hi-hat has `o` for open, the snare `g` for a ghost note and
 * `s` for a side stick. `by` names what plays each step (R, L, B, or K for the
 * kick), drawn as the sticking. Spaces only help the eye.
 *
 * Marks on one step are one chord, and a note lasts until the next one or the
 * end of its beat, which keeps rests off the page.
 */
export function kitBeats(
  steps: 1 | 2 | 3 | 4 | 6,
  lines: Partial<Record<KitLine, string>>,
  by = '',
): BarPart {
  const rows = Object.entries(lines).map(([line, marks]) => ({
    line: line as KitLine,
    marks: marks.replaceAll(' ', ''),
  }));
  const length = rows[0]?.marks.length ?? 0;
  if (length === 0 || length % steps !== 0) {
    throw new Error(`A kit line of ${length} steps isn't whole beats of ${steps}`);
  }
  for (const { line, marks } of rows) {
    if (marks.length !== length) {
      throw new Error(`The ${line} line has ${marks.length} steps, not ${length}`);
    }
  }
  const hands = by.replaceAll(' ', '');
  if (hands !== '' && hands.length !== length) {
    throw new Error(`The sticking has ${hands.length} steps, not ${length}`);
  }

  const chordAt = (step: number): string[] =>
    rows.flatMap(({ line, marks }) => {
      const mark = marks[step]!;
      if (mark === '.') return [];
      const notes: Record<string, string> = KIT_LINES[line];
      const note = notes[mark.toLowerCase()];
      if (!note) throw new Error(`The ${line} line has no "${mark}"`);
      return [mark === mark.toLowerCase() ? note : `${note} {ac}`];
    });

  const beats: string[] = [];
  for (let start = 0; start < length; start += steps) {
    const hits = Array.from({ length: steps }, (_, step) => start + step).filter(
      (step) => chordAt(step).length > 0,
    );
    // A beat that nothing opens starts with a rest.
    const onsets = hits[0] === start ? hits : [start, ...hits];
    onsets.forEach((onset, index) => {
      const lasts = (onsets[index + 1] ?? start + steps) - onset;
      const value = STEP_VALUES[steps]?.[lasts - 1];
      if (!value) throw new Error(`No single note lasts ${lasts} of ${steps} steps`);
      const chord = chordAt(onset);
      const hand = hands[onset] ?? '.';
      if (chord.length === 0) beats.push(beatTex('r', value));
      else {
        const notes = chord.length === 1 ? chord[0]! : `(${chord.join(' ')})`;
        beats.push(beatTex(notes, value, hand === '.' ? [] : [lyric(hand)]));
      }
    });
  }
  return { tex: beats.join(' '), ticks: (length / steps) * QUARTER_TICKS };
}

/** Beats of silence in the written part; the click plays on. */
export function rests(beats: number): BarPart {
  return strokes('4', Array.from({ length: beats }, () => '-').join(' '));
}

/** A bar of `beats` quarter notes. Throws unless its parts fill it exactly. */
export function drillBar(beats: Drill['beatsPerBar'], ...parts: BarPart[]): string {
  const ticks = parts.reduce((sum, part) => sum + part.ticks, 0);
  // A sum of thirds and fifths of a beat: 960 divides by both, so this is exact.
  if (ticks !== beats * QUARTER_TICKS) {
    throw new Error(`A bar of ${beats} beats has ${ticks / QUARTER_TICKS} beats in it`);
  }
  return parts.map((part) => part.tex).join(' ');
}

/** A bar of strokes of one value. */
export function strokeBar(beats: Drill['beatsPerBar'], value: NoteValue, pattern: string): string {
  return drillBar(beats, strokes(value, pattern));
}

/** `pattern` written `times` times over. */
export function times(count: number, pattern: string): string {
  return Array.from({ length: count }, () => pattern).join(' ');
}

/**
 * The drill's whole score as alphaTex, written at `DRILL_SCORE_BPM`. That tempo
 * is kept off the page (the BPM set is the page's to say), and so are the track
 * name, the dynamics and the bar numbers, which say nothing in an exercise.
 */
export function drillScoreTex(drill: Drill): string {
  return [
    '\\hideDynamics',
    '\\singleTrackTrackNamePolicy hidden',
    '\\defaultBarNumberDisplay hide',
    `\\tempo (${DRILL_SCORE_BPM} hide)`,
    '\\track "Drill" \\instrument percussion \\clef neutral \\articulation defaults',
    `\\ts (${drill.beatsPerBar} 4)`,
    ...drill.bars.map((bar) => `${bar} |`),
  ].join('\n');
}

/**
 * `pattern` with an accent on the notes at `places` of every group of `size`,
 * counted from 1: `accented('R L R L', 4, [3])` accents each third sixteenth.
 */
export function accented(pattern: string, size: number, places: readonly number[]): string {
  return pattern
    .split(' ')
    .map((token, index) => (places.includes((index % size) + 1) ? `>${token}` : token))
    .join(' ');
}
