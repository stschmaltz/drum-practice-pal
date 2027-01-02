/**
 * What the engine does for an exercise and never for a song: its size and
 * letters, the paper it keeps over a line, and flams that are timed again when
 * the tempo has moved, but never under playback. alphaTab's API is a stub over
 * its real models, so the scores are the drills' own files; how it all sounds
 * is ornaments.test.ts.
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { model } from '@coderline/alphatab';
import { GROOVES } from '@/features/freePractice/grooves/catalogue';
import { DEFAULT_METRONOME_VOICE } from './metronomeSounds';
import type { PlayerEngine } from './playerEngine';
import { SCORE_RESOURCES } from './scoreTheme';

const PLAYING = 1;

interface StubApi {
  settings: {
    display: {
      scale: number;
      justifyLastSystem?: boolean;
      resources: { elementFonts?: Map<number, model.Font> };
    };
    player: { scrollOffsetY: number };
  };
  score: model.Score | null;
  playerState: number;
  playbackSpeed: number;
  tickPosition: number;
  midiTickShift: number;
  render: ReturnType<typeof vi.fn>;
  loadMidiForScore: ReturnType<typeof vi.fn>;
  player: { setChannelVolume: ReturnType<typeof vi.fn> };
  play: ReturnType<typeof vi.fn>;
  midiLoad: { fire(arg: unknown): void };
  midiLoaded: { fire(arg?: unknown): void };
  playerStateChanged: { fire(arg: unknown): void };
}
const stub = vi.hoisted(() => ({ apis: [] as unknown[] }));

vi.mock('@coderline/alphatab', async (importOriginal) => {
  class Event {
    private handlers: ((arg: unknown) => void)[] = [];
    on(handler: (arg: unknown) => void) {
      this.handlers.push(handler);
    }
    fire(arg?: unknown) {
      for (const handler of this.handlers) handler(arg);
    }
  }
  class AlphaTabApi {
    boundsLookup = null;
    postRenderFinished = new Event();
    renderer = { partialRenderFinished: new Event() };
    scoreLoaded = new Event();
    midiLoad = new Event();
    midiLoaded = new Event();
    playerReady = new Event();
    playerStateChanged = new Event();
    playerPositionChanged = new Event();
    score: unknown = null;
    tracks = [];
    player = { setChannelVolume: vi.fn() };
    playerState = 0;
    playbackSpeed = 1;
    metronomeVolume = 0;
    tickPosition = 0;
    midiTickShift = 0;
    updateSettings = vi.fn();
    render = vi.fn();
    play = vi.fn(() => true);
    pause = vi.fn();
    stop = vi.fn();
    destroy = vi.fn();
    loadMidiForScore = vi.fn();
    load = vi.fn((score: unknown) => {
      this.score = score;
      return true;
    });
    constructor(
      _element: unknown,
      public settings: { display: object; player: object },
    ) {
      stub.apis.push(this);
    }
  }
  return { ...(await importOriginal<object>()), AlphaTabApi };
});

const { createAlphaTabEngine } = await import('./alphaTabEngine');

const drillBytes = (key: string) =>
  new Uint8Array(readFileSync(join(process.cwd(), 'src/features/drills/scores', `${key}.gp`)));

function setup(mount: { exercise?: boolean; scale?: number }) {
  stub.apis.length = 0;
  const scrollElement = document.createElement('div');
  const element = document.createElement('div');
  scrollElement.appendChild(element);
  const engine: PlayerEngine = createAlphaTabEngine({
    element,
    scrollElement,
    layout: 'page',
    ...mount,
  });
  const api = stub.apis[0] as StubApi;
  /** A new MIDI is in, as alphaTab says so: the metronome gets its channel. */
  const midiIsIn = () => {
    const track = { events: [] as unknown[], addEvent: (e: unknown) => track.events.push(e) };
    api.midiLoad.fire({ tracks: [track], tickShift: 0 });
    api.midiLoaded.fire();
  };
  const says = (state: number) => {
    api.playerState = state;
    api.playerStateChanged.fire({ state });
  };
  return { engine, api, midiIsIn, says };
}

/** A flam drill opened at `bpm`, as the service does it: the speed first, then the score. */
function openFlam(bpm: number, exercise = true) {
  const view = setup({ exercise });
  view.engine.setSpeed(bpm / 120);
  view.engine.loadScore(drillBytes('flam'), [0]);
  view.midiIsIn();
  view.api.loadMidiForScore.mockClear();
  /** How far ahead of its main note the first grace note is now, in ms at `at` BPM. */
  const gapMs = (at: number) => {
    const main = view.api.score!.tracks[0]!.staves[0]!.bars[0]!.voices[0]!.beats[1]!;
    const grace = main.graceGroup!.beats[0]!;
    return ((main.playbackStart - grace.playbackStart) * 60_000) / (at * 960);
  };
  return { ...view, gapMs };
}

