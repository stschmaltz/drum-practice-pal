// @vitest-environment node
/**
 * What "Hear it" sounds like on a drill with flams, drags or a buzz: real
 * drill files through alphaTab's MIDI generator and its offline synth, with
 * the app's soundfonts. Nobody can hear a unit test, so onsets and peaks are
 * read off the samples (33 QA issue 2: graces as loud as the main note and an
 * eighth of a second early, a buzz as eight equal hits).
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import * as alphaTab from '@coderline/alphatab';
import { loadGuitarPro } from '@/features/library/parseScore';
import { DRILLS } from '@/features/drills/catalogue';
import { offlineSynth, writeBuzzes } from './alphaTabEngine';
import { TICKS_PER_QUARTER } from './barTicks';
import {
  buzzBounces,
  FLAM_GAP_MS,
  hasOrnaments,
  markBuzzes,
  ornamentsStillFit,
  placeFlams,
  playedBuzzes,
} from './ornaments';
import { repeatRounds } from './repeatRounds';

const SAMPLE_RATE = 44_100;
const SOUND_FONTS = [
  'node_modules/@coderline/alphatab/dist/soundfont/sonivox.sf2',
  'public/drumkit/drums.sf3',
].map((path) => new Uint8Array(readFileSync(join(process.cwd(), path))));

const msPerTick = (bpm: number) => 60_000 / (bpm * TICKS_PER_QUARTER);

function drillScore(key: string): alphaTab.model.Score {
  const bytes = readFileSync(join(process.cwd(), 'src/features/drills/scores', `${key}.gp`));
  const score = loadGuitarPro(new Uint8Array(bytes));
  if (!score) throw new Error(`${key} didn't load`);
  return score;
}

/** A drill's MIDI made for `placedAt` BPM, as the engine makes it, and where its bars play. */
function midiFor(score: alphaTab.model.Score, placedAt: number) {
  placeFlams(score, placedAt);
  const file = new alphaTab.midi.MidiFile();
  const handler = new alphaTab.midi.AlphaSynthMidiFileHandler(file);
  const generator = new alphaTab.midi.MidiFileGenerator(score, new alphaTab.Settings(), handler);
  generator.generate();
  const bars = generator.tickLookup.masterBars.map((bar) => ({
    barIndex: bar.masterBar.index,
    start: bar.start,
    end: bar.end,
  }));
  writeBuzzes(file, playedBuzzes(score, bars), placedAt);
  return { file, bars };
}

function exercise(key: string) {
  const score = drillScore(key);
  repeatRounds(score);
  markBuzzes(score);
  return score;
}

/** Every note: its place in the score's own ticks, and how hard it is hit. */
function notesOf(file: alphaTab.midi.MidiFile) {
  return file.events
    .filter((event) => event instanceof alphaTab.midi.NoteOnEvent)
    .map((event) => ({ tick: event.tick - file.tickShift, velocity: event.noteVelocity }));
}

/** The MIDI as samples at `bpm`, from the file's start. */
function hear(file: alphaTab.midi.MidiFile, bpm: number, seconds: number): Float32Array {
  // The exporter has no speed: the file's tempo is set instead, which is what a speed does.
  for (const event of file.events) {
    if (event instanceof alphaTab.midi.TempoChangeEvent) event.beatsPerMinute = bpm;
  }
  const options = new alphaTab.synth.AudioExportOptions();
  options.soundFonts = SOUND_FONTS;
  options.sampleRate = SAMPLE_RATE;
  options.metronomeVolume = 0;
  const exporter = offlineSynth(SAMPLE_RATE).exportAudio(options, file, [], new Map());
  const mono = new Float32Array(Math.ceil(seconds * SAMPLE_RATE));
  let at = 0;
  while (at < mono.length) {
    const chunk = exporter.render(250);
    if (!chunk) break;
    for (let i = 0; i + 1 < chunk.samples.length && at < mono.length; i += 2)
      mono[at++] = ((chunk.samples[i] ?? 0) + (chunk.samples[i + 1] ?? 0)) / 2;
  }
  return mono;
}

function peak(samples: Float32Array, fromMs: number, toMs: number): number {
  let max = 0;
  const end = Math.min(samples.length, Math.round((toMs * SAMPLE_RATE) / 1000));
  for (let i = Math.max(0, Math.round((fromMs * SAMPLE_RATE) / 1000)); i < end; i++)
    max = Math.max(max, Math.abs(samples[i]!));
  return max;
}

const graceCountOf = (key: string) =>
  Math.max(
    ...drillScore(key).tracks[0]!.staves[0]!.bars.flatMap((bar) =>
      bar.voices.flatMap((voice) => voice.beats.map((beat) => beat.graceGroup?.beats.length ?? 0)),
    ),
  );
