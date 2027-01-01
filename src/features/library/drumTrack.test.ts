import { drumTrackIndexOf, type DrumTrackScore } from './drumTrack';

const KICK = 36;
const SNARE = 38;
const HAT = 42;
const TAMBOURINE = 54;

type Track = DrumTrackScore['tracks'][number];

/** A track whose notes play these keys, listed as its articulations the way a GP7 file has them. */
const track = (keys: number[], isPercussion = true, elementType = 'Snare'): Track => ({
  percussionArticulations: keys.map((outputMidiNumber) => ({ elementType, outputMidiNumber })),
  staves: [
    staffOf(
      keys.map((_, index) => index),
      isPercussion,
    ),
  ],
});

const staffOf = (articulations: number[], isPercussion = true): Track['staves'][number] => ({
  isPercussion,
  bars: [
    {
      voices: [
        {
          beats: articulations.map((percussionArticulation) => ({
            notes: [{ percussionArticulation }],
          })),
        },
      ],
    },
  ],
});

const times = (count: number, key: number) => Array.from({ length: count }, () => key);
const kit = track([KICK, HAT, SNARE, HAT]);
const guitar = track([KICK, KICK, SNARE, SNARE, KICK], false);

describe('drumTrackIndexOf', () => {
  it.each<[string, Track[], number | null]>([
    ['the only percussion track', [guitar, kit], 1],
    ['no percussion track', [guitar], null],
    ['no tracks', [], null],
    [
      'a tambourine before the kit, with more notes than it',
      [track(times(50, TAMBOURINE)), kit],
      1,
    ],
    ['percussion after the kit, with more notes than it', [kit, track(times(50, TAMBOURINE))], 0],
    ['a snare overdub before the kit', [track([SNARE]), kit], 1],
    ['two kits alike: the first', [guitar, kit, kit], 1],
    ['percussion with no kick or snare: the first', [guitar, track([54]), track([56, 56])], 1],
    ['a percussion track with no notes', [guitar, track([])], 1],
  ])('%s', (_, tracks, expected) => {
    expect(drumTrackIndexOf({ tracks })).toBe(expected);
  });

  it('never takes a click track for the kit, though its clicks sound as snare keys', () => {
    const click = track([...times(50, 37), ...times(50, SNARE)], true, 'Metronome');
    expect(drumTrackIndexOf({ tracks: [click, kit] })).toBe(1);
  });

  it('counts side sticks, which a kit can play in place of the snare', () => {
    const sideStickKit = track([KICK, ...times(4, 37)]);
    expect(drumTrackIndexOf({ tracks: [track(times(3, SNARE)), sideStickKit] })).toBe(1);
  });

  // alphaTab's own ids for a stick hit and a rim shot; neither is the key the hit sounds on.
  it.each([31, 91])('counts an unlisted snare articulation, id %i', (id) => {
    const unlisted = (ids: number[]): Track => ({
      percussionArticulations: [],
      staves: [staffOf(ids)],
    });
    const overdub = track(times(3, SNARE));
    expect(drumTrackIndexOf({ tracks: [overdub, unlisted([KICK, ...times(4, id)])] })).toBe(1);
    // Listed, the same number is a key of its own and no snare.
    expect(drumTrackIndexOf({ tracks: [overdub, track(times(9, id))] })).toBe(0);
  });

  it('reads a note whose articulation the track does not list as its own key', () => {
    const bare = (keys: number[]): Track => ({
      percussionArticulations: [],
      staves: [staffOf(keys)],
    });
    expect(drumTrackIndexOf({ tracks: [bare([TAMBOURINE]), bare([KICK, SNARE])] })).toBe(1);
  });

  it('counts a percussion staff beside a pitched one, and only that staff', () => {
    const mixed: Track = {
      percussionArticulations: [],
      staves: [staffOf(times(9, KICK), false), staffOf([KICK])],
    };
    expect(drumTrackIndexOf({ tracks: [guitar, mixed] })).toBe(1);
    expect(drumTrackIndexOf({ tracks: [mixed, kit] })).toBe(1);
  });
});