describe('how an exercise is drawn', () => {
  it('is as large as it is mounted, with upright bold sticking and its lines spread over the paper', () => {
    const { api } = setup({ exercise: true, scale: 1.5 });
    const { display, player } = api.settings;
    expect(display.scale).toBe(1.5);
    expect(display.justifyLastSystem).toBe(true);
    const font = [...display.resources.elementFonts!.values()][0]!;
    expect(font.toCssString()).toBe('bold 15px Arial, sans-serif');
    expect(player.scrollOffsetY).toBe(-20);
  });

  it('is drawn again at another size, once', () => {
    const { engine, api } = setup({ exercise: true, scale: 1 });
    engine.loadScore(drillBytes('flam'), [0]);
    engine.setScale(1);
    expect(api.render).not.toHaveBeenCalled();
    engine.setScale(2);
    engine.setScale(2);
    expect(api.settings.display.scale).toBe(2);
    expect(api.render).toHaveBeenCalledTimes(1);
    expect(api.loadMidiForScore).not.toHaveBeenCalled();
  });

  it('changes nothing for a song', () => {
    const { display, player } = setup({}).api.settings;
    expect(display.scale).toBe(1);
    expect(display.resources).toEqual(SCORE_RESOURCES);
    expect(display).not.toHaveProperty('justifyLastSystem');
    expect(player.scrollOffsetY).toBeCloseTo(0);
  });
});

describe('an exercise’s flams as the tempo moves', () => {
  it('are placed for the tempo it opens at', () => {
    expect(openFlam(60).gapMs(60)).toBeCloseTo(30, 0);
    expect(openFlam(200).gapMs(200)).toBeCloseTo(30, 0);
  });

  it('are placed again while nothing plays, once the tempo has moved too far', () => {
    const { engine, api, gapMs } = openFlam(60);
    engine.setSpeed(75 / 120);
    expect(api.loadMidiForScore).not.toHaveBeenCalled();
    engine.setSpeed(120 / 120);
    expect(api.loadMidiForScore).toHaveBeenCalledTimes(1);
    expect(gapMs(120)).toBeCloseTo(30, 0);
  });

  it('never stop playback for it: a tempo changed while playing waits for the stop', () => {
    const { engine, api, midiIsIn, says, gapMs } = openFlam(60);
    engine.play();
    // Asked to play and not yet heard to: a new MIDI now would be a start that never comes.
    engine.setSpeed(1);
    says(PLAYING);
    engine.setSpeed(1.2);
    expect(api.loadMidiForScore).not.toHaveBeenCalled();

    api.tickPosition = 4000;
    engine.stop();
    expect(api.loadMidiForScore).toHaveBeenCalledTimes(1);
    expect(gapMs(144)).toBeCloseTo(30, 0);
    // No tick is set after it: a new MIDI stands at its very start, and tick 0 is already past
    // the grace note before beat one.
    expect(api.tickPosition).toBe(4000);
    midiIsIn();
    engine.stop();
    expect(api.loadMidiForScore).toHaveBeenCalledTimes(1);
  });

  it('are placed for the tempo now when a metronome sound rebuilds the MIDI anyway', () => {
    const { engine, api, says, gapMs } = openFlam(60);
    engine.play();
    says(PLAYING);
    engine.setSpeed(1);
    engine.setMetronomeVoice({ ...DEFAULT_METRONOME_VOICE, sound: 'cowbell' });
    expect(api.loadMidiForScore).toHaveBeenCalledTimes(1);
    expect(gapMs(120)).toBeCloseTo(30, 0);
  });

  it('are a song’s own business in a song, and a drill with none is never made again', () => {
    const song = openFlam(60, false);
    song.engine.setSpeed(2);
    song.engine.stop();
    expect(song.api.loadMidiForScore).not.toHaveBeenCalled();
    expect(song.gapMs(120)).toBeCloseTo(62.5, 0);

    const { engine, api } = setup({ exercise: true });
    engine.loadScore(drillBytes('single-paradiddle'), [0]);
    engine.setSpeed(2);
    engine.stop();
    expect(api.loadMidiForScore).not.toHaveBeenCalled();
  });

  it('say how much plays before beat one, for an exercise only', () => {
    for (const [exercise, leadInTicks] of [
      [true, 29],
      [false, 0],
    ] as const) {
      const { engine, api } = setup({ exercise });
      const heard: unknown[] = [];
      engine.on('ticksReady', (event) => heard.push(event));
      api.midiTickShift = 29;
      api.midiLoaded.fire();
      expect(heard).toEqual([{ bars: [], leadInTicks }]);
    }
  });
});