const withGraces = DRILLS.filter((drill) => /\{gr /.test(drill.bars.join(' ')));
const flamDrills = withGraces.filter((drill) => graceCountOf(drill.key) === 1);

describe('a flam’s grace note', () => {
  it('is in the catalogue’s flams, which these tests read', () => {
    expect(withGraces.length).toBeGreaterThanOrEqual(20);
    expect(flamDrills.length).toBeGreaterThanOrEqual(10);
  });

  it.each([30, 60, 100, 160, 240])('sounds 30 ms before its main note at %i BPM', (bpm) => {
    const { file } = midiFor(exercise('flam'), bpm);
    const notes = notesOf(file);
    for (let i = 0; i < notes.length; i += 2) {
      const gapMs = (notes[i + 1]!.tick - notes[i]!.tick) * msPerTick(bpm);
      expect(Math.abs(gapMs - FLAM_GAP_MS)).toBeLessThan(1.1);
    }
  });

  it('stays 20 to 40 ms wide for as far as the tempo may move before it is placed again', () => {
    for (const placedAt of [30, 60, 97, 160]) {
      for (let bpm = 30; bpm <= 240; bpm++) {
        if (!ornamentsStillFit(placedAt, bpm)) continue;
        const gapMs = (FLAM_GAP_MS * placedAt) / bpm;
        expect(gapMs).toBeGreaterThanOrEqual(20);
        expect(gapMs).toBeLessThanOrEqual(40);
      }
      expect(ornamentsStillFit(placedAt, placedAt * 0.7)).toBe(false);
      expect(ornamentsStillFit(placedAt, placedAt * 1.6)).toBe(false);
    }
  });

  it('lasts until its main note, however it is placed', () => {
    const score = exercise('flam-tap');
    for (const bpm of [60, 160]) {
      placeFlams(score, bpm);
      const beats = score.tracks[0]!.staves[0]!.bars[0]!.voices[0]!.beats;
      const graces = beats.filter((beat) => beat.graceType !== alphaTab.model.GraceType.None);
      expect(graces.length).toBeGreaterThan(0);
      for (const grace of graces)
        expect(grace.playbackStart + grace.playbackDuration).toBe(grace.nextBeat!.playbackStart);
    }
  });

  it('is placed, not moved: again for another tempo, and back, gives the same', () => {
    const score = exercise('flam-tap');
    const first = notesOf(midiFor(score, 60).file);
    expect(notesOf(midiFor(score, 160).file)).not.toEqual(first);
    expect(notesOf(midiFor(score, 60).file)).toEqual(first);
  });

  it('sounds in every round, the first and every one over the repeat sign', () => {
    const score = exercise('flam-tap');
    const { file, bars } = midiFor(score, 60);
    const notes = notesOf(file);
    const ticks = Math.round(FLAM_GAP_MS / msPerTick(60));
    expect(file.tickShift).toBe(ticks);
    const rounds = bars.filter((bar) => bar.barIndex === 0);
    expect(rounds.length).toBeGreaterThan(100);
    for (const { start } of rounds) {
      const [grace, main] = notes.filter(({ tick }) => tick >= start - ticks && tick <= start);
      expect(grace?.tick).toBe(start - ticks);
      expect(main?.tick).toBe(start);
      expect(grace!.velocity).toBeLessThan(main!.velocity / 2);
    }
  });
});

describe('every drill with grace notes', () => {
  it.each(withGraces.map((drill) => [drill.key, drill.startBpm] as const))(
    '%s: only grace notes are softer than the rest, and no beat has moved',
    (key, bpm) => {
      const plain = midiFor(drillScore(key), bpm);
      const loud = notesOf(plain.file).filter(({ velocity }) => velocity >= 95);
      const soft = notesOf(plain.file).filter(({ velocity }) => velocity < 95);
      expect(new Set(soft.map(({ velocity }) => velocity))).toEqual(new Set([31]));
      // Every main note is on the grid it is written on: a sixteenth or a triplet's sixteenth.
      for (const { tick } of loud) expect(tick % 240 === 0 || tick % 160 === 0).toBe(true);
      // And each grace note is close ahead of one: a flam's 30 ms, a drag's two sixty-fourths.
      const flam = Math.round(FLAM_GAP_MS / msPerTick(bpm));
      for (const { tick } of soft) {
        const ahead = Math.min(...loud.map((note) => note.tick - tick).filter((gap) => gap > 0));
        expect([flam, 60, 120]).toContain(ahead);
      }
    },
  );
});

describe('through the synth', () => {
  /** The hit that starts at `atMs`: its own attack, before the next one 30 ms on. */
  const hit = (samples: Float32Array, atMs: number) => peak(samples, atMs, atMs + 25);

  it('a flam is one soft note close ahead of a loud one, in the first round and over the repeat', () => {
    const bpm = 60;
    const { file } = midiFor(exercise('flam'), bpm);
    const samples = hear(file, bpm, 9.5);
    const shiftMs = file.tickShift * msPerTick(bpm);
    // Two rounds of four beats: beat one of the second is over the repeat sign.
    for (let beat = 0; beat < 9; beat++) {
      const main = shiftMs + beat * 1000;
      const grace = main - FLAM_GAP_MS;
      const mainPeak = peak(samples, main, main + 40);
      const ratio = hit(samples, grace) / mainPeak;
      expect(ratio, `beat ${beat + 1}`).toBeGreaterThan(0.2);
      expect(ratio, `beat ${beat + 1}`).toBeLessThan(0.45);
      if (beat > 0) expect(peak(samples, grace - 60, grace - 5)).toBeLessThan(mainPeak / 10);
    }
  });

  it('a drag is two soft notes, 62 ms apart at 60 BPM, before a loud one', () => {
    const bpm = 60;
    const { file } = midiFor(exercise('drag'), bpm);
    const samples = hear(file, bpm, 5.5);
    const shiftMs = file.tickShift * msPerTick(bpm);
    for (let beat = 0; beat < 5; beat++) {
      const main = shiftMs + beat * 1000;
      const mainPeak = peak(samples, main, main + 40);
      for (const before of [125, 62.5]) {
        const ratio = hit(samples, main - before) / mainPeak;
        expect(ratio).toBeGreaterThan(0.2);
        expect(ratio).toBeLessThan(0.45);
      }
      expect(peak(samples, main - 95, main - 65)).toBeLessThan(mainPeak / 5);
    }
  });

  it.each([50, 70, 120])('a buzz stroke at %i BPM hits, then dies away softly', (bpm) => {
    const { file } = midiFor(exercise('multiple-bounce-roll'), bpm);
    expect(file.tickShift).toBe(0);
    const strokeMs = (TICKS_PER_QUARTER / 2) * msPerTick(bpm);
    const samples = hear(file, bpm, (strokeMs * 9) / 1000);
    // The second stroke on: the exporter starts the first a little late.
    for (let stroke = 1; stroke < 9; stroke++) {
      const at = stroke * strokeMs;
      const struck = peak(samples, at, at + 45);
      const middle = peak(samples, at + strokeMs * 0.45, at + strokeMs * 0.65);
      const end = peak(samples, at + strokeMs * 0.85, at + strokeMs - 5);
      expect(middle).toBeLessThan(struck * 0.95);
      expect(end).toBeLessThan(struck * 0.75);
      expect(end).toBeLessThan(middle);
    }
  });
});

describe('buzzBounces', () => {
  it.each([30, 70, 120, 200, 240])('come closer and softer at %i BPM, inside the stroke', (bpm) => {
    const bounces = buzzBounces(480, bpm);
    expect(bounces[0]).toEqual({ tick: 0, velocity: 72 });
    const gaps = bounces.slice(1).map((bounce, i) => bounce.tick - bounces[i]!.tick);
    expect(gaps.length).toBeGreaterThanOrEqual(4);
    // The first bounce drops well under the stroke, and none is as loud as the one before.
    expect(bounces[1]!.velocity).toBeLessThan(50);
    for (let i = 1; i < bounces.length; i++)
      expect(bounces[i]!.velocity).toBeLessThanOrEqual(bounces[i - 1]!.velocity);
    for (let i = 1; i < gaps.length; i++) expect(gaps[i]).toBeLessThanOrEqual(gaps[i - 1]! + 1);
    // Never equal hits, evenly spaced (a machine gun), and never on top of the next stroke.
    expect(new Set(bounces.map(({ velocity }) => velocity)).size).toBeGreaterThan(4);
    expect(gaps[0]).toBeGreaterThan(gaps.at(-1)!);
    expect(bounces.at(-1)!.tick * msPerTick(bpm)).toBeLessThanOrEqual(480 * msPerTick(bpm) - 12);
  });

  it('stop by themselves in a long stroke: a slow roll has gaps, as a real one does', () => {
    const last = buzzBounces(TICKS_PER_QUARTER * 4, 60).at(-1)!;
    const lastsMs = last.tick * msPerTick(60);
    expect(lastsMs).toBeGreaterThan(300);
    expect(lastsMs).toBeLessThan(700);
  });
});

describe('markBuzzes', () => {
  it('turns the file’s slashes into a buzz alphaTab plays nothing for, so the bounces are all there is', () => {
    const score = drillScore('multiple-bounce-roll');
    expect(hasOrnaments(score)).toBe(false);
    markBuzzes(score);
    expect(hasOrnaments(score)).toBe(true);
    const beat = score.tracks[0]!.staves[0]!.bars[0]!.voices[0]!.beats[0]!;
    expect(beat.tremoloPicking!.style).toBe(alphaTab.model.TremoloPickingStyle.BuzzRoll);
    const { file } = midiFor(score, 70);
    expect(notesOf(file)).toHaveLength(8 * buzzBounces(480, 70).length);
  });

  it('leaves a drill with neither alone', () => {
    const score = drillScore('single-paradiddle');
    markBuzzes(score);
    expect(hasOrnaments(score)).toBe(false);
  });
});
