/**
 * The slice of alphaTab that PlayerService drives. alphaTabEngine.ts is the
 * real one; tests pass a fake, so the service's state machine is tested
 * without alphaTab, a DOM renderer or Web Audio. Types only: importing this
 * file pulls in nothing.
 */
import type { BarIndexRange } from './barHighlight';
import type { BarTicks, TickRange } from './barTicks';
import type { Meter } from './countIn';
import type { LayoutChoice } from './layout';
import type { MetronomeVoice } from './metronomeSounds';

/** A band for an exercise to be played with (a drill's backing, Unit 38). */
export interface Backing {
  key: string;
  /**
   * Its form as alphaTex, from the app's own catalogue and never from a user.
   * Its bars count quarter notes, as the exercise's do.
   */
  alphaTex: string;
}

/** How a backing is heard: the whole of it at `volume` (0 to 1), its drums or not. */
export interface BackingMix {
  volume: number;
  drumsMuted: boolean;
}

/** Whether this file can contribute a part, before the player's own mix. */
export interface TrackPlayback {
  percussion: boolean;
  hasNotes: boolean;
  /** Generated notes at a nonzero file volume, before mixer mutes. */
  playable: boolean;
}

export type EngineEvents = {
  /** Generated notes, before adding the metronome. Indexed by score track. */
  trackPlayback: readonly TrackPlayback[];
  /** The score parsed. Fires once per load. */
  scoreLoaded: {
    barCount: number;
    /** Each track's name, by track index: the track mixer lists them. */
    trackNames: string[];
    /** The tempo each bar starts at, by 0-based bar index (see tempo.ts). */
    barTempos: number[];
    /** Each bar's time signature, by 0-based bar index (see countIn.ts). */
    barMeters: Meter[];
  };
  /**
   * The MIDI was generated, so ticks can be mapped to bars. May repeat.
   * `leadInTicks` is what plays before bar 1's first beat when playback starts
   * from the very beginning: the grace notes an exercise opens on.
   */
  ticksReady: { bars: BarTicks[]; leadInTicks?: number };
  /** Soundfont and MIDI are both loaded. alphaTab fires this more than once. */
  readyForPlayback: undefined;
  /**
   * The notation finished rendering, so bars have bounds to scroll to. Fires
   * after every render (load, resize, layout), and can come before or after
   * readyForPlayback.
   */
  rendered: undefined;
  /** The synth started or stopped producing sound. */
  stateChanged: { playing: boolean };
  /**
   * Playback position; frequent while playing, and once after each seek. `seek` marks
   * one reported for a move (a seek, a stop's return to the start, a change of speed):
   * no sample was played for it, so it says nothing about sound (23 Test round 2).
   */
  position: { tick: number; seek?: boolean };
  /** The end of the song or range was reached. With looping on, once per pass. */
  finished: undefined;
  error: { error: unknown };
  /** A tap or click landed on a rendered bar. The engine doesn't act on it; the service decides. */
  barTapped: { barIndex: number };
  /**
   * A mouse was pressed on one bar and dragged, so far or (with `done`) until
   * released, to another. Either bar may come first. Touch never reports this:
   * a finger dragging over the score scrolls it. No barTapped follows a drag.
   */
  /**
   * `done` on release; with `cancelled` too when the browser cancelled the
   * press instead (pointercancel), which picks nothing.
   */
  barsDragged: { fromBarIndex: number; toBarIndex: number; done: boolean; cancelled?: true };
};

