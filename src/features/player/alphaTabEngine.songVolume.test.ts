/**
 * The song volume in the engine: a gain on every track's channels (and the
 * cymbals' channel) that never reaches the metronome's, is sent again whenever
 * the synth forgets its channel volumes, and leaves the mutes alone. alphaTab
 * is a stub whose "synth" is a map of channel volumes and a set of muted
 * channels, kept as alphaTab's player keeps them.
 */
import { DEFAULT_METRONOME_VOICE, metronomeChannelGain } from './metronomeSounds';
import type { PlayerEngine } from './playerEngine';

interface StubTrack {
  index: number;
  playbackInfo: { primaryChannel: number; secondaryChannel: number; volume: number };
}

interface StubApi {
  score: { tracks: StubTrack[] };
  player: { setChannelVolume: ReturnType<typeof vi.fn> };
  /** The synth's mix volume per channel; a channel never set plays at 1. */
  channelVolumes: Map<number, number>;
  mutedChannels: Set<number>;
  /** A new MIDI reaches the synth: it forgets every channel volume, never a mute. */
  takeNewMidi(file: unknown): void;
  /** alphaTab's playerReady, with its own reset of the drawn tracks after it. */
  becomeReady(): void;
  play: ReturnType<typeof vi.fn>;
  pause: ReturnType<typeof vi.fn>;
  stop: ReturnType<typeof vi.fn>;
  loadMidiForScore: ReturnType<typeof vi.fn>;
}

const DRUM_CHANNEL = 9;
const CRASH = 57;
const TAMBOURINE = 54;

const stub = vi.hoisted(() => {
  const drumChannel = 9;
  const guitar = {
    index: 0,
    staves: [],
    playbackInfo: { primaryChannel: 0, secondaryChannel: 1, volume: 16 },
  };
  const bass = {
    index: 1,
    staves: [],
    playbackInfo: { primaryChannel: 2, secondaryChannel: 3, volume: 12 },
  };
  const drums = {
    index: 2,
    staves: [],
    playbackInfo: { primaryChannel: drumChannel, secondaryChannel: drumChannel, volume: 16 },
  };
  // A second percussion track, as some files have: it shares the drum channel.
  const percussion = {
    index: 3,
    staves: [],
    playbackInfo: { primaryChannel: drumChannel, secondaryChannel: drumChannel, volume: 16 },
  };
  return {
    apis: [] as StubApi[],
    guitar,
    bass,
    drums,
    percussion,
    withPercussion: false,
    percussionFirst: false,
    // The track alphaTab draws: the drum track, or the first track of a song with none.
    drawn: drums as typeof guitar,
  };
});
const { guitar: GUITAR, bass: BASS, drums: DRUMS } = stub;

