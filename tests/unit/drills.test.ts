// @vitest-environment node
// Unit 33: the drills' Guitar Pro files. They are committed (built by
// `npm run drills`) and the screens read names, meters and tempos from the
// catalogue, so this is what keeps the two in step. It is also where the
// rudiments are checked against stickings written out by hand here, not taken
// from the catalogue: a wrong hand or accent in either place fails.
import { existsSync, readdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import * as alphaTab from '@coderline/alphatab';
import { DRILLS, drillOf, drillsInGroup } from '../../src/features/drills/catalogue.ts';
import { DRILL_GROUPS, DRILL_SCORE_BPM, type Drill } from '../../src/features/drills/drill.ts';
import { drillScoreTex } from '../../src/features/drills/drillTex.ts';
import { barMeters } from '../../src/features/player/countIn.ts';
import { barStartTempos } from '../../src/features/player/tempo.ts';
import { drumTrackIndex, loadScoreFile, playedBars } from './score-helpers.ts';

const directory = fileURLToPath(new URL('../../src/features/drills/scores/', import.meta.url));
const fileOf = (drill: Drill) => `${directory}${drill.key}.gp`;
const QUARTER_TICKS = 960;
const { GraceType, AccentuationType } = alphaTab.model;

const scores = new Map(DRILLS.map((drill) => [drill.key, loadScoreFile(fileOf(drill))]));
const scoreOf = (drill: Drill) => scores.get(drill.key)!;

function beatsByBar(score: alphaTab.model.Score): alphaTab.model.Beat[][] {
  return score.tracks[0]!.staves[0]!.bars.map((bar) => bar.voices[0]!.beats);
}

const isGrace = (beat: alphaTab.model.Beat) => beat.graceType !== GraceType.None;

/** "16", "8.", "8t" (triplet), "16s" (sextuplet), "16q" (quintuplet). */
function valueOf(beat: alphaTab.model.Beat): string {
  const tuplet: Record<number, string> = { 3: 't', 5: 'q', 6: 's' };
  const suffix = beat.hasTuplet ? (tuplet[beat.tupletNumerator] ?? '?') : '';
  return `${beat.duration}${'.'.repeat(beat.dots)}${suffix}`;
}

/**
 * A bar as a drummer would write its sticking out: "16 >lR L R R", with each
 * change of note value named. `l` or `r` before a hand is a grace note, twice
 * for a drag, `>` an accent, `~` a buzz and `-` a rest.
 */
function written(beats: readonly alphaTab.model.Beat[]): string {
  const words: string[] = [];
  let value = '';
  let graces = 0;
  for (const beat of beats) {
    if (isGrace(beat)) {
      graces += 1;
      continue;
    }
    if (valueOf(beat) !== value) {
      value = valueOf(beat);
      words.push(value);
    }
    const hand = beat.lyrics?.[0] ?? (beat.isRest ? '-' : '?');
    const accent = beat.notes.some((note) => note.accentuated !== AccentuationType.None);
    const grace = (hand === 'R' ? 'l' : 'r').repeat(graces);
    words.push(`${accent ? '>' : ''}${beat.isTremolo ? '~' : ''}${grace}${hand}`);
    graces = 0;
  }
  return words.join(' ');
}

/** The MIDI key a note of a loaded file plays: which drum or cymbal it is. */
function soundOf(note: alphaTab.model.Note): number {
  const { percussionArticulations } = note.beat.voice.bar.staff.track;
  return percussionArticulations[note.percussionArticulation]!.outputMidiNumber;
}

/** Everything a drill's page shows or plays, note by note, to compare two readings of it. */
function reading(score: alphaTab.model.Score) {
  return beatsByBar(score).map((beats) => ({
    written: written(beats),
    notes: beats.map((beat) => ({
      grace: isGrace(beat),
      ghosts: beat.notes.map((note) => note.isGhost),
      sounds: beat.notes.map(soundOf).sort(),
    })),
  }));
}

/** The 40 international rudiments by family and usual name, every bar as it must read. */
const RUDIMENTS: Record<'rolls' | 'diddles' | 'flams' | 'drags', Record<string, string[]>> = {
  rolls: {
    'Single stroke roll': ['16 R L R L R L R L R L R L R L R L'],
    'Single stroke four': ['16t R L R 8 L 16t R L R 8 L', '16t L R L 8 R 16t L R L 8 R'],
    'Single stroke seven': ['16s R L R L R L 4 R', '16s L R L R L R 4 L'],
    'Multiple bounce roll': ['8 ~R ~L ~R ~L ~R ~L ~R ~L'],
    'Triple stroke roll': ['8t R R R L L L R R R L L L'],
    'Double stroke open roll': ['32 R R L L R R L L R R L L R R L L'],
    'Five stroke roll': ['32 R R L L 8 >R 32 L L R R 8 >L'],
    'Six stroke roll': [
      '16 >R 32 L L R R 16 >L >R 32 L L R R 16 >L',
      '16 >R 32 L L R R 16 >L 4 >R',
      '16 >L 32 R R L L 16 >R >L 32 R R L L 16 >R',
      '16 >L 32 R R L L 16 >R 4 >L',
    ],
    'Seven stroke roll': ['16 - 32 R R L L R R 4 >L', '16 - 32 L L R R L L 4 >R'],
    'Nine stroke roll': ['32 R R L L R R L L 4 >R', '32 L L R R L L R R 4 >L'],
    'Ten stroke roll': ['32 R R L L R R L L 8 >R >L', '32 L L R R L L R R 8 >L >R'],
    'Eleven stroke roll': ['8. - 32 R R L L R R L L R R 4 >L', '8. - 32 L L R R L L R R L L 4 >R'],
    'Thirteen stroke roll': ['32 R R L L R R L L R R L L 8 >R', '32 L L R R L L R R L L R R 8 >L'],
    'Fifteen stroke roll': [
      '16 - 32 R R L L R R L L R R L L R R 4 >L',
      '16 - 32 L L R R L L R R L L R R L L 4 >R',
    ],
    'Seventeen stroke roll': [
      '32 R R L L R R L L R R L L R R L L 4 >R',
      '32 L L R R L L R R L L R R L L R R 4 >L',
    ],
  },
  diddles: {
    'Single paradiddle': ['16 >R L R R >L R L L >R L R R >L R L L'],
    'Double paradiddle': ['16s >R L R L R R >L R L R L L'],
    'Triple paradiddle': ['16 >R L R L R L R R >L R L R L R L L'],
    'Single paradiddle-diddle': [
      '16s >R L R R L L >R L R R L L',
      '16s >R L R R L L 4 >R',
      '16s >L R L L R R >L R L L R R',
      '16s >L R L L R R 4 >L',
    ],
  },
  flams: {
    Flam: ['4 lR rL lR rL'],
    'Flam accent': ['8t >lR L R >rL R L'],
    'Flam tap': ['16 >lR R >rL L >lR R >rL L'],
    Flamacue: ['16 lR >L R L 4 lR', '16 rL >R L R 4 rL'],
    'Flam paradiddle': ['16 >lR L R R >rL R L L'],
    'Single flammed mill': ['16 >lR R L R >rL L R L'],
    'Flam paradiddle-diddle': ['16s >lR L R R L L >rL R L L R R'],
    Pataflafla: [
      '16 >lR L R >rL >lR L R >rL',
      '16 >lR L R >rL 4 >lR',
      '16 >rL R L >lR >rL R L >lR',
      '16 >rL R L >lR 4 >rL',
    ],
    'Swiss army triplet': [
      '8t >lR R L >lR R L',
      '8t >lR R L 4 >lR',
      '8t >rL L R >rL L R',
      '8t >rL L R 4 >rL',
    ],
    'Inverted flam tap': ['16 >lR L >rL R >lR L >rL R'],
    'Flam drag': ['4t >lR 8t L L 4t R', '4t >rL 8t R R 4t L'],
  },
  drags: {
    Drag: ['4 llR rrL llR rrL'],
    'Single drag tap': ['8 llR >L rrL >R'],
    'Double drag tap': ['8t llR llR >L rrL rrL >R'],
    'Lesson 25': ['16 llR L 8 >R 16 llR L 8 >R', '16 rrL R 8 >L 16 rrL R 8 >L'],
    'Single dragadiddle': ['32 >R R 16 L R R 32 >L L 16 R L L'],
    'Drag paradiddle no. 1': ['4t >R 8t llR L R R', '4t >L 8t rrL R L L'],
    'Drag paradiddle no. 2': ['8 >R llR 16 llR L R R', '8 >L rrL 16 rrL R L L'],
    'Single ratamacue': ['8t llR L R 4 >L', '8t rrL R L 4 >R'],
    'Double ratamacue': ['4 llR 8t llR L R 4 >L', '4 rrL 8t rrL R L 4 >R'],
    'Triple ratamacue': ['4 llR llR 8t llR L R 4 >L', '4 rrL rrL 8t rrL R L 4 >R'],
  },
};

/** One test of a rule every drill keeps, naming the drill that breaks it. */
function everyDrill(rule: string, check: (drill: Drill) => void) {
  it(`every drill ${rule}`, () => {
    for (const drill of DRILLS) {
      try {
        check(drill);
      } catch (error) {
        throw new Error(drill.key, { cause: error });
      }
    }
  });
}

describe('the catalogue', () => {
  it('gives every drill a key of its own that an address and the database can hold', () => {
    const keys = DRILLS.map((drill) => drill.key);
    expect(new Set(keys).size).toBe(keys.length);
    for (const key of keys) {
      expect(key).toMatch(/^[a-z0-9]+(-[a-z0-9]+)*$/);
      expect(key.length).toBeLessThanOrEqual(64);
    }
    const names = DRILLS.map((drill) => drill.name);
    expect(new Set(names).size).toBe(names.length);
  });

  it('has drills in every group, listed group by group in the order of DRILL_GROUPS', () => {
    const inOrder = DRILL_GROUPS.flatMap((group) => drillsInGroup(group.key));
    expect(inOrder).toEqual(DRILLS);
    for (const group of DRILL_GROUPS) {
      expect(drillsInGroup(group.key).length, group.name).toBeGreaterThan(0);
    }
  });

  it('finds a drill by its key, and nothing for one it lacks', () => {
    for (const drill of DRILLS) expect(drillOf(drill.key)).toBe(drill);
    expect(drillOf('no-such-drill')).toBeNull();
    expect(drillOf('')).toBeNull();
  });

  everyDrill('says what it trains and how to play it, briefly', (drill) => {
    expect(drill.trains.length).toBeLessThanOrEqual(70);
    const sentences = drill.how.split(/(?<=[.?!])\s+/);
    expect(sentences.length).toBeLessThanOrEqual(3);
    for (const text of [drill.name, drill.trains, drill.how]) {
      expect(text).toBe(text.trim());
      expect(text).not.toMatch(/[—–]|\s{2}/);
    }
    expect(drill.trains).toMatch(/^[A-Z].*\.$/);
    expect(drill.how).toMatch(/^[A-Z].*\.$/);
    expect(Number.isInteger(drill.startBpm)).toBe(true);
    expect(drill.startBpm).toBeGreaterThanOrEqual(30);
    expect(drill.startBpm).toBeLessThanOrEqual(240);
  });
});

describe('the drills’ files', () => {
  it('are there for every drill, and for nothing else', () => {
    expect(existsSync(directory)).toBe(true);
    expect(readdirSync(directory).sort()).toEqual(DRILLS.map((drill) => `${drill.key}.gp`).sort());
  });

  everyDrill('is what `npm run drills` would write today, with no warning', (drill) => {
    const settings = new alphaTab.Settings();
    const importer = new alphaTab.importer.AlphaTexImporter();
    importer.initFromString(drillScoreTex(drill), settings);
    const bytes = new alphaTab.exporter.Gp7Exporter().export(importer.readScore(), settings);
    const fresh = alphaTab.importer.ScoreLoader.loadScoreFromBytes(bytes, settings);
    const { Warning } = alphaTab.importer.alphaTex.AlphaTexDiagnosticsSeverity;
    const warnings = [
      ...importer.lexerDiagnostics,
      ...importer.parserDiagnostics,
      ...importer.semanticDiagnostics,
    ].filter((diagnostic) => diagnostic.severity >= Warning);
    expect(warnings).toEqual([]);
    expect(reading(scoreOf(drill))).toEqual(reading(fresh));
  });

  everyDrill('has its bars, meter and tempo, each bar played once', (drill) => {
    const score = scoreOf(drill);
    expect(score.masterBars).toHaveLength(drill.bars.length);
    for (const meter of barMeters(score)) {
      expect(meter).toEqual({ beats: drill.beatsPerBar, beatValue: 4 });
    }
    expect(new Set(barStartTempos(score))).toEqual(new Set([DRILL_SCORE_BPM]));
    const bars = playedBars(score);
    expect(bars.map((bar) => bar.barIndex)).toEqual(drill.bars.map((_, index) => index));
    for (const bar of bars) expect(bar.end - bar.start).toBe(drill.beatsPerBar * QUARTER_TICKS);
  });

  everyDrill('fills every bar exactly', (drill) => {
    for (const beats of beatsByBar(scoreOf(drill))) {
      const ticks = beats
        .filter((beat) => !isGrace(beat))
        .reduce((sum, beat) => sum + beat.displayDuration, 0);
      expect(ticks).toBe(drill.beatsPerBar * QUARTER_TICKS);
    }
  });

  everyDrill('is one drum track with one voice, found by the app’s own rule', (drill) => {
    const score = scoreOf(drill);
    expect(score.tracks).toHaveLength(1);
    expect(drumTrackIndex(score)).toBe(0);
    for (const bar of score.tracks[0]!.staves[0]!.bars) {
      expect(bar.voices.filter((voice) => !voice.isEmpty).length).toBeLessThanOrEqual(1);
    }
  });

  everyDrill('draws no tempo of its own: the BPM is the page’s to say', (drill) => {
    const score = scoreOf(drill);
    const tempos = score.masterBars.flatMap((bar) => bar.tempoAutomations);
    expect(tempos.map((tempo) => tempo.isVisible)).toEqual([false]);
    expect(score.stylesheet.hideDynamics).toBe(true);
  });
});

describe('stickings', () => {
  // The kit's beats are read by what is hit; everything else by which hand hits it.
  everyDrill('says which hand plays every note', (drill) => {
    if (drill.group === 'kit') return;
    const beats = beatsByBar(scoreOf(drill)).flat();
    const played = beats.filter((beat) => !beat.isRest && !isGrace(beat));
    expect(played.length).toBeGreaterThan(0);
    for (const beat of played) expect(['R', 'L', 'B']).toContain(beat.lyrics?.[0]);
    // Two sounds at once take both hands, and a grace note's hand is the other one's.
    for (const beat of played.filter((each) => each.notes.length > 1)) {
      expect(beat.lyrics?.[0]).toBe('B');
    }
    for (const beat of beats.filter(isGrace)) expect(beat.lyrics?.[0]).toBeUndefined();
  });
});

describe('plain doubles', () => {
  it('come first in their group: sixteenths, led by each hand in turn, with no accent', () => {
    const drill = drillsInGroup('doubles')[0]!;
    expect(drill.key).toBe('doubles-in-sixteenths');
    expect(beatsByBar(scoreOf(drill)).map(written)).toEqual([
      '16 R R L L R R L L R R L L R R L L',
      '16 L L R R L L R R L L R R L L R R',
    ]);
  });
});

describe('the 40 rudiments', () => {
  it('are all here, by their usual names and in their families', () => {
    const counts = Object.values(RUDIMENTS).map((family) => Object.keys(family).length);
    expect(counts).toEqual([15, 4, 11, 10]);
    for (const [family, rudiments] of Object.entries(RUDIMENTS)) {
      expect(drillsInGroup(family as keyof typeof RUDIMENTS).map((drill) => drill.name)).toEqual(
        Object.keys(rudiments),
      );
    }
  });

  it.each(Object.values(RUDIMENTS).flatMap((family) => Object.entries(family)))(
    '%s has its sticking, accents and rhythm',
    (name, bars) => {
      const drill = DRILLS.find((each) => each.name === name)!;
      expect(beatsByBar(scoreOf(drill)).map(written)).toEqual(bars);
    },
  );
});
