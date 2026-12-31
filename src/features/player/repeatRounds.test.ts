// @vitest-environment node
// Real drill files through alphaTab's MIDI generator: what the synth is given to play.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import * as alphaTab from '@coderline/alphatab';
import { loadGuitarPro } from '@/features/library/parseScore';
import { repeatRounds, ROUNDS_MIN_BEATS, roundsFor } from './repeatRounds';

const QUARTER = 960;

function drillScore(key: string): alphaTab.model.Score {
  const bytes = readFileSync(join(process.cwd(), 'src/features/drills/scores', `${key}.gp`));
  const score = loadGuitarPro(new Uint8Array(bytes));
  if (!score) throw new Error(`${key} didn't load`);
  return score;
}

/** Every note-on's tick, and the played bars, as the player gets them. */
function midiOf(score: alphaTab.model.Score) {
  const file = new alphaTab.midi.MidiFile();
  const handler = new alphaTab.midi.AlphaSynthMidiFileHandler(file);
  const generator = new alphaTab.midi.MidiFileGenerator(score, new alphaTab.Settings(), handler);
  generator.generate();
  return {
    notes: file.events
      .filter((event) => event.type === alphaTab.midi.MidiEventType.NoteOn)
      .map((event) => event.tick - file.tickShift),
    bars: generator.tickLookup.masterBars,
    tickShift: file.tickShift,
  };
}

describe('roundsFor', () => {
  it.each([
    [2, 240],
    [4, 120],
    [7, 69],
    [120, 4],
    [480, 1],
    [1000, 1],
    [0, 1],
  ])('%i beats go round %i times', (beats, rounds) => {
    expect(roundsFor(beats)).toBe(rounds);
  });
});

describe('repeatRounds', () => {
  it.each(['single-paradiddle', 'all-fifteen-diddles', 'flam-tap'])(
    '%s: every round is the first again, one after the other with nothing between',
    (key) => {
      const once = midiOf(drillScore(key));
      const score = drillScore(key);
      repeatRounds(score);
      const played = midiOf(score);

      const bars = score.masterBars.length;
      const rounds = score.masterBars.at(-1)!.repeatCount;
      const length = once.bars.at(-1)!.end;
      expect(rounds * (length / QUARTER)).toBeGreaterThanOrEqual(ROUNDS_MIN_BEATS);
      expect(played.bars).toHaveLength(bars * rounds);
      expect(played.bars.at(-1)!.end).toBe(rounds * length);
      expect(played.notes).toHaveLength(once.notes.length * rounds);
      // Grace notes included: they fall just before the round they lead into.
      const second = played.notes
        .slice(once.notes.length, once.notes.length * 2)
        .map((tick) => tick - length);
      expect(second).toEqual(once.notes);
    },
  );

  it('has the grace note before the first beat sound in every round, the first included', () => {
    const score = drillScore('flam-tap');
    repeatRounds(score);
    const { notes, bars, tickShift } = midiOf(score);
    // alphaTab moves the whole score on by the grace note's length, so nothing is before 0.
    expect(tickShift).toBeGreaterThan(0);
    const length = bars[score.masterBars.length]!.start;
    for (const round of [0, 1, 2, 50]) {
      const start = round * length;
      expect(notes.filter((tick) => tick < start && tick >= start - tickShift)).toHaveLength(1);
    }
  });

  it('leaves a score with repeats of its own alone', () => {
    const score = loadGuitarPro(
      new Uint8Array(readFileSync(join(process.cwd(), 'tests/fixtures/gp/repeats.gp'))),
    )!;
    const counts = score.masterBars.map((bar) => bar.repeatCount);
    repeatRounds(score);
    expect(score.masterBars.map((bar) => bar.repeatCount)).toEqual(counts);
  });
});