vi.mock('@coderline/alphatab', () => {
  class Event {
    private handlers: ((arg: unknown) => void)[] = [];
    on(handler: (arg: unknown) => void) {
      this.handlers.push(handler);
    }
    fire(arg?: unknown) {
      for (const handler of this.handlers) handler(arg);
    }
  }
  class MidiEvent {
    constructor(
      public track: number,
      public tick: number,
      public channel: number,
      public noteKey?: number,
      public noteVelocity?: number,
    ) {}
  }
  class NoteOnEvent extends MidiEvent {}
  class NoteOffEvent extends MidiEvent {}
  class ProgramChangeEvent extends MidiEvent {}
  class ControlChangeEvent extends MidiEvent {}
  class AlphaTabMetronomeEvent {}
  const api = class AlphaTabApi {
    boundsLookup = null;
    postRenderFinished = new Event();
    renderer = { partialRenderFinished: new Event() };
    midiLoad = new Event();
    midiLoaded = new Event();
    playerReady = new Event();
    playerStateChanged = new Event();
    playerPositionChanged = new Event();
    score = {
      tracks: [
        stub.guitar,
        stub.bass,
        ...(stub.percussionFirst ? [stub.percussion] : []),
        stub.drums,
        ...(stub.withPercussion ? [stub.percussion] : []),
      ],
    };
    // Only one track is drawn, as on the song page: the drum track unless a test says otherwise.
    tracks = [stub.drawn];
    channelVolumes = new Map<number, number>();
    mutedChannels = new Set<number>();
    player = {
      setChannelVolume: vi.fn((channel: number, volume: number) => {
        this.channelVolumes.set(channel, volume);
      }),
    };
    metronomeVolume = 0;
    playerState = 0;
    tickPosition = 0;
    play = vi.fn(() => true);
    pause = vi.fn();
    stop = vi.fn();
    loadMidiForScore = vi.fn();
    destroy = vi.fn();
    changeTrackVolume(tracks: StubTrack[], volume: number) {
      for (const track of tracks) {
        this.player.setChannelVolume(track.playbackInfo.primaryChannel, volume);
        this.player.setChannelVolume(track.playbackInfo.secondaryChannel, volume);
      }
    }
    changeTrackMute(tracks: StubTrack[], mute: boolean) {
      for (const { playbackInfo } of tracks) {
        for (const channel of [playbackInfo.primaryChannel, playbackInfo.secondaryChannel]) {
          if (mute) this.mutedChannels.add(channel);
          else this.mutedChannels.delete(channel);
        }
      }
    }
    takeNewMidi(file: unknown) {
      this.midiLoad.fire(file);
      this.channelVolumes.clear();
      this.midiLoaded.fire();
    }
    becomeReady() {
      this.playerReady.fire();
      for (const track of this.tracks) {
        this.changeTrackVolume([track], track.playbackInfo.volume / 16);
      }
    }
    constructor() {
      stub.apis.push(this as unknown as StubApi);
    }
  };
  return {
    AlphaTabApi: api,
    PlayerMode: { EnabledSynthesizer: 1 },
    ScrollMode: { Continuous: 1 },
    LayoutMode: { Page: 0, Horizontal: 1 },
    synth: { PlayerState: { Playing: 1 } },
    midi: {
      AlphaTabMetronomeEvent,
      NoteOnEvent,
      NoteOffEvent,
      ProgramChangeEvent,
      ControlChangeEvent,
      ControllerType: { BankSelectCoarse: 0, BankSelectFine: 32 },
    },
  };
});
vi.mock('@/features/library/parseScore', () => ({ loadGuitarPro: vi.fn() }));

const alphaTab = await import('@coderline/alphatab');
const { createAlphaTabEngine, CYMBAL_GAIN } = await import('./alphaTabEngine');

const DRUM_GAIN = 2.5;
const METRONOME_VOLUME = 0.8;
const METRONOME_GAIN = metronomeChannelGain(METRONOME_VOLUME);
const BAND_CHANNELS = [0, 1, 2, 3];

/**
 * A MIDI as alphaTab hands it over: the band's channels in use, the kit with a
 * crash to lift, and the second percussion track's notes beside it. Each drum
 * note carries its track, as alphaTab's do.
 */
function midiFile() {
  const { NoteOnEvent } = alphaTab.midi as unknown as {
    NoteOnEvent: new (
      track: number,
      tick: number,
      channel: number,
      key: number,
      velocity: number,
    ) => unknown;
  };
  const events: unknown[] = [
    ...BAND_CHANNELS.map((channel) => new NoteOnEvent(0, 0, channel, 40, 100)),
    new NoteOnEvent(DRUMS.index, 0, DRUM_CHANNEL, 38, 100),
    new NoteOnEvent(DRUMS.index, 0, DRUM_CHANNEL, CRASH, 100),
    ...(stub.withPercussion || stub.percussionFirst
      ? [new NoteOnEvent(stub.percussion.index, 0, DRUM_CHANNEL, TAMBOURINE, 100)]
      : []),
  ];
  const track = { events, addEvent: (event: unknown) => events.push(event) };
  return { tracks: [track] };
}