describe('where a new metronome sound leaves playback that is stopped', () => {
  const LOOP = { startTick: 7680, endTick: 15_360 };
  const OTHER = { startTick: 19_200, endTick: 23_040 };
  const change = (engine: PlayerEngine) =>
    engine.setMetronomeVoice({ ...DEFAULT_METRONOME_VOICE, sound: 'cowbell' });

  /** A song with a new MIDI that stands at its start, and a stop alphaTab answers when told to. */
  function openSong() {
    const view = setup({});
    const { engine, api, midiIsIn, says } = view;
    engine.loadScore(drillBytes('four-on-a-hand'), [0]);
    midiIsIn();
    api.loadMidiForScore.mockImplementation(() => {
      api.tickPosition = 0;
    });
    const playAndStop = () => {
      engine.play();
      says(PLAYING);
      api.tickPosition = 9000;
      engine.stop();
    };
    /** alphaTab's position is its range's start by the time it says that it stopped. */
    const answerStop = (tick: number) => {
      api.tickPosition = tick;
      api.playerState = 0;
      api.playerStateChanged.fire({ state: 0, stopped: true });
    };
    return { ...view, playAndStop, answerStop };
  }

  it('is the first bar of a loop that has been left since, not the song’s', () => {
    const { engine, api, playAndStop, answerStop } = openSong();
    engine.setPlaybackRange(LOOP);
    playAndStop();
    answerStop(LOOP.startTick);
    engine.setPlaybackRange(null);
    change(engine);
    expect(api.tickPosition).toBe(LOOP.startTick);
  });

  it('is that bar too when nothing has been played since the score was loaded', () => {
    const { engine, api } = openSong();
    engine.setPlaybackRange(LOOP);
    api.tickPosition = LOOP.startTick;
    engine.setPlaybackRange(null);
    change(engine);
    expect(api.tickPosition).toBe(LOOP.startTick);
  });

  it('is where the stop goes while alphaTab has yet to answer it: the range it had then, or a new one', () => {
    for (const [next, tick] of [
      [null, LOOP.startTick],
      [OTHER, OTHER.startTick],
    ] as const) {
      const { engine, api, playAndStop } = openSong();
      engine.setPlaybackRange(LOOP);
      playAndStop();
      engine.setPlaybackRange(next);
      change(engine);
      expect(api.tickPosition).toBe(tick);
    }
  });

  it('is the bar sought after a stop, answered or not', () => {
    for (const answered of [true, false]) {
      const { engine, api, playAndStop, answerStop } = openSong();
      playAndStop();
      if (answered) answerStop(0);
      engine.seek(3840);
      change(engine);
      expect(api.tickPosition).toBe(3840);
    }
  });
});