export interface PlayerEngine {
  on<K extends keyof EngineEvents>(event: K, handler: (payload: EngineEvents[K]) => void): void;
  /** Renders only `trackIndexes`; every track still plays. False when the bytes were refused. */
  loadScore(bytes: Uint8Array, trackIndexes: number[]): boolean;
  /**
   * Loads the soundfonts in order, each over the last, once all are fetched
   * (so playback never starts on the first alone). Rejects when one can't be.
   */
  loadSoundFont(urls: readonly string[]): Promise<void>;
  setLayout(layout: LayoutChoice): void;
  /**
   * How large the notation is drawn: 1 is alphaTab's own size. Only an
   * exercise uses it (`exerciseScale`); a song stays at `NOTATION_SCALE`.
   * A drawing only, like the layout: playback is untouched.
   */
  setScale(scale: number): void;
  /**
   * Whether alphaTab scrolls its box to its own cursor: while it plays, and a
   * frame after every drawing (a new width, a change of layout). On by
   * default. Off while the score is only read under something else that
   * plays (a recording): the cursor is hidden there and says nothing about
   * where the song is, and its scroll lands after, and over, the screen's own
   * (19 QA after fix round 1, issue 1). Draws nothing again; playback is
   * untouched. `scrollToBar` works either way.
   */
  setCursorScroll(on: boolean): void;
  /** Must start audio synchronously: on iOS this has to run inside the tap. */
  play(): void;
  /**
   * Wakes the audio output without playing. Called inside the tap when a
   * count-in comes first, since play() then runs later, outside the gesture.
   */
  unlockAudio(): void;
  pause(): void;
  /** Stops and rewinds to the start of the song or range. */
  stop(): void;
  seek(tick: number): void;
  setSpeed(ratio: number): void;
  setMetronomeVolume(volume: number): void;
  /**
   * What the metronome plays. Set before loadScore it applies to the first
   * MIDI; a change after that rebuilds the MIDI, which stops playback (the
   * position is kept), so the service only sends one while nothing runs.
   * Sending the voice already set does nothing.
   */
  setMetronomeVoice(voice: MetronomeVoice): void;
  setTrackMuted(trackIndex: number, muted: boolean): void;
  /**
   * A track's level in the mix (1 is the file's own; above 1 is louder). Kept
   * and applied again whenever the synth takes a new MIDI or soundfont.
   */
  setTrackVolume(trackIndex: number, volume: number): void;
  /**
   * The gain on everything the song plays (every track, the cymbals with the
   * drums) over the tracks' own levels: 1 is the song as it plays, 0 silent. The
   * metronome is not part of it. Kept and applied again whenever the synth
   * takes a new MIDI or soundfont; never stops, starts or reloads.
   */
  setSongVolume(volume: number): void;
  /**
   * The band that plays with an exercise, or none. It is written into the
   * exercise's own MIDI, so the two are on one clock and neither's seam is
   * heard; what is drawn, and the bars that ticks stand for, are the
   * exercise's alone. Before loadScore it applies to the first MIDI. After
   * that the MIDI is made again: while playing it starts again from the first
   * bar, reporting neither the stop nor the start, and otherwise the position
   * is kept. Does nothing for a song.
   */
  setBacking(backing: Backing | null): void;
  /** Live, and kept across every new MIDI. */
  setBackingMix(mix: BackingMix): void;
  setPlaybackRange(range: TickRange | null): void;
  setLooping(looping: boolean): void;
  /**
   * Marks a range of bars on the score, or clears the mark for null. Only a
   * drawing: playback is untouched. Kept across re-renders (resize, layout).
   */
  setHighlight(range: BarIndexRange | null): void;
  /**
   * Draws only these bars of the score (0-based, inclusive), or the whole
   * score for null. Only a drawing: every bar still plays, and ticks keep
   * their places. Kept across loads; set before loadScore it applies to the
   * first render. Until the new drawing has finished, scrollToBar answers
   * false (its bounds are the old drawing's), so a scroll asked meanwhile
   * waits for `rendered`.
   */
  setVisibleBars(range: BarIndexRange | null): void;
  /**
   * Scrolls the score box so a bar (0-based) can be read, if it isn't all on
   * show already. For when nothing is playing: alphaTab only follows the
   * cursor during playback. Scrolling only; playback is untouched. False when
   * it couldn't tell because the score hasn't rendered yet (no bounds): ask
   * again on `rendered`. True once it could, scrolled or not.
   *
   * With `nextBarIndex`, the bar played after it, the box also turns a line
   * early: when that bar is on a line below that isn't all on show, the
   * bar's own line goes to the top (`scrollToShow`).
   */
  scrollToBar(barIndex: number, nextBarIndex?: number): boolean;
  /**
   * Where a bar (0-based) is drawn in the window at this moment, for a screen
   * that keeps it on show by scrolling the window (a phone's read-along
   * score is as tall as its lines and scrolls with the page: Unit 19). A
   * reading only. Null while the score has no bounds, during a redraw, or
   * for a bar that isn't drawn.
   */
  barRectInWindow(barIndex: number): WindowRect | null;
  destroy(): void;
}

/** A box in the window's coordinates, as `getBoundingClientRect` gives one. */
export interface WindowRect {
  top: number;
  bottom: number;
  left: number;
  right: number;
}

export interface EngineMount {
  /** A backing guide is an excerpt from a collection. Its absolute bar and source tempo are private to the file. */
  backingGuide?: boolean;
  /** Where the notation renders. */
  element: HTMLElement;
  /** The scroll container the cursor keeps in view. */
  scrollElement: HTMLElement;
  layout: LayoutChoice;
  /**
   * The score is an exercise, a few bars played round and round (a drill,
   * Unit 33): its bars are put in one long repeat so the loop has no seam to
   * hear (repeatRounds.ts), drawn once, the paper round it is slimmer, its
   * sticking is in larger letters, and its flams and buzz strokes are played
   * as such (ornaments.ts).
   */
  exercise?: boolean;
  /** The size the notation is first drawn at (`setScale`), so it is never drawn at another first. */
  scale?: number;
}

/**
 * `signal` aborts when the mount is abandoned (unmount, or StrictMode's first
 * pass). A factory that loads code first should check it before building an
 * engine: alphaTab's destroy() empties the host element, so destroying a
 * cancelled engine would wipe the live one's score from the shared element.
 */
export type EngineFactory = (mount: EngineMount, signal: AbortSignal) => Promise<PlayerEngine>;