/** An engine with a song loaded as the service leaves it: the drum boost and the metronome on. */
async function setup({
  songVolume,
  withPercussion = false,
  percussionFirst = false,
  drawn = DRUMS,
}: {
  songVolume?: number;
  withPercussion?: boolean;
  percussionFirst?: boolean;
  drawn?: typeof GUITAR;
} = {}) {
  stub.apis.length = 0;
  stub.withPercussion = withPercussion;
  stub.percussionFirst = percussionFirst;
  // A track's index is its place in the score, which the engine looks it up by.
  stub.drums.index = percussionFirst ? 3 : 2;
  stub.percussion.index = percussionFirst ? 2 : 3;
  stub.drawn = drawn;
  const scrollElement = document.createElement('div');
  const element = document.createElement('div');
  scrollElement.appendChild(element);
  const engine: PlayerEngine = createAlphaTabEngine({ element, scrollElement, layout: 'page' });
  const api = stub.apis[0]!;
  engine.setMetronomeVoice(DEFAULT_METRONOME_VOICE);
  engine.setTrackVolume(DRUMS.index, DRUM_GAIN);
  engine.setMetronomeVolume(METRONOME_VOLUME);
  // Before the synth has any MIDI: nothing to send it to yet.
  if (songVolume !== undefined) engine.setSongVolume(songVolume);
  const ready = async () => {
    api.becomeReady();
    // The engine has the last word a microtask after alphaTab's own reset.
    await Promise.resolve();
  };
  api.takeNewMidi(midiFile());
  await ready();

  // The two channels no track owns, found by the level only each is set to.
  const channelAt = (volume: number) => {
    const found = [...api.channelVolumes].filter(([, each]) => each === volume);
    if (found.length !== 1) throw new Error(`${found.length} channels at ${volume}`);
    return found[0]![0];
  };
  const metronomeChannel = channelAt(METRONOME_GAIN);
  const cymbalChannel = channelAt(DRUM_GAIN * CYMBAL_GAIN * (songVolume ?? 1));
  const volumeOf = (channel: number) => api.channelVolumes.get(channel) ?? 1;
  const restarts = () =>
    api.play.mock.calls.length +
    api.pause.mock.calls.length +
    api.stop.mock.calls.length +
    api.loadMidiForScore.mock.calls.length;
  return { engine, api, ready, metronomeChannel, cymbalChannel, volumeOf, restarts };
}

const ascending = (values: Iterable<number>) => [...values].sort((a, b) => a - b);

