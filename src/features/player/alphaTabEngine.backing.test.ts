// @vitest-environment node
/**
 * A backing under a drill (Unit 38): the two written into one MIDI, through
 * alphaTab's own generator and, rendered offline, its synth with the app's
 * soundfonts. Nobody can hear a unit test: what it says is that the band's
 * notes are on the drill's ticks to the last round, that they are the metronome
 * page's notes, and that each part sounds on a channel of its own. What the
 * page really plays is tests/e2e/drill-backing.spec.ts.
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import * as alphaTab from '@coderline/alphatab';
import { DRILLS } from '@/features/drills/catalogue';
import { backingsFor } from '@/features/drills/drillBacking';
import { grooveRange } from '@/features/freePractice/backing';
import { GROOVES } from '@/features/freePractice/grooves/catalogue';
import { loadGuitarPro } from '@/features/library/parseScore';
import {
  offlineSynth,
  readBacking,
  splitPercussion,
  writeBacking,
  writeMetronome,
  type BackingForm,
} from './alphaTabEngine';
import { TICKS_PER_QUARTER } from './barTicks';
import { DEFAULT_METRONOME_VOICE, PERCUSSION_CHANNEL } from './metronomeSounds';
import { placeFlams } from './ornaments';
import { repeatRounds } from './repeatRounds';

const { midi } = alphaTab;
const SAMPLE_RATE = 44_100;
const read = (path: string) => new Uint8Array(readFileSync(join(process.cwd(), path)));

function scoreOf(path: string): alphaTab.model.Score {
  const score = loadGuitarPro(read(path));
  if (!score) throw new Error(`${path} didn't load`);
  return score;
}

function midiOf(score: alphaTab.model.Score) {
  const file = new midi.MidiFile();
  const handler = new midi.AlphaSynthMidiFileHandler(file);
  const generator = new midi.MidiFileGenerator(score, new alphaTab.Settings(), handler);
  generator.generate();
  return {
    file,
    length: generator.tickLookup.masterBars.at(-1)!.end,
    lookup: generator.tickLookup,
  };
}

/** A drill's MIDI at 120 BPM as the engine makes it, in the engine's own order. */
function playedWith(key: string, form: BackingForm | null) {
  const score = scoreOf(`src/features/drills/scores/${key}.gp`);
  repeatRounds(score, form ? form.ticks / TICKS_PER_QUARTER : 0);
  placeFlams(score, 120);
  const { file, length } = midiOf(score);
  splitPercussion(file);
  const band = form ? writeBacking(file, form, length) : [];
  const metronome = writeMetronome(file, DEFAULT_METRONOME_VOICE);
  return { file, length, band, metronome };
}

/** The notes of some channels, in the score's own ticks. */
function notesOf(file: alphaTab.midi.MidiFile, has: (channel: number) => boolean) {
  return file.events
    .filter((event) => event instanceof midi.NoteOnEvent)
    .filter((event) => event.noteVelocity > 0 && has(event.channel))
    .map((event) => ({
      tick: event.tick - file.tickShift,
      key: event.noteKey,
      velocity: event.noteVelocity,
    }));
}

const inOrder = (a: { tick: number; key: number }, b: { tick: number; key: number }) =>
  a.tick - b.tick || a.key - b.key;

const forms = new Map(GROOVES.map((groove) => [groove.key, readBacking(groove.alphaTex)]));

describe('readBacking', () => {
  it('has every band as the metronome’s page plays it: the same notes, as loud, for as long', () => {
    const { file, lookup } = midiOf(scoreOf('src/features/freePractice/click.gp'));
    for (const groove of GROOVES) {
      const { startBar, endBar } = grooveRange(groove);
      const start = lookup.masterBars[startBar - 1]!.start;
      const end = lookup.masterBars[endBar - 1]!.end;
      const form = forms.get(groove.key)!;
      expect(form.ticks, groove.key).toBe(end - start);
      const there = notesOf(file, () => true)
        .filter(({ tick }) => tick >= start && tick < end)
        .map((note) => ({ ...note, tick: note.tick - start }));
      const here = form.parts.flatMap((part) =>
        part.notes.map(({ tick, key, velocity }) => ({ tick, key, velocity })),
      );
      expect(here.sort(inOrder), groove.key).toEqual(there.sort(inOrder));
      // A bass and a keyboard, and a kit whose cymbals, where it has any, are apart.
      const kinds = form.parts.map((part) => part.kind);
      expect(
        kinds.filter((kind) => kind === 'band'),
        groove.key,
      ).toHaveLength(2);
      expect(
        kinds.filter((kind) => kind === 'drums'),
        groove.key,
      ).toHaveLength(1);
      expect(
        form.parts.every((part) => part.notes.length > 0),
        groove.key,
      ).toBe(true);
      for (const note of form.parts.flatMap((part) => part.notes))
        expect(note.end, groove.key).toBeGreaterThan(note.tick);
    }
  });
});

