/**
 * A metronome voice change while playing (createMetronomeTrack): alphaTab stops
 * to rebuild the MIDI, and the engine starts it again from the right tick,
 * hiding that stop and start from the service but never a "playing" the
 * service is still waiting for. alphaTab is a stub that records play and seek;
 * the real synth is alphaTabEngine.metronome.test.ts.
 */
import { DEFAULT_METRONOME_VOICE, type MetronomeVoice } from './metronomeSounds';
import type { PlayerEngine } from './playerEngine';

const PLAYING = 1;
const PAUSED = 0;

interface StubApi {
  playerState: number;
  tickPosition: number;
  play: ReturnType<typeof vi.fn>;
  midiLoad: { fire(arg: unknown): void };
  midiLoaded: { fire(arg?: unknown): void };
  playerStateChanged: { fire(arg: unknown): void };
  playerPositionChanged: { fire(arg: unknown): void };
  loadMidiForScore: ReturnType<typeof vi.fn>;
}

const stub = vi.hoisted(() => ({ apis: [] as StubApi[] }));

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
    ) {}
  }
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
    score = { tracks: [] };
    player = { setChannelVolume: vi.fn() };
    metronomeVolume = 0;
    playerState = PAUSED;
    tickPosition = 0;
    play = vi.fn(() => true);
    pause = vi.fn();
    stop = vi.fn();
    // alphaTab stops for a new MIDI: "paused" and the range's start reported.
    loadMidiForScore = vi.fn(() => {
      this.playerState = PAUSED;
      this.playerStateChanged.fire({ state: PAUSED });
      this.playerPositionChanged.fire({ currentTick: 0 });
    });
    destroy = vi.fn();
    constructor() {
      stub.apis.push(this as unknown as StubApi);
    }
  };
  return {
    AlphaTabApi: api,
    PlayerMode: { EnabledSynthesizer: 1 },
    ScrollMode: { Continuous: 1 },
    LayoutMode: { Page: 0, Horizontal: 1 },
    synth: { PlayerState: { Playing: PLAYING } },
    midi: {
      AlphaTabMetronomeEvent,
      NoteOnEvent: MidiEvent,
      NoteOffEvent: MidiEvent,
      ProgramChangeEvent: MidiEvent,
      ControlChangeEvent: MidiEvent,
      ControllerType: { BankSelectCoarse: 0, BankSelectFine: 32 },
    },
  };
});
vi.mock('@/features/library/parseScore', () => ({ loadGuitarPro: vi.fn() }));

const { createAlphaTabEngine } = await import('./alphaTabEngine');

const COWBELL: MetronomeVoice = { ...DEFAULT_METRONOME_VOICE, sound: 'cowbell' };
const CLAVES: MetronomeVoice = { ...COWBELL, accentSound: 'claves' };

function setup() {
  stub.apis.length = 0;
  const scrollElement = document.createElement('div');
  const element = document.createElement('div');
  scrollElement.appendChild(element);
  const engine: PlayerEngine = createAlphaTabEngine({ element, scrollElement, layout: 'page' });
  const api = stub.apis[0]!;
  // A first MIDI, so the metronome has its channel.
  const track = { events: [] as unknown[], addEvent: (e: unknown) => track.events.push(e) };
  api.midiLoad.fire({ tracks: [track] });
  api.midiLoaded.fire();

  const states: boolean[] = [];
  const ticks: number[] = [];
  engine.on('stateChanged', ({ playing }) => states.push(playing));
  engine.on('position', ({ tick }) => ticks.push(tick));

  const alphaTabPlays = () => {
    api.playerState = PLAYING;
    api.playerStateChanged.fire({ state: PLAYING });
  };
  return { engine, api, states, ticks, alphaTabPlays };
}