describe('the song volume in the engine', () => {
  it('until it is moved, leaves every channel as alphaTab and the drum boost have it', async () => {
    const { api, metronomeChannel, cymbalChannel } = await setup();
    // The band's channels were never sent a volume at all.
    expect(ascending(api.channelVolumes.keys())).toEqual(
      ascending([DRUM_CHANNEL, cymbalChannel, metronomeChannel]),
    );
    expect(api.channelVolumes.get(DRUM_CHANNEL)).toBe(DRUM_GAIN);
  });

  it('turns every track and the cymbals down together, and never the metronome', async () => {
    const { engine, api, metronomeChannel, cymbalChannel, volumeOf, restarts } = await setup();
    api.player.setChannelVolume.mockClear();

    engine.setSongVolume(0.5);

    for (const channel of BAND_CHANNELS) expect(volumeOf(channel)).toBe(0.5);
    expect(volumeOf(DRUM_CHANNEL)).toBe(DRUM_GAIN * 0.5);
    expect(volumeOf(cymbalChannel)).toBe(DRUM_GAIN * CYMBAL_GAIN * 0.5);
    expect(volumeOf(metronomeChannel)).toBe(METRONOME_GAIN);
    const sentTo = api.player.setChannelVolume.mock.calls.map(([channel]) => channel as number);
    expect(sentTo.length).toBeGreaterThan(0);
    expect(sentTo).not.toContain(metronomeChannel);
    expect(restarts()).toBe(0);
  });

  it('set before the song has loaded, is there from the first MIDI on', async () => {
    const { metronomeChannel, cymbalChannel, volumeOf } = await setup({ songVolume: 0.5 });
    for (const channel of BAND_CHANNELS) expect(volumeOf(channel)).toBe(0.5);
    expect(volumeOf(DRUM_CHANNEL)).toBe(DRUM_GAIN * 0.5);
    expect(volumeOf(cymbalChannel)).toBe(DRUM_GAIN * CYMBAL_GAIN * 0.5);
    expect(volumeOf(metronomeChannel)).toBe(METRONOME_GAIN);
  });

  it('is silent at 0, and back at 1 is exactly where it started', async () => {
    const { engine, metronomeChannel, cymbalChannel, volumeOf } = await setup();
    engine.setSongVolume(0);
    for (const channel of [...BAND_CHANNELS, DRUM_CHANNEL, cymbalChannel]) {
      expect(volumeOf(channel)).toBe(0);
    }
    expect(volumeOf(metronomeChannel)).toBe(METRONOME_GAIN);

    engine.setSongVolume(1);
    for (const channel of BAND_CHANNELS) expect(volumeOf(channel)).toBe(1);
    expect(volumeOf(DRUM_CHANNEL)).toBe(DRUM_GAIN);
    expect(volumeOf(cymbalChannel)).toBe(DRUM_GAIN * CYMBAL_GAIN);
  });

  describe.each([
    ['after', { withPercussion: true }],
    ['before', { percussionFirst: true }],
  ])('with a tambourine %s the kit', (_, order) => {
    /** The levels the kit, its cymbals and the tambourine sound at, whichever channels they have. */
    async function percussion() {
      const view = await setup(order);
      expect(view.api.score.tracks.map((track) => track.index)).toEqual([0, 1, 2, 3]);
      const { engine, api, cymbalChannel, metronomeChannel, volumeOf } = view;
      // The first percussion track in the song keeps the drum channel, the other has one of its own.
      const other = [...api.channelVolumes.keys()].filter(
        (channel) => ![DRUM_CHANNEL, cymbalChannel, metronomeChannel].includes(channel),
      );
      expect(other).toHaveLength(1);
      const kitFirst = DRUMS.index < stub.percussion.index;
      const [kit, tambourine] = kitFirst ? [DRUM_CHANNEL, other[0]!] : [other[0]!, DRUM_CHANNEL];
      const levels = () => {
        // The synth's own mute reaches a whole channel, so it is never used here.
        expect([...api.mutedChannels]).toEqual([]);
        return [volumeOf(kit), volumeOf(cymbalChannel), volumeOf(tambourine)];
      };
      return { engine, api, ready: view.ready, levels };
    }
    const FULL = [DRUM_GAIN, DRUM_GAIN * CYMBAL_GAIN, DRUM_GAIN];

    it('both are lifted over the band, and follow the song volume', async () => {
      const { engine, levels } = await percussion();
      expect(levels()).toEqual(FULL);
      engine.setSongVolume(0.5);
      expect(levels()).toEqual(FULL.map((level) => level * 0.5));
      engine.setSongVolume(1);
      expect(levels()).toEqual(FULL);
    });

    it('each is muted without the other, in any order', async () => {
      const { engine, levels } = await percussion();
      engine.setTrackMuted(stub.percussion.index, true);
      engine.setTrackMuted(DRUMS.index, false);
      expect(levels()).toEqual([FULL[0], FULL[1], 0]);
      engine.setTrackMuted(DRUMS.index, true);
      engine.setTrackMuted(stub.percussion.index, false);
      expect(levels()).toEqual([0, 0, FULL[2]]);
      engine.setTrackMuted(DRUMS.index, false);
      expect(levels()).toEqual(FULL);
    });

    it('a mute holds through the song volume, a new MIDI and playerReady', async () => {
      const { engine, api, ready, levels } = await percussion();
      engine.setTrackMuted(stub.percussion.index, true);
      engine.setSongVolume(0.5);
      api.takeNewMidi(midiFile());
      expect(levels()).toEqual([FULL[0]! * 0.5, FULL[1]! * 0.5, 0]);
      await ready();
      expect(levels()).toEqual([FULL[0]! * 0.5, FULL[1]! * 0.5, 0]);
    });
  });

  it('mutes a song’s only drum track through the synth, as alphaTab does any track', async () => {
    const { engine, api } = await setup();
    engine.setTrackMuted(DRUMS.index, true);
    expect([...api.mutedChannels]).toEqual([DRUM_CHANNEL]);
  });

  it('keeps the level the file gives a drawn track that has no boost', async () => {
    // alphaTab sets a drawn track to the file's level on playerReady (the bass here, 12 of
    // 16); the song volume is a gain over that, so 100% is the song as it played before.
    const { engine, volumeOf } = await setup({ drawn: BASS });
    const fileLevel = BASS.playbackInfo.volume / 16;
    expect(volumeOf(BASS.playbackInfo.primaryChannel)).toBe(fileLevel);

    engine.setSongVolume(0.5);
    expect(volumeOf(BASS.playbackInfo.primaryChannel)).toBe(fileLevel * 0.5);
    expect(volumeOf(BASS.playbackInfo.secondaryChannel)).toBe(fileLevel * 0.5);
    expect(volumeOf(GUITAR.playbackInfo.primaryChannel)).toBe(0.5);

    engine.setSongVolume(1);
    expect(volumeOf(BASS.playbackInfo.primaryChannel)).toBe(fileLevel);
    expect(volumeOf(GUITAR.playbackInfo.primaryChannel)).toBe(1);
  });

  it('is sent again after a new MIDI (a metronome voice change) and after playerReady', async () => {
    const { engine, api, ready, volumeOf } = await setup();
    engine.setSongVolume(0.5);

    api.takeNewMidi(midiFile());
    const expected = ascending([
      0.5,
      0.5,
      0.5,
      0.5,
      DRUM_GAIN * 0.5,
      DRUM_GAIN * CYMBAL_GAIN * 0.5,
      METRONOME_GAIN,
    ]);
    expect(ascending(api.channelVolumes.values())).toEqual(expected);

    // alphaTab puts the drawn track back to the file's level right after playerReady.
    await ready();
    expect(ascending(api.channelVolumes.values())).toEqual(expected);
    expect(volumeOf(DRUM_CHANNEL)).toBe(DRUM_GAIN * 0.5);
  });

  it('leaves the mutes alone: a muted track comes back at the song volume', async () => {
    const { engine, api, cymbalChannel, volumeOf } = await setup();
    engine.setTrackMuted(DRUMS.index, true);
    engine.setTrackMuted(GUITAR.index, true);

    engine.setSongVolume(0.5);
    expect(api.mutedChannels).toEqual(new Set([DRUM_CHANNEL, 0, 1]));
    // The cymbals have no track to mute them: their channel is held at 0 with the drums.
    expect(volumeOf(cymbalChannel)).toBe(0);

    engine.setTrackMuted(DRUMS.index, false);
    engine.setTrackMuted(GUITAR.index, false);
    expect(api.mutedChannels.size).toBe(0);
    expect(volumeOf(0)).toBe(0.5);
    expect(volumeOf(DRUM_CHANNEL)).toBe(DRUM_GAIN * 0.5);
    expect(volumeOf(cymbalChannel)).toBe(DRUM_GAIN * CYMBAL_GAIN * 0.5);
  });

  it('a metronome volume change at a lowered song volume moves only the metronome', async () => {
    const { engine, api, metronomeChannel } = await setup();
    engine.setSongVolume(0.5);
    api.player.setChannelVolume.mockClear();

    engine.setMetronomeVolume(0.4);

    expect(api.player.setChannelVolume.mock.calls).toEqual([
      [metronomeChannel, metronomeChannelGain(0.4)],
    ]);
  });
});