describe('writeBacking', () => {
  it('has every pair on offer on one timeline, each form whole to the last round', () => {
    for (const drill of DRILLS) {
      const alone = playedWith(drill.key, null);
      const drillLength = alone.length / drillRounds(drill);
      for (const groove of backingsFor(drill)) {
        const pair = `${drill.key} with ${groove.key}`;
        const form = forms.get(groove.key)!;
        const { file, length, band, metronome } = playedWith(drill.key, form);

        // Both forms end where alphaTab's loop goes back to the start, and nothing after it.
        expect(length % form.ticks, pair).toBe(0);
        expect(length % drillLength, pair).toBe(0);
        expect(file.events.at(-1)!.tick - file.tickShift, pair).toBe(length);

        // The band: its form again each time, its first note on the drill's own beat one.
        const channels = new Set(band.map(({ channel }) => channel));
        const once = form.parts.flatMap((part) => part.notes);
        const played = notesOf(file, (channel) => channels.has(channel));
        expect(played, pair).toHaveLength(once.length * (length / form.ticks));
        const ticksOnce = new Set(once.map(({ tick }) => tick));
        expect(
          played.every(({ tick }) => ticksOnce.has(tick % form.ticks)),
          pair,
        ).toBe(true);
        expect(played[0]!.tick, pair).toBe(Math.min(...ticksOnce));

        // The drill and the click as they are without it, for as long as both last.
        const shared = Math.min(alone.length, length) - TICKS_PER_QUARTER;
        const others = (from: alphaTab.midi.MidiFile) =>
          notesOf(from, (channel) => !channels.has(channel))
            .filter(({ tick }) => tick < shared)
            .map(({ tick, key }) => ({ tick, key }))
            .sort(inOrder);
        const without = notesOf(alone.file, () => true)
          .filter(({ tick }) => tick < shared)
          .map(({ tick, key }) => ({ tick, key }))
          .sort(inOrder);
        expect(others(file), pair).toEqual(without);

        // A channel each, none of them the drill's or the click's, so each has a level of its own.
        expect(channels.size, pair).toBe(form.parts.length);
        expect(channels.has(PERCUSSION_CHANNEL), pair).toBe(false);
        expect(channels.has(metronome!), pair).toBe(false);
        expect(Math.max(...channels, metronome!), pair).toBeLessThan(16);
      }
    }
  }, 60_000);

  it('writes nothing for no file to write in, or a form with no length', () => {
    expect(writeBacking(new midi.MidiFile(), forms.get('rock')!, 3840)).toEqual([]);
    const { file, length } = playedWith('flam', null);
    const before = file.events.length;
    expect(writeBacking(file, { ticks: 0, parts: [] }, length)).toEqual([]);
    expect(file.events).toHaveLength(before);
  });

  it('sounds: bass and keys as their own instruments, and the band’s kit as a kit', () => {
    // The ride is there from its first beat, and the drill opens on a grace note.
    const { file, band, metronome } = playedWith('flam', forms.get('swing')!);
    expect(file.tickShift).toBeGreaterThan(0);
    expect(band.map(({ kind }) => kind)).toEqual(['drums', 'cymbals', 'band', 'band']);
    const heardOn = (sounding: readonly number[]) => peakOf(file, sounding, 2);
    for (const { kind, channel } of band) expect(heardOn([channel]), kind).toBeGreaterThan(0.01);
    expect(heardOn([metronome!])).toBeGreaterThan(0.01);
    expect(heardOn([])).toBe(0);
  }, 60_000);
});

/** How many rounds of itself a drill is written as with no backing. */
function drillRounds(drill: (typeof DRILLS)[number]) {
  return Math.ceil(480 / (drill.bars.length * drill.beatsPerBar));
}

const SOUND_FONTS = [
  read('node_modules/@coderline/alphatab/dist/soundfont/sonivox.sf2'),
  read('public/drumkit/drums.sf3'),
];

/** The loudest sample of the first `seconds`, with only these channels up. */
function peakOf(file: alphaTab.midi.MidiFile, channels: readonly number[], seconds: number) {
  const options = new alphaTab.synth.AudioExportOptions();
  options.soundFonts = SOUND_FONTS;
  options.sampleRate = SAMPLE_RATE;
  options.metronomeVolume = 0;
  for (let channel = 0; channel < 16; channel++)
    options.trackVolume.set(channel, channels.includes(channel) ? 1 : 0);
  const exporter = offlineSynth(SAMPLE_RATE).exportAudio(options, file, [], new Map());
  let peak = 0;
  for (let ms = 0; ms < seconds * 1000; ms += 250) {
    for (const sample of exporter.render(250)?.samples ?? [])
      peak = Math.max(peak, Math.abs(sample));
  }
  return peak;
}
