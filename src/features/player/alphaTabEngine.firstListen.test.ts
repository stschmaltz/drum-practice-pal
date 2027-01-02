// @vitest-environment node
import * as alphaTab from '@coderline/alphatab';
import { loadScoreFile } from '../../../tests/unit/score-helpers';
import { trackPlaybackFor } from './alphaTabEngine';

function band(configure?: (score: alphaTab.model.Score) => void) {
  const score = loadScoreFile('tests/fixtures/gp/multi-track.gp');
  configure?.(score);
  const midi = new alphaTab.midi.MidiFile();
  new alphaTab.midi.MidiFileGenerator(
    score,
    new alphaTab.Settings(),
    new alphaTab.midi.AlphaSynthMidiFileHandler(midi),
  ).generate();
  return { score, midi };
}

describe('First listen tracks in a generated MIDI', () => {
  it('distinguishes the kit from both instruments in one merged MIDI track', () => {
    const { score, midi } = band();
    expect(trackPlaybackFor(score, midi)).toEqual([
      { percussion: true, playable: true, hasNotes: true },
      { percussion: false, playable: true, hasNotes: true },
      { percussion: false, playable: true, hasNotes: true },
    ]);
  });

  it('distinguishes an empty kit from one with a file mute flag', () => {
    const { score, midi } = band();
    score.tracks[0]!.playbackInfo.isMute = true;
    expect(trackPlaybackFor(score, midi)[0]).toMatchObject({ hasNotes: true, playable: true });
    for (const track of midi.tracks) {
      for (const event of track.events) {
        if (event instanceof alphaTab.midi.NoteOnEvent && event.track === 0) event.noteVelocity = 0;
      }
    }
    expect(trackPlaybackFor(score, midi)[0]).toMatchObject({ hasNotes: false, playable: false });
  });

  it('excludes tracks with no played notes, even if a zero velocity note was generated', () => {
    const { score, midi } = band();
    const track = midi.tracks[0]!;
    track.events.splice(0, track.events.length);
    track.addEvent(new alphaTab.midi.NoteOnEvent(1, 0, 2, 64, 0));
    expect(trackPlaybackFor(score, midi).map((t) => t.playable)).toEqual([false, false, false]);
  });

  it('does not count a secondary percussion part or a pitched track on the kit channel as backing', () => {
    const { score, midi } = band();
    score.tracks[1]!.staves[0]!.isPercussion = true;
    score.tracks[2]!.playbackInfo.primaryChannel = 9;
    expect(trackPlaybackFor(score, midi).map((t) => t.percussion)).toEqual([true, true, true]);
  });

  it('ignores file mute and solo flags that alphaTab does not apply to playback', () => {
    const { score, midi } = band((score) => {
      score.tracks[0]!.playbackInfo.isSolo = true;
      score.tracks[2]!.playbackInfo.isMute = true;
    });
    expect(trackPlaybackFor(score, midi).map((t) => t.playable)).toEqual([true, true, true]);
  });

  it('distinguishes MIDI notes at zero gain from a kit that replay can unmute', () => {
    const { score, midi } = band((score) => {
      score.tracks[0]!.playbackInfo.volume = 0;
      score.tracks[1]!.playbackInfo.volume = 0;
    });
    expect(
      midi.tracks[0]!.events.some(
        (event) =>
          event instanceof alphaTab.midi.ControlChangeEvent &&
          event.track === 0 &&
          event.controller === 7 &&
          event.value === 0,
      ),
    ).toBe(true);
    const parts = trackPlaybackFor(score, midi);
    expect(parts[0]).toMatchObject({ hasNotes: true, playable: false });
    expect(parts.map((t) => t.playable)).toEqual([false, false, true]);
  });
});