describe('a metronome voice change while playing', () => {
  it('plays again from the same tick, hiding the stop and the start', () => {
    const { engine, api, states, ticks, alphaTabPlays } = setup();
    engine.play();
    alphaTabPlays();
    api.tickPosition = 4800;
    states.length = 0;
    api.play.mockClear();

    engine.setMetronomeVoice(COWBELL);
    api.midiLoaded.fire();
    expect(api.play).toHaveBeenCalledTimes(1);
    expect(api.tickPosition).toBe(4800);
    alphaTabPlays();

    expect(states).toEqual([]);
    expect(ticks).not.toContain(0);
  });

  it('forwards the restart\'s "playing" when the service never heard the first', () => {
    const { engine, api, states, alphaTabPlays } = setup();
    // A count-in's downbeat: play asked, alphaTab not playing yet.
    engine.play();
    engine.setMetronomeVoice(COWBELL);
    api.midiLoaded.fire();
    alphaTabPlays();

    expect(states).toEqual([true]);
  });

  it('restarts from a seek made while the MIDI was being rebuilt', () => {
    const { engine, api, alphaTabPlays } = setup();
    engine.play();
    alphaTabPlays();
    api.tickPosition = 4800;

    engine.setMetronomeVoice(COWBELL);
    engine.seek(9600);
    api.midiLoaded.fire();

    expect(api.tickPosition).toBe(9600);
  });

  // Free practice's backing is a range of one score, changed without a seek (#72).
  it.each(['before', 'after'] as const)(
    'restarts at the start of a range set just %s the change, not at the old tick outside it',
    (when) => {
      const { engine, api, alphaTabPlays } = setup();
      engine.setPlaybackRange({ startTick: 0, endTick: 7680 });
      engine.play();
      alphaTabPlays();
      // alphaTab's own position lags: the worker moves to a new range and says so later.
      api.tickPosition = 4800;
      api.play.mockClear();

      if (when === 'before') engine.setPlaybackRange({ startTick: 9600, endTick: 17280 });
      engine.setMetronomeVoice(COWBELL);
      if (when === 'after') engine.setPlaybackRange({ startTick: 9600, endTick: 17280 });
      api.midiLoaded.fire();

      expect(api.play).toHaveBeenCalledTimes(1);
      expect(api.tickPosition).toBe(9600);
    },
  );

  it('keeps its tick inside the range', () => {
    const { engine, api, alphaTabPlays } = setup();
    engine.setPlaybackRange({ startTick: 3840, endTick: 7680 });
    engine.play();
    alphaTabPlays();
    api.tickPosition = 4800;

    engine.setMetronomeVoice(COWBELL);
    api.midiLoaded.fire();

    expect(api.tickPosition).toBe(4800);
  });

  // From 23 Test: two changes close together (the sound, then beat one's; or two arrow
  // keys on the select). Each is a rebuild, and the second can land in any window of the first.
  it('a second change before the first new MIDI is in plays again once, from the same tick', () => {
    const { engine, api, states, alphaTabPlays } = setup();
    engine.play();
    alphaTabPlays();
    api.tickPosition = 4800;
    states.length = 0;
    api.play.mockClear();

    engine.setMetronomeVoice(COWBELL);
    engine.setMetronomeVoice(CLAVES);
    api.midiLoaded.fire();
    api.midiLoaded.fire();
    alphaTabPlays();

    expect(api.play).toHaveBeenCalledTimes(1);
    expect(api.tickPosition).toBe(4800);
    expect(states).toEqual([]);
  });

  it('a second change after the first restart was asked for, before alphaTab says it plays, is started again too', () => {
    const { engine, api, states, ticks, alphaTabPlays } = setup();
    engine.play();
    alphaTabPlays();
    api.tickPosition = 4800;
    states.length = 0;
    api.play.mockClear();

    engine.setMetronomeVoice(COWBELL);
    api.midiLoaded.fire();
    expect(api.play).toHaveBeenCalledTimes(1);
    // alphaTab has been told to play and has not said so yet: the second change stops it again.
    engine.setMetronomeVoice(CLAVES);
    api.midiLoaded.fire();

    expect(api.play).toHaveBeenCalledTimes(2);
    expect(api.tickPosition).toBe(4800);
    alphaTabPlays();
    // Neither stop nor either start was the user's.
    expect(states).toEqual([]);
    expect(ticks).not.toContain(0);
  });

  it('a "playing" from the first restart, arriving after the second change, does not end the hiding early', () => {
    const { engine, api, states, alphaTabPlays } = setup();
    engine.play();
    alphaTabPlays();
    api.tickPosition = 4800;
    states.length = 0;
    api.play.mockClear();

    engine.setMetronomeVoice(COWBELL);
    api.midiLoaded.fire();
    engine.setMetronomeVoice(CLAVES);
    // On its way from the worker since the first restart: alphaTab plays, then stops for the new MIDI.
    alphaTabPlays();
    api.playerState = PAUSED;
    api.playerStateChanged.fire({ state: PAUSED });
    api.midiLoaded.fire();
    alphaTabPlays();

    expect(api.play).toHaveBeenCalledTimes(2);
    expect(states).toEqual([]);
  });

  it('a pause after two changes close together still starts nothing again', () => {
    const { engine, api, alphaTabPlays } = setup();
    engine.play();
    alphaTabPlays();
    api.play.mockClear();

    engine.setMetronomeVoice(COWBELL);
    api.midiLoaded.fire();
    engine.setMetronomeVoice(CLAVES);
    engine.pause();
    api.midiLoaded.fire();

    expect(api.play).toHaveBeenCalledTimes(1);
  });

  it('a change while paused starts nothing, however many', () => {
    const { engine, api } = setup();
    api.tickPosition = 1920;

    engine.setMetronomeVoice(COWBELL);
    api.midiLoaded.fire();
    engine.setMetronomeVoice(CLAVES);
    api.midiLoaded.fire();

    expect(api.play).not.toHaveBeenCalled();
    expect(api.tickPosition).toBe(1920);
  });

  it('starts nothing again after a pause during the rebuild', () => {
    const { engine, api, alphaTabPlays } = setup();
    engine.play();
    alphaTabPlays();
    api.play.mockClear();

    engine.setMetronomeVoice(COWBELL);
    engine.pause();
    api.midiLoaded.fire();

    expect(api.play).not.toHaveBeenCalled();
  });
});

// 23 Test, round 2: free practice takes a position as proof that the click sounds, and
// alphaTab reports one for every move too (a seek, a stop's return to the start, a change
// of speed), with no sample played. The engine says which a position is.
describe('what a reported position is', () => {
  it('one for samples the output played is passed on as it is, and one for a move is marked a seek', () => {
    const { engine, api, alphaTabPlays } = setup();
    const reported: unknown[] = [];
    engine.on('position', (position) => reported.push(position));
    engine.play();
    alphaTabPlays();

    api.playerPositionChanged.fire({ currentTick: 960, isSeek: false });
    api.playerPositionChanged.fire({ currentTick: 0, isSeek: true });
    api.playerPositionChanged.fire({ currentTick: 10, isSeek: false });

    expect(reported).toEqual([{ tick: 960 }, { tick: 0, seek: true }, { tick: 10 }]);
  });
});
