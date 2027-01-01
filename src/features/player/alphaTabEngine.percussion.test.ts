// @vitest-environment node
/**
 * Each percussion track's own channel (splitPercussion), through alphaTab's
 * MIDI and its synth rendered offline with the app's two soundfonts: nobody can
 * hear a unit test, so this is what says one part can be silenced and the other
 * still sounds as the kit. Run it after an alphaTab upgrade.
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import * as alphaTab from '@coderline/alphatab';
import { offlineSynth, splitPercussion } from './alphaTabEngine';
import { PERCUSSION_CHANNEL } from './metronomeSounds';
import { loadScoreFile } from '../../../tests/unit/score-helpers';

// Node, not jsdom, and 44.1 kHz: under jsdom alphaTab's exporter renders NaN.
const SAMPLE_RATE = 44100;
const read = (path: string) => new Uint8Array(readFileSync(join(process.cwd(), path)));
const SOUND_FONTS = [
  read('node_modules/@coderline/alphatab/dist/soundfont/sonivox.sf2'),
  read('public/drumkit/drums.sf3'),
];
const { midi } = alphaTab;
const CRASH = 57;
/** percussion-first.gp: sixteenths on a tambourine, then the kit's rock beat. */
const TAMBOURINE = 0;
const KIT = 1;

function songMidi(fixture: string, change?: (score: alphaTab.model.Score) => void) {
  const score = loadScoreFile(join(process.cwd(), 'tests/fixtures/gp', fixture));
  change?.(score);
  const file = new midi.MidiFile();
  const handler = new midi.AlphaSynthMidiFileHandler(file);
  new midi.MidiFileGenerator(score, new alphaTab.Settings(), handler).generate();
  return file;
}

const eventsOf = (file: alphaTab.midi.MidiFile) => file.tracks.flatMap((track) => track.events);
const soundingNotes = (file: alphaTab.midi.MidiFile) =>
  eventsOf(file).filter(
    (event): event is alphaTab.midi.NoteOnEvent =>
      event instanceof midi.NoteOnEvent && event.noteVelocity > 0,
  );

/** Loudness of the first two seconds with these channel volumes; any other channel is at 1. */
function loudness(file: alphaTab.midi.MidiFile, volumes: [number, number][]): number {
  const options = new alphaTab.synth.AudioExportOptions();
  options.soundFonts = SOUND_FONTS;
  options.sampleRate = SAMPLE_RATE;
  options.metronomeVolume = 0;
  for (const [channel, volume] of volumes) options.trackVolume.set(channel, volume);
  const exporter = offlineSynth(SAMPLE_RATE).exportAudio(options, file, [], new Map());
  let sum = 0;
  let count = 0;
  while (count < 2 * 2 * SAMPLE_RATE) {
    const chunk = exporter.render(250);
    if (!chunk) break;
    for (const sample of chunk.samples) sum += sample ** 2;
    count += chunk.samples.length;
  }
  return Math.sqrt(sum / count);
}

describe('splitPercussion', () => {
  it('gives every percussion track a channel of its own, with all its notes and no others', () => {
    const file = songMidi('percussion-first.gp');
    const before = soundingNotes(file).map(({ track, tick, noteKey }) => [track, tick, noteKey]);
    const channels = splitPercussion(file);

    expect([...channels.keys()]).toEqual([TAMBOURINE, KIT]);
    expect(channels.get(TAMBOURINE)?.channel).toBe(PERCUSSION_CHANNEL);
    expect(channels.get(KIT)?.channel).not.toBe(PERCUSSION_CHANNEL);
    const after = soundingNotes(file);
    expect(after.map(({ track, tick, noteKey }) => [track, tick, noteKey])).toEqual(before);
    for (const note of after) expect(note.channel).toBe(channels.get(note.track)?.channel);
    // A note's end goes with its start, or it would ring on.
    for (const event of eventsOf(file)) {
      if (event instanceof midi.NoteOffEvent) {
        expect(event.channel).toBe(channels.get(event.track)?.channel);
      }
    }
  });

  it('takes each track’s volume and pan with it, and never the other’s', () => {
    const file = songMidi('percussion-first.gp', (score) => {
      score.tracks[TAMBOURINE]!.playbackInfo.volume = 4;
      score.tracks[KIT]!.playbackInfo.volume = 15;
    });
    const channels = splitPercussion(file);
    const volumesOn = (channel: number | undefined) =>
      eventsOf(file).flatMap((event) =>
        event instanceof midi.ControlChangeEvent &&
        event.channel === channel &&
        event.controller === midi.ControllerType.VolumeCoarse
          ? [event.value]
          : [],
      );
    const [tambourine, kit] = [TAMBOURINE, KIT].map((track) =>
      volumesOn(channels.get(track)?.channel),
    );
    expect(tambourine).toHaveLength(1);
    expect(kit).toHaveLength(1);
    expect(tambourine![0]!).toBeLessThan(kit![0]!);
  });

  it('leaves a song with one drum track on the drum channel, event for event', () => {
    const file = songMidi('groove-120.gp');
    const before = [...eventsOf(file)];
    expect([...splitPercussion(file)]).toEqual([
      [0, { channel: PERCUSSION_CHANNEL, cymbals: null }],
    ]);
    expect(eventsOf(file)).toEqual(before);
  });

  it('is empty for a song with no percussion', () => {
    expect(splitPercussion(songMidi('no-drums.gp')).size).toBe(0);
  });

  it('lifts each track’s cymbals to a channel of their own', () => {
    const file = songMidi('percussion-first.gp');
    const from = (track: number) => soundingNotes(file).find((note) => note.track === track)!;
    from(TAMBOURINE).noteKey = CRASH;
    from(KIT).noteKey = CRASH;
    const channels = [...splitPercussion(file).values()];
    const all = channels.flatMap(({ channel, cymbals }) => [channel, cymbals]);
    expect(all).not.toContain(null);
    expect(new Set(all).size).toBe(4);
    for (const note of soundingNotes(file)) {
      const own = channels[note.track]!;
      expect(note.channel).toBe(note.noteKey === CRASH ? own.cymbals : own.channel);
    }
  });
});

describe('through alphaTab’s synth', () => {
  const split = () => {
    const file = songMidi('percussion-first.gp');
    const channels = splitPercussion(file);
    return {
      file,
      tambourine: channels.get(TAMBOURINE)!.channel,
      kit: channels.get(KIT)!.channel,
    };
  };

  it('with the tambourine silenced, the kit sounds as it does in a song of its own', () => {
    const { file, tambourine, kit } = split();
    const alone = loudness(songMidi('groove-120.gp'), [[PERCUSSION_CHANNEL, 1]]);
    const heard = loudness(file, [
      [tambourine, 0],
      [kit, 1],
    ]);
    expect(alone).toBeGreaterThan(0.001);
    expect(heard / alone).toBeGreaterThan(0.95);
    expect(heard / alone).toBeLessThan(1.05);
  });

  it('with the kit silenced, the tambourine still sounds, and with both nothing does', () => {
    const first = split();
    expect(
      loudness(first.file, [
        [first.tambourine, 1],
        [first.kit, 0],
      ]),
    ).toBeGreaterThan(0.0005);
    const second = split();
    expect(
      loudness(second.file, [
        [second.tambourine, 0],
        [second.kit, 0],
      ]),
    ).toBeLessThan(1e-5);
  });
});
