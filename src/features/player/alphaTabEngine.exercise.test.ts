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
    // The paper over a line grows with the notation: its padding is scaled too.
    expect(player.scrollOffsetY).toBe(-30);
  });

  it('is drawn again at another size, once, and keeps its paper', () => {
    const { engine, api } = setup({ exercise: true, scale: 1 });
    engine.loadScore(drillBytes('flam'), [0]);
    engine.setScale(1);
    expect(api.render).not.toHaveBeenCalled();
    engine.setScale(2);
    engine.setScale(2);
    expect(api.settings.display.scale).toBe(2);
    expect(api.settings.player.scrollOffsetY).toBe(-40);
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
    // Left at the new MIDI's own start: tick 0 would be past the grace note before beat one.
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