describe('a backing with an exercise', () => {
  const rock = GROOVES.find((groove) => groove.key === 'rock')!;
  const shuffle = GROOVES.find((groove) => groove.key === 'shuffle')!;
  const rounds = (api: StubApi) => api.score!.masterBars.at(-1)!.repeatCount;

  /** A drill of ten bars of two beats, which go round 24 times, alone or with a form of 32. */
  function openLadder(mount: { exercise?: boolean } = { exercise: true }) {
    const view = setup(mount);
    const load = () => view.engine.loadScore(drillBytes('subdivision-ladder'), [0]);
    return { ...view, load };
  }

  it('is in the first MIDI when it is chosen before the score is there', () => {
    const { engine, api, load, midiIsIn } = openLadder();
    engine.setBacking(rock);
    load();
    expect(rounds(api)).toBe(24);
    expect(api.loadMidiForScore).not.toHaveBeenCalled();
    midiIsIn();
    // Bass, keys, kit and its cymbals, and the metronome.
    const sent = new Set(api.player.setChannelVolume.mock.calls.map(([channel]) => channel));
    expect(sent.size).toBe(5);
  });

  it('chosen at rest, is in a new MIDI of whole forms, with the place kept and nothing started', () => {
    const { engine, api, load, midiIsIn } = openLadder();
    load();
    midiIsIn();
    // Cut to nine bars of two beats: with a form of 48, both end together every 144.
    api.score!.masterBars.length = 9;
    api.tickPosition = 1920;
    engine.setBacking(shuffle);
    expect(rounds(api) * 18).toBe(576);
    expect(api.loadMidiForScore).toHaveBeenCalledTimes(1);
    midiIsIn();
    expect(api.tickPosition).toBe(1920);
    expect(api.play).not.toHaveBeenCalled();
    engine.setBacking(null);
    expect(rounds(api)).toBe(27);
    expect(api.loadMidiForScore).toHaveBeenCalledTimes(2);
  });

  it('chosen while it plays, goes on from the very start with no stop or start reported', () => {
    const { engine, api, load, midiIsIn, says } = openLadder();
    const states: unknown[] = [];
    engine.on('stateChanged', (state) => states.push(state));
    load();
    midiIsIn();
    engine.play();
    says(PLAYING);
    expect(states).toEqual([{ playing: true }]);

    api.tickPosition = 7777;
    engine.setBacking(rock);
    says(0);
    // A new MIDI stands at its very start by itself, before a grace note on beat one.
    api.tickPosition = 0;
    // A sound changed meanwhile doesn't bring the old place back.
    engine.setMetronomeVoice({ ...DEFAULT_METRONOME_VOICE, sound: 'cowbell' });
    midiIsIn();
    expect(api.tickPosition).toBe(0);
    expect(api.play).toHaveBeenCalledTimes(2);
    says(PLAYING);
    expect(states).toEqual([{ playing: true }]);
    says(0);
    expect(states).toEqual([{ playing: true }, { playing: false }]);
  });

  it('stays stopped when Pause comes while the new MIDI is on its way', () => {
    const { engine, api, load, midiIsIn, says } = openLadder();
    load();
    midiIsIn();
    engine.play();
    says(PLAYING);
    engine.setBacking(rock);
    engine.stop();
    says(0);
    midiIsIn();
    expect(api.play).toHaveBeenCalledTimes(1);
  });

  it('chosen just after Pause starts nothing, though alphaTab has yet to say that it stopped', () => {
    const { engine, api, load, midiIsIn, says } = openLadder();
    load();
    midiIsIn();
    engine.play();
    says(PLAYING);
    // Nor has it gone back to the start: the next Play is from there, not from here.
    const setTick = vi.fn();
    Object.defineProperty(api, 'tickPosition', { get: () => 5000, set: setTick });
    engine.stop();
    engine.setBacking(rock);
    // The metronome's sounds go the same way.
    engine.setMetronomeVoice({ ...DEFAULT_METRONOME_VOICE, sound: 'cowbell' });
    midiIsIn();
    says(0);
    expect(api.play).toHaveBeenCalledTimes(1);
    expect(setTick).not.toHaveBeenCalled();
    // And Play after it is a start like any other, which a later choice carries on.
    engine.play();
    says(PLAYING);
    engine.setBacking(null);
    midiIsIn();
    expect(api.play).toHaveBeenCalledTimes(3);
  });

  it('has its drums off before the sound comes, and live levels over a song’s own lift', () => {
    const { engine, api, load, midiIsIn, says } = openLadder();
    const levels = () => {
      const last = new Map<number, number>();
      for (const [channel, level] of api.player.setChannelVolume.mock.calls as [number, number][])
        last.set(channel, level);
      return last;
    };
    engine.setTrackVolume(0, 2.5);
    load();
    midiIsIn();
    engine.play();
    says(PLAYING);
    engine.setBacking(rock);
    engine.setBackingMix({ volume: 0.5, drumsMuted: true });
    let whenItPlayed = new Map<number, number>();
    api.play.mockImplementation(() => {
      whenItPlayed = levels();
      return true;
    });
    midiIsIn();
    // The stub's MIDI has no channels of its own, so the band's are the first: kit, cymbals,
    // bass, keys. The kit's was the metronome's in the MIDI before.
    const of = (map: Map<number, number>) => [0, 1, 2, 3].map((channel) => map.get(channel));
    expect(of(whenItPlayed)).toEqual([0, 0, 0.5, 0.5]);

    engine.setBackingMix({ volume: 1, drumsMuted: false });
    expect(of(levels())).toEqual([2.5, 15, 1, 1]);
    engine.setBackingMix({ volume: 0, drumsMuted: false });
    expect(of(levels())).toEqual([0, 0, 0, 0]);
  });

  it('is nothing to a song', () => {
    const { engine, api, load, midiIsIn } = openLadder({ exercise: false });
    load();
    midiIsIn();
    engine.setBacking(rock);
    expect(api.loadMidiForScore).not.toHaveBeenCalled();
  });
});
