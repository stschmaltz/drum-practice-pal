/**
 * PlayerEngine over alphaTab. The only player module that imports alphaTab;
 * usePlayer loads it with import(), so alphaTab stays out of the main bundle.
 * Kept from the Unit 01 spike: fontDirectory, the soundfont fetched as bytes
 * (so a failed fetch can be reported), one scroll container for both layouts.
 */
import * as alphaTab from '@coderline/alphatab';
import { loadGuitarPro } from '@/features/library/parseScore';
import { highlightRects, type BarIndexRange } from './barHighlight';
import { barIndexAtPoint, type SystemBoundsLike } from './barHitTest';
import { barBounds, scrollToShow, withLeadInOnShow } from './barScroll';
import { barMeters } from './countIn';
import { TICKS_PER_QUARTER, type BarTicks } from './barTicks';
import { createEmitter, type Emitter } from './emitter';
import type { LayoutChoice } from './layout';
import type {
  Backing,
  BackingMix,
  EngineEvents,
  EngineMount,
  PlayerEngine,
  TrackPlayback,
  WindowRect,
} from './playerEngine';
import {
  buzzBounces,
  hasOrnaments,
  markBuzzes,
  msToTicks,
  ornamentsStillFit,
  placeFlams,
  playedBuzzes,
} from './ornaments';
import { movedBeyondTap, type PointerPoint } from './tapGesture';
import { repeatRounds, setRounds } from './repeatRounds';
import { NOTATION_SCALE, SCORE_RESOURCES, STICKING_FONT } from './scoreTheme';
import { barStartTempos } from './tempo';
import {
  DEFAULT_METRONOME_VOICE,
  freeChannel,
  isSameVoice,
  metronomeChannelGain,
  metronomeKeys,
  metronomeNotes,
  PERCUSSION_CHANNEL,
  type MetronomeBeat,
  type MetronomeVoice,
} from './metronomeSounds';

/** Engine events the engine raises itself rather than forwarding from alphaTab. */
type LocalEvents = Pick<EngineEvents, 'barTapped' | 'barsDragged' | 'trackPlayback'>;

/** A pointer that went down on the score and hasn't been released yet. */
interface Press {
  down: PointerPoint;
  /** The bar it went down on; null for the margins. */
  barIndex: number | null;
  /** Only a mouse drags a range: a finger dragging over the score scrolls it. */
  mouse: boolean;
  /** The last bar a drag reported; null unless the press turned into a drag. */
  draggedTo: number | null;
}

/** Paper round an exercise's notation, across and down: alphaTab's own 35 px a side costs a phone a sixth of its line. */
const EXERCISE_PADDING: [across: number, down: number] = [16, 20];

export function createAlphaTabEngine({
  element,
  scrollElement,
  layout,
  backingGuide,
  exercise = false,
  scale = NOTATION_SCALE,
}: EngineMount): PlayerEngine {
  // destroy() aborts it, so leaving mid-load stops the download and never feeds a destroyed api.
  const soundFontDownload = new AbortController();
  // alphaTab's own click handling is off (below), so taps are hit-tested in watchScorePointer.
  const local = createEmitter<LocalEvents>();
  /** Paper left on show over the playing line: an exercise's own margin, or its line sits on the box's edge. */
  const paperAbove = exercise ? EXERCISE_PADDING[1] : 0;
  const api = new alphaTab.AlphaTabApi(element, {
    // Without this, production builds look for fonts next to the lazy chunk
    // (/assets/font/) and nothing renders. The Vite plugin copies them to public/font.
    core: { fontDirectory: '/font/' },
    // The collection's bar 766 is the first bar to the player. Its written quarter
    // tempo can also differ from the actual click, especially on a 12/8 backing.
    ...(backingGuide && {
      notation: {
        elements: new Map([
          [alphaTab.NotationElement.BarNumber, false],
          [alphaTab.NotationElement.EffectTempo, false],
        ]),
      },
    }),
    // Colours and size from the design tokens (scoreTheme.ts).
    display: {
      layoutMode: toLayoutMode(layout),
      scale,
      resources: exercise ? exerciseResources() : SCORE_RESOURCES,
      // Its last line, often its only one, is spread over the paper like the rest: alphaTab's own
      // way leaves it as short as its notes allow, and a third of a laptop's paper blank.
      ...(exercise ? { padding: EXERCISE_PADDING, justifyLastSystem: true } : {}),
    },
    // How many rounds the repeat is written with says nothing to a reader ("120x").
    notation: exercise
      ? { elements: new Map([[alphaTab.NotationElement.RepeatCount, false]]) }
      : {},
    player: {
      playerMode: alphaTab.PlayerMode.EnabledSynthesizer,
      // Loaded by loadSoundFont() below, so a failed fetch reaches the UI.
      soundFont: null,
      scrollElement,
      enableCursor: true,
      // Keeps the playing bar in view: page layout brings its line to the top
      // of the scroll box, horizontal layout brings the bar to the left edge.
      scrollMode: alphaTab.ScrollMode.Continuous,
      scrollOffsetY: -paperAbove,
      // alphaTab's click handling seeks and selects ranges on mousedown, behind
      // PlayerService's back and on the first touch of a scroll. Taps come
      // through watchScorePointer instead, as the barTapped event.
      enableUserInteraction: false,
    },
  });

  // A render asked for here (bars to draw, layout) hasn't finished: the bounds are the last
  // drawing's, so a scroll would aim at where a bar was. Registered before anything else
  // listens to postRenderFinished, so it is cleared before the service hears `rendered`.
  let redrawing = false;
  api.postRenderFinished.on(() => {
    redrawing = false;
  });
  /** Applies changed display settings: drawn again now if there is a score, else at its load. */
  const redraw = () => {
    api.updateSettings();
    if (!api.score) return;
    redrawing = true;
    api.render();
  };

  // Read afresh each time: the bounds change with every layout, and are null until the first.
  const staffSystems = () => api.boundsLookup?.staffSystems ?? [];
  const stopKeepingLeadIn = keepLeadInOnShow(scrollElement, staffSystems);
  const stopWatchingPointer = watchScorePointer(element, scrollElement, staffSystems, local);
  const highlight = createHighlightLayer(element, staffSystems);
  // Bounds change with every layout (resize, page or horizontal). alphaTab
  // renders lazily, so the layer is also redrawn as each part of the score
  // renders, in case bars further down only get their bounds then.
  api.postRenderFinished.on(highlight.draw);
  api.renderer.partialRenderFinished.on(highlight.draw);
  // Before the metronome writes, so it sees these channels as taken.
  let percussionChannels: ReadonlyMap<number, PercussionChannels> = new Map();
  api.midiLoad.on((file) => {
    // Inspect the original channels before splitting percussion or adding click notes.
    if (api.score) local.emit('trackPlayback', trackPlaybackFor(api.score, file));
    percussionChannels = splitPercussion(
      file,
      (trackIndex) => api.score?.tracks[trackIndex]?.playbackInfo.program ?? 0,
    );
  });
  const ornaments = exercise ? createOrnaments(api) : null;
  // Before the metronome, which takes a channel nothing else has.
  const backing = exercise ? createBackingBand(api) : null;
  if (backing) api.midiLoad.on(backing.write);
  const metronome = createMetronomeTrack(api, () => ornaments?.place());
  api.midiLoad.on(metronome.write);
  // After the metronome, which looks through every note there is.
  if (ornaments) api.midiLoad.on(ornaments.write);
  api.midiLoaded.on(metronome.applyVolume);
  if (backing) {
    // Before the next line, which can start playback: a drum part that is off must not sound first.
    api.midiLoaded.on(backing.applyVolumes);
    api.playerReady.on(backing.applyVolumes);
  }
  api.midiLoaded.on(metronome.midiReloaded);
  api.playerStateChanged.on(({ stopped }) => {
    if (stopped) metronome.rewound();
  });
  api.playerReady.on(metronome.applyVolume);
  // Track levels (the drum boost) are channel volumes the synth forgets with each
  // new MIDI, as it does the metronome's: sent again at the same two moments.
  const trackVolumes = new Map<number, number>();
  const mutedTracks = new Set<number>();
  // The song volume: every track's level times this. Not alphaTab's
  // masterVolume, which is the synth's global gain and would turn the
  // metronome's channel down with the song.
  let songVolume = 1;
  // Until it first moves, tracks with no level of their own are left exactly
  // as alphaTab has them, so nothing differs for a song it is never used on.
  let songVolumeUsed = false;
  const percussionTracks = () =>
    (api.score?.tracks ?? []).filter(
      (track) => track.playbackInfo.primaryChannel === PERCUSSION_CHANNEL,
    );
  /**
   * Percussion tracks that alphaTab has on one channel, each given its own in
   * the MIDI (splitPercussion). alphaTab doesn't know of those channels, and its
   * mute would silence all of them, so their levels and mutes are kept here.
   */
  const isSplit = (track: alphaTab.model.Track) => {
    const percussion = percussionTracks();
    return percussion.length > 1 && percussion.includes(track);
  };
  const applyTrackVolumes = () => {
    if (!api.player) return;
    // A volume belongs to a channel: one level per channel is worked out first,
    // a level asked for a track winning over another track's default.
    const channelLevels = new Map<number, number>();
    const tracks = (api.score?.tracks ?? []).filter((track) => !isSplit(track));
    const channelsOf = (track: alphaTab.model.Track) => [
      track.playbackInfo.primaryChannel,
      track.playbackInfo.secondaryChannel,
    ];
    if (songVolumeUsed) {
      for (const track of tracks) {
        // alphaTab's own level for a track: the file's for one it draws (set on
        // playerReady), 1 for the rest (the file's volume is already in their MIDI).
        const level = api.tracks.includes(track) ? track.playbackInfo.volume / 16 : 1;
        for (const channel of channelsOf(track)) channelLevels.set(channel, level);
      }
    }
    for (const track of tracks) {
      const own = trackVolumes.get(track.index);
      if (own === undefined) continue;
      for (const channel of channelsOf(track)) channelLevels.set(channel, own);
    }
    for (const [channel, level] of channelLevels) {
      api.player.setChannelVolume(channel, level * songVolume);
    }
    // The channels alphaTab knows nothing of: the cymbals', and a split track's.
    // Other percussion gets the kit's boost too: it plays on the same quiet kit.
    const percussion = percussionTracks();
    const boost = percussion
      .map((track) => trackVolumes.get(track.index))
      .find((volume) => volume !== undefined);
    for (const track of percussion) {
      const channels = percussionChannels.get(track.index);
      // None for a track with no notes, which has nothing to silence either.
      if (!channels) continue;
      const own = trackVolumes.get(track.index) ?? boost ?? track.playbackInfo.volume / 16;
      const level = mutedTracks.has(track.index) ? 0 : own * songVolume;
      if (isSplit(track)) api.player.setChannelVolume(channels.channel, level);
      if (channels.cymbals !== null) {
        api.player.setChannelVolume(channels.cymbals, level * CYMBAL_GAIN);
      }
    }
  };
  api.midiLoaded.on(applyTrackVolumes);
  // alphaTab 1.9 sets every rendered track back to the file's own volume right
  // after it fires playerReady (its readyForPlayback handler), which undid the
  // boost. A microtask runs after that handler, so ours is the last word.
  api.playerReady.on(() => queueMicrotask(applyTrackVolumes));

  /** What plays before bar 1's first beat: an exercise's opening grace notes. A song's is left be. */
  const leadInTicks = () => (exercise ? api.midiTickShift : 0);
  /** The exercise's bars are in a repeat written here, whose rounds follow the backing's length. */
  let roundsAreOurs = false;

  return {
    on(event, handler) {
      subscribe(api, local, metronome.hidesPlayback, leadInTicks, event, handler);
    },

    loadScore(bytes, trackIndexes) {
      // api.load(bytes) falls back to alphaTex, which reads damaged bytes as a
      // one-bar score. Parsing with the Guitar Pro importers only refuses them.
      const score = loadGuitarPro(bytes);
      metronome.halted();
      if (score === null) return false;
      if (backing) roundsAreOurs = repeatRounds(score, backing.beats());
      ornaments?.prepare(score);
      return api.load(score, trackIndexes);
    },

    async loadSoundFont(urls) {
      const fonts = await Promise.all(
        urls.map((url) => fetchSoundFont(url, soundFontDownload.signal)),
      );
      if (soundFontDownload.signal.aborted) return;
      fonts.forEach((bytes, index) => {
        // The first replaces whatever was loaded (a retry), the rest go over it.
        // False when alphaTab has no player (no Web Audio); without this the page would wait forever.
        if (!api.loadSoundFont(bytes, index > 0)) {
          throw new Error('alphaTab has no player to load sounds into');
        }
      });
    },

    setScale(next) {
      if (api.settings.display.scale === next) return;
      api.settings.display.scale = next;
      redraw();
    },

    setLayout(next) {
      const mode = toLayoutMode(next);
      if (api.settings.display.layoutMode === mode) return;
      api.settings.display.layoutMode = mode;
      redraw();
    },

    setCursorScroll(on) {
      const mode = on ? alphaTab.ScrollMode.Continuous : alphaTab.ScrollMode.Off;
      if (api.settings.player.scrollMode === mode) return;
      api.settings.player.scrollMode = mode;
      // Settings only: alphaTab drops (or makes) its scroll handler, and draws nothing.
      api.updateSettings();
    },

    setVisibleBars(range) {
      const display = api.settings.display;
      // alphaTab counts from bar 1, and -1 bars is all of them.
      const startBar = range ? range.startBarIndex + 1 : 1;
      const barCount = range ? range.endBarIndex - range.startBarIndex + 1 : -1;
      if (display.startBar === startBar && display.barCount === barCount) return;
      display.startBar = startBar;
      display.barCount = barCount;
      redraw();
    },

    play() {
      metronome.playRequested();
      api.play();
    },
    unlockAudio() {
      try {
        // What play() does first: resumes the output's suspended AudioContext.
        api.player?.output.activate();
      } catch {
        // No output yet. alphaTab's own first-tap listener still resumes it.
      }
    },
    pause() {
      metronome.halted();
      api.pause();
    },
    stop() {
      metronome.halted();
      metronome.rewinds();
      api.stop();
      // Stopped, so a tempo changed while it played can have its flams back for the next start.
      if (ornaments?.outgrown()) metronome.rebuildIdle();
    },
    seek(tick) {
      metronome.seeked(tick);
      api.tickPosition = tick;
    },
    setSpeed(ratio) {
      api.playbackSpeed = ratio;
      // Never under playback: a rebuild is a stop, and a speed is changed live.
      if (ornaments?.outgrown() && !metronome.isSounding()) metronome.rebuildIdle();
    },
    setMetronomeVolume(volume) {
      metronome.setVolume(volume);
    },
    setMetronomeVoice(voice) {
      metronome.setVoice(voice);
    },
    setTrackMuted(trackIndex, muted) {
      if (muted) mutedTracks.add(trackIndex);
      else mutedTracks.delete(trackIndex);
      const track = api.score?.tracks[trackIndex];
      if (track && !isSplit(track)) api.changeTrackMute([track], muted);
      // The cymbals follow their track's mute, and a split track has no other.
      applyTrackVolumes();
    },
    setTrackVolume(trackIndex, volume) {
      trackVolumes.set(trackIndex, volume);
      applyTrackVolumes();
      // An exercise's one track is its drum part: the band's kit is lifted over the file as it is.
      backing?.setKitGain(volume);
    },
    setSongVolume(volume) {
      songVolume = volume;
      songVolumeUsed = true;
      applyTrackVolumes();
    },
    setBacking(next) {
      if (!backing) return;
      backing.choose(next);
      if (api.score && roundsAreOurs) setRounds(api.score, backing.beats());
      metronome.rebuildForBacking();
    },
    setBackingMix(mix) {
      backing?.setMix(mix);
    },
    setPlaybackRange(range) {
      metronome.rangeChanged(range);
      api.playbackRange = range ? { startTick: range.startTick, endTick: range.endTick } : null;
    },
    setLooping(looping) {
      api.isLooping = looping;
    },
    setHighlight(range) {
      highlight.show(range);
    },
    scrollToBar(barIndex, nextBarIndex) {
      if (redrawing) return false;
      return scrollBoxToBar(
        element,
        scrollElement,
        staffSystems(),
        barIndex,
        nextBarIndex,
        paperAbove,
      );
    },
    barRectInWindow(barIndex) {
      if (redrawing) return null;
      return barRectInWindow(element, staffSystems(), barIndex);
    },
    destroy() {
      stopKeepingLeadIn();
      stopWatchingPointer();
      highlight.remove();
      local.clear();
      soundFontDownload.abort();
      api.destroy();
    },
  };
}

/** alphaTab's rendered bounds as they are now; empty before the first layout. */
type StaffSystems = () => readonly SystemBoundsLike[];

/**
 * Turns pointer events on the score into `barTapped` and `barsDragged`.
 * Returns the function that stops listening.
 */
function watchScorePointer(
  element: HTMLElement,
  scrollElement: HTMLElement,
  staffSystems: StaffSystems,
  taps: Emitter<LocalEvents>,
): () => void {
  /** The bar under a point in the window, or null outside every bar. */
  const barIndexAt = (point: PointerPoint): number | null => {
    const surface = element.querySelector('.at-surface');
    if (!surface) return null;
    const origin = surface.getBoundingClientRect();
    return barIndexAtPoint(staffSystems(), point.x - origin.left, point.y - origin.top);
  };

  let press: Press | null = null;
  // The last press, kept past its release for the click that follows it.
  let lastPress: Press | null = null;

  const onPointerDown = (event: PointerEvent) => {
    if (!event.isPrimary || event.button !== 0) return;
    const down = pointOf(event);
    press = {
      down,
      barIndex: barIndexAt(down),
      mouse: event.pointerType === 'mouse',
      draggedTo: null,
    };
    lastPress = press;
  };

  /** Reports a mouse drag from the pressed bar as it reaches each new bar. */
  const onPointerMove = (event: PointerEvent) => {
    if (!press || !press.mouse || press.barIndex === null) return;
    const now = pointOf(event);
    if (press.draggedTo === null && !movedBeyondTap(press.down, now)) return;
    // Moves are heard on the window, and the score runs on under the box's edges:
    // outside the box there are bars to hit that nobody can see.
    const reached = isInsideClientArea(scrollElement, now) ? barIndexAt(now) : null;
    // Over a margin or off the score, the drag stays on the last bar it reached.
    const barIndex = reached ?? press.draggedTo ?? press.barIndex;
    if (barIndex === press.draggedTo) return;
    press.draggedTo = barIndex;
    taps.emit('barsDragged', { fromBarIndex: press.barIndex, toBarIndex: barIndex, done: false });
  };

  const onPointerUp = () => {
    const released = press;
    press = null;
    if (!released || released.barIndex === null || released.draggedTo === null) return;
    taps.emit('barsDragged', {
      fromBarIndex: released.barIndex,
      toBarIndex: released.draggedTo,
      done: true,
    });
  };

  // The browser took the press away (a system gesture, a native drag): a drag under way ends,
  // picking nothing, so what it had shown is cleared; a press that never dragged says nothing.
  const onPointerCancel = () => {
    const cancelled = press;
    press = null;
    if (!cancelled || cancelled.barIndex === null || cancelled.draggedTo === null) return;
    taps.emit('barsDragged', {
      fromBarIndex: cancelled.barIndex,
      toBarIndex: cancelled.draggedTo,
      done: true,
      cancelled: true,
    });
  };

  // click, not pointerdown: browsers don't fire it after a pan, so scrolling the score never seeks.
  // They do fire it after a mouse drag that ends on the score, which is not a tap:
  // not where it ends, and not when it comes back to end where it started.
  const onScoreClick = (event: MouseEvent) => {
    const at = pointOf(event);
    const pressed = lastPress;
    lastPress = null;
    if (pressed && (pressed.draggedTo !== null || movedBeyondTap(pressed.down, at))) return;
    const barIndex = barIndexAt(at);
    if (barIndex !== null) taps.emit('barTapped', { barIndex });
  };

  element.addEventListener('pointerdown', onPointerDown);
  element.addEventListener('click', onScoreClick);
  // On the window: a drag may leave the score, and its release must still end it.
  window.addEventListener('pointermove', onPointerMove);
  window.addEventListener('pointerup', onPointerUp);
  window.addEventListener('pointercancel', onPointerCancel);

  return () => {
    element.removeEventListener('pointerdown', onPointerDown);
    element.removeEventListener('click', onScoreClick);
    window.removeEventListener('pointermove', onPointerMove);
    window.removeEventListener('pointerup', onPointerUp);
    window.removeEventListener('pointercancel', onPointerCancel);
  };
}

/**
 * The highlighted bar range, drawn over the score from alphaTab's bounds.
 * alphaTab's own selection markers follow the playback range and end a beat
 * late, and the range on show isn't always the one playing (a selection
 * being made while another loop plays), so this layer is drawn here.
 * `draw` redraws the current range after a layout; `remove` ends it.
 */
function createHighlightLayer(element: HTMLElement, staffSystems: StaffSystems) {
  const layer = document.createElement('div');
  layer.className = 'bar-highlight';
  let range: BarIndexRange | null = null;

  const draw = () => {
    const surface = element.querySelector<HTMLElement>('.at-surface');
    const rects = range && surface ? highlightRects(staffSystems(), range) : [];
    layer.replaceChildren(
      ...rects.map((rect) => {
        const block = document.createElement('div');
        block.style.left = `${rect.x + (surface?.offsetLeft ?? 0)}px`;
        block.style.top = `${rect.y + (surface?.offsetTop ?? 0)}px`;
        block.style.width = `${rect.w}px`;
        block.style.height = `${rect.h}px`;
        return block;
      }),
    );
    // alphaTab owns the host element's children; put the layer back if a render dropped it.
    if (rects.length > 0 && layer.parentElement !== element) element.appendChild(layer);
  };

  return {
    draw,
    show(next: BarIndexRange | null) {
      range = next;
      draw();
    },
    /** For destroy(): a render that finishes afterwards must find nothing to draw or put back. */
    remove() {
      range = null;
      layer.remove();
    },
  };
}

/**
 * Scrolls the box so the bar can be read, unless all of it is on show (and,
 * given the bar played after it, that one too: see `scrollToShow`). False
 * when the score has no bounds yet (not rendered), so the caller can ask again;
 * true once it could decide, scrolled or not.
 */
function scrollBoxToBar(
  element: HTMLElement,
  scrollElement: HTMLElement,
  systems: readonly SystemBoundsLike[],
  barIndex: number,
  nextBarIndex?: number,
  /** Paper kept on show over a line that has to be scrolled to. */
  above = 0,
): boolean {
  const surface = element.querySelector('.at-surface');
  if (!surface || systems.length === 0) return false;
  // Laid out, but not a bar of this score: nothing to wait for.
  const bar = barBounds(systems, barIndex);
  if (!bar) return true;
  const view = {
    left: scrollElement.scrollLeft,
    top: scrollElement.scrollTop,
    width: scrollElement.clientWidth,
    height: scrollElement.clientHeight,
  };
  // Bounds are relative to the surface; the box scrolls in its own content's coordinates.
  const surfaceRect = surface.getBoundingClientRect();
  const boxRect = scrollElement.getBoundingClientRect();
  const inContent = (rect: { x: number; y: number; w: number; h: number }) => ({
    x: rect.x + surfaceRect.left - boxRect.left - scrollElement.clientLeft + view.left,
    y: rect.y + surfaceRect.top - boxRect.top - scrollElement.clientTop + view.top,
    w: rect.w,
    h: rect.h,
  });
  const next = nextBarIndex === undefined ? null : barBounds(systems, nextBarIndex);
  const bare = scrollToShow(inContent(bar), view, next && inContent(next));
  if (!bare) return true;
  const target = {
    ...bare,
    top: bare.top === view.top ? bare.top : Math.max(0, bare.top - above),
  };
  // At once, not animated: a count-in may be a second long, and the bar is to be read during it.
  if (typeof scrollElement.scrollTo === 'function') {
    scrollElement.scrollTo({ ...target, behavior: 'instant' });
  } else {
    // jsdom has no Element.scrollTo.
    scrollElement.scrollLeft = target.left;
    scrollElement.scrollTop = target.top;
  }
  return true;
}

/**
 * Keeps what leads in to the first bar drawn on show: every scroll asked of
 * the score box through `scrollTo` goes where `withLeadInOnShow` says, which
 * is the box's start instead of the first bar's own left edge (13.26: a phone
 * opened the tab 47 px along, the track's name and the bar number cut off),
 * unless the first bar is too wide to show whole from there.
 *
 * The box's own `scrollTo` is wrapped because alphaTab's scrolls can't be
 * reached any other way short of replacing its scroll handler: it scrolls the
 * box to the cursor's bar a frame after every drawing (as a song opens, at
 * about the moment Play is enabled) and at each new bar or line while
 * playing, always with `scrollElement.scrollTo`. Scrolling back afterwards
 * would have to guess when that was, and would fight a user reading further
 * along. The engine's own scroll to a bar (`scrollBoxToBar`) goes through
 * the same call, so one rule covers both. A finger or a wheel doesn't.
 *
 * Returns the function that gives the box its `scrollTo` back.
 */
function keepLeadInOnShow(scrollElement: HTMLElement, systems: StaffSystems): () => void {
  // jsdom has no Element.scrollTo: there is nothing to wrap, and nothing scrolls.
  if (typeof scrollElement.scrollTo !== 'function') return () => {};
  // What the box had before: the prototype's, or the wrapper of another engine on the same
  // box (a mount cancelled after its engine was built). Each engine undoes only its own.
  const wrapsAnother = Object.hasOwn(scrollElement, 'scrollTo');
  const before = scrollElement.scrollTo;
  const scrollTo = before.bind(scrollElement);
  let stopped = false;
  const kept: typeof scrollElement.scrollTo = (
    ...args: [options?: ScrollToOptions] | [x: number, y: number]
  ) => {
    const [target] = args;
    // The two-number form names a place the caller worked out itself; nothing here uses it.
    // Stopped, but still under a later engine's wrapper: that engine's bars decide, not these.
    if (stopped || args.length === 2 || typeof target !== 'object') {
      scrollTo(...(args as [number, number]));
      return;
    }
    scrollTo(withLeadInOnShow(systems(), target, scrollElement.clientWidth));
  };
  scrollElement.scrollTo = kept;
  return () => {
    stopped = true;
    // Under another engine's wrapper there is nothing of the box's to put back.
    if (scrollElement.scrollTo !== kept) return;
    if (wrapsAnother) scrollElement.scrollTo = before;
    // The wrapper is the element's own property; without it the prototype's shows again.
    else delete (scrollElement as { scrollTo?: unknown }).scrollTo;
  };
}

/** Where a bar is drawn in the window now, from alphaTab's bounds; null while it has none. */
function barRectInWindow(
  element: HTMLElement,
  systems: readonly SystemBoundsLike[],
  barIndex: number,
): WindowRect | null {
  const surface = element.querySelector('.at-surface');
  const bar = surface && barBounds(systems, barIndex);
  if (!surface || !bar) return null;
  const origin = surface.getBoundingClientRect();
  return {
    top: origin.top + bar.y,
    bottom: origin.top + bar.y + bar.h,
    left: origin.left + bar.x,
    right: origin.left + bar.x + bar.w,
  };
}

function subscribe<K extends keyof EngineEvents>(
  api: alphaTab.AlphaTabApi,
  local: Emitter<LocalEvents>,
  hidesPlayback: (event: { playing: boolean } | null) => boolean,
  leadInTicks: () => number,
  event: K,
  handler: (payload: EngineEvents[K]) => void,
): void {
  // Each case narrows K, but TypeScript can't narrow `handler` with it.
  const emit = handler as (payload: unknown) => void;
  switch (event) {
    case 'scoreLoaded':
      api.scoreLoaded.on((score) =>
        emit({
          barCount: score.masterBars.length,
          trackNames: score.tracks.map((track) => track.name),
          barTempos: barStartTempos(score),
          barMeters: barMeters(score),
        }),
      );
      return;
    case 'ticksReady':
      api.midiLoaded.on(() => emit({ bars: playedBars(api), leadInTicks: leadInTicks() }));
      return;
    case 'readyForPlayback':
      // alphaTab's playerReady is the synth's readyForPlayback: soundfont and MIDI loaded.
      api.playerReady.on(() => emit(undefined));
      return;
    case 'rendered':
      // After this alphaTab has its bounds (boundsLookup), which scrollToBar needs.
      api.postRenderFinished.on(() => emit(undefined));
      return;
    case 'stateChanged':
      api.playerStateChanged.on((e) => {
        const state = { playing: e.state === alphaTab.synth.PlayerState.Playing };
        if (!hidesPlayback(state)) emit(state);
      });
      return;
    case 'position':
      // A rebuild's stop reports the range's start before the restart seeks back.
      api.playerPositionChanged.on((e) => {
        if (hidesPlayback(null)) return;
        // alphaTab's synth reports a position for samples its output played, and one for
        // every move too (`isSeek`): only the first kind is evidence that anything sounds.
        emit(e.isSeek ? { tick: e.currentTick, seek: true } : { tick: e.currentTick });
      });
      return;
    case 'finished':
      api.playerFinished.on(() => emit(undefined));
      return;
    case 'error':
      api.error.on((error) => emit({ error }));
      return;
    case 'trackPlayback':
    case 'barTapped':
    case 'barsDragged':
      local.on(event, emit);
      return;
  }
}

/**
 * A named track can contain only rests. alphaTab merges parts into one MIDI
 * track but each note keeps its score track index. Check the generated notes,
 * so a part skipped by the playback order cannot stand in for a backing.
 */
export function trackPlaybackFor(
  score: alphaTab.model.Score,
  file: alphaTab.midi.MidiFile,
): TrackPlayback[] {
  const sounding = new Set<number>();
  for (const track of file.tracks) {
    for (const event of track.events) {
      if (event instanceof alphaTab.midi.NoteOnEvent && event.noteVelocity > 0)
        sounding.add(event.track);
    }
  }
  // alphaTab 1.9 writes file volume to MIDI controller 7 but ignores file mute and solo.
  // The player's own track switches are applied separately by listenGate.
  return score.tracks.map(({ index, playbackInfo, staves }) => ({
    percussion:
      playbackInfo.primaryChannel === PERCUSSION_CHANNEL ||
      staves.some((staff) => staff.isPercussion),
    hasNotes: sounding.has(index),
    playable: sounding.has(index) && playbackInfo.volume > 0,
  }));
}

/** alphaTab's tick cache as BarTicks, in play order. */
function playedBars(api: alphaTab.AlphaTabApi): BarTicks[] {
  return (api.tickCache?.masterBars ?? []).map((lookup) => ({
    barIndex: lookup.masterBar.index,
    start: lookup.start,
    end: lookup.end,
    tempoChanges: lookup.tempoChanges.map(({ tick, tempo }) => ({ tick, tempo })),
  }));
}

/** Whether a point in the window is over the box's client area: inside its border, on show. */
function isInsideClientArea(box: HTMLElement, point: PointerPoint): boolean {
  const rect = box.getBoundingClientRect();
  const left = rect.left + box.clientLeft;
  const top = rect.top + box.clientTop;
  return (
    point.x >= left &&
    point.x < left + box.clientWidth &&
    point.y >= top &&
    point.y < top + box.clientHeight
  );
}

function pointOf(event: MouseEvent): PointerPoint {
  return { x: event.clientX, y: event.clientY };
}

/** An exercise's drawing: the song's colours, and its sticking in letters to read from the kit. */
function exerciseResources() {
  const { families, sizePx } = STICKING_FONT;
  const font = alphaTab.model.Font.withFamilyList(
    [...families],
    sizePx,
    alphaTab.model.FontStyle.Plain,
    alphaTab.model.FontWeight.Bold,
  );
  return {
    ...SCORE_RESOURCES,
    elementFonts: new Map([[alphaTab.NotationElement.EffectLyrics, font]]),
  };
}

function toLayoutMode(layout: LayoutChoice): alphaTab.LayoutMode {
  return layout === 'page' ? alphaTab.LayoutMode.Page : alphaTab.LayoutMode.Horizontal;
}

async function fetchSoundFont(url: string, signal: AbortSignal): Promise<Uint8Array> {
  const response = await fetch(url, { signal });
  // The dev server and the Workers SPA fallback answer a missing file with index.html.
  const type = response.headers.get('content-type') ?? '';
  if (!response.ok || type.includes('text/html')) {
    throw new Error(`Soundfont not found at ${url} (${response.status})`);
  }
  return new Uint8Array(await response.arrayBuffer());
}

type ReloadTick = number | typeof VERY_START;

/**
 * Where a new MIDI stands by itself, before any grace note that leads into bar
 * 1: no tick is set for it, since tick 0 is already past that note.
 */
const VERY_START = 'start';

/**
 * Plays the metronome as notes of our own (metronomeSounds.ts) in place of
 * alphaTab's, which are one fixed sound. The MIDI is rewritten on alphaTab's
 * midiLoad, before it goes to the synth; the notes get a channel of their
 * own, whose volume is the metronome's.
 */
function createMetronomeTrack(api: alphaTab.AlphaTabApi, beforeRebuild: () => void = () => {}) {
  let voice: MetronomeVoice = DEFAULT_METRONOME_VOICE;
  let volume = 0;
  let channel: number | null = null;
  let startRequested = false;
  /**
   * Stopped by the service since its last play. alphaTab goes on saying it plays until its
   * worker answers, and a rebuild in between must not take that for playback to carry on.
   */
  let isHalted = false;
  /**
   * Where a stop goes back to, and only until alphaTab answers it: till then its `tickPosition`
   * is the one from before. From the answer on that is the truth, whatever becomes of the range.
   */
  let rewindingTo: ReloadTick | null = null;

  /** Where playback stands, for a new MIDI to take up. */
  const place = (): ReloadTick => rewindingTo ?? api.tickPosition;
  /** A rebuild under playback, from setVoice until alphaTab plays again. */
  let reload: { tick: ReloadTick; resumed: boolean } | null = null;

  const applyVolume = () => {
    // alphaTab's own metronome stays silent: its ticks are gone from the MIDI anyway.
    api.metronomeVolume = 0;
    if (channel !== null) api.player?.setChannelVolume(channel, metronomeChannelGain(volume));
  };

  return {
    write(file: alphaTab.midi.MidiFile) {
      channel = writeMetronome(file, voice);
    },

    /** Sent again once the synth has the MIDI: the channel is new to it. */
    applyVolume,

    setVolume(next: number) {
      volume = next;
      applyVolume();
    },

    /**
     * Rebuilds the MIDI, which makes alphaTab stop; the position is kept. While
     * playing (or asked to play), playback starts again from there once the new
     * MIDI is in (`midiReloaded`), and the stop and start are hidden from the
     * service (`hidesPlayback`): they are alphaTab's, not the user's, so they
     * must not read as a pause (a session logged, the controls unfolding).
     */
    setVoice(next: MetronomeVoice) {
      if (isSameVoice(voice, next)) return;
      voice = next;
      if (channel === null || !api.score) return;
      // A rebuild still under way holds the tick to go back to: alphaTab's own may not be it yet.
      const tick = reload ? reload.tick : place();
      if (this.isSounding()) reload = { tick, resumed: false };
      beforeRebuild();
      api.loadMidiForScore();
      if (tick !== VERY_START) api.tickPosition = tick;
    },

    /**
     * Makes the MIDI again with another backing in it, or none. Playing, it goes
     * on from the first bar, hidden as for a voice: the band begins with the
     * exercise. At rest the position is kept.
     */
    rebuildForBacking() {
      // No MIDI yet: the first one will have it.
      if (channel === null || !api.score) return;
      if (!this.isSounding()) {
        this.rebuildIdle();
        return;
      }
      reload = { tick: VERY_START, resumed: false };
      beforeRebuild();
      api.loadMidiForScore();
    },

    /** alphaTab plays, or has been asked to and hasn't said so yet. */
    isSounding() {
      if (isHalted) return false;
      // Also with a rebuild under way that has asked alphaTab to play and not heard it say so
      // (23 Test): a second change then stops it again, and nothing else would start it.
      return (
        api.playerState === alphaTab.synth.PlayerState.Playing || startRequested || reload !== null
      );
    },

    /**
     * Makes the MIDI again for something else than the voice, with playback left where it is;
     * only while `isSounding` is false.
     */
    rebuildIdle() {
      if (!api.score) return;
      const tick = place();
      beforeRebuild();
      api.loadMidiForScore();
      // A new MIDI is at the start already, which alphaTab reports as tick 1. Setting that
      // would pass over the notes on tick 0.
      if (tick !== VERY_START && tick > 1) api.tickPosition = tick;
    },

    /** On midiLoaded: starts again a playback that a voice change stopped. */
    midiReloaded() {
      if (reload === null || reload.resumed) return;
      reload.resumed = true;
      const { tick } = reload;
      if (tick !== VERY_START) {
        // The range can have changed since the tick was kept (another backing chosen).
        const { playbackRange: range } = api;
        const outside = range && (tick < range.startTick || tick >= range.endTick);
        api.tickPosition = outside ? range.startTick : tick;
      }
      api.play();
    },

    /** engine.play(): until alphaTab says it plays, a rebuild must start it again. */
    playRequested() {
      isHalted = false;
      startRequested = true;
    },

    /** engine.pause(), stop() and a new score: nothing is to start again. */
    halted() {
      isHalted = true;
      startRequested = false;
      reload = null;
    },

    /** engine.stop(), which alphaTab always answers once it has a MIDI, playing or not. */
    rewinds() {
      if (channel !== null) rewindingTo = api.playbackRange?.startTick ?? VERY_START;
    },

    /** alphaTab has stopped, and its position is where that left it. */
    rewound() {
      rewindingTo = null;
    },

    /** engine.setPlaybackRange(): a new one moves playback to its start, and clearing one moves nothing. */
    rangeChanged(range: { startTick: number } | null) {
      if (range && rewindingTo !== null) rewindingTo = range.startTick;
    },

    /** engine.seek(): a rebuild under way starts again from the new tick. */
    seeked(tick: number) {
      rewindingTo = null;
      if (reload !== null) reload.tick = tick;
    },

    /**
     * True for the state and position events of a rebuild under playback, which
     * the service must not see. Ends at the "playing" that follows the restart,
     * which is forwarded when the service never heard a "playing" for its play
     * (a voice change just after a count-in's downbeat): it waits for one.
     */
    hidesPlayback(event: { playing: boolean } | null): boolean {
      if (reload === null) {
        if (event?.playing) startRequested = false;
        return false;
      }
      if (event?.playing && reload.resumed) {
        const serviceWaits = startRequested;
        reload = null;
        startRequested = false;
        return !serviceWaits;
      }
      return true;
    },
  };
}

/**
 * An exercise's flams and buzz strokes, played as a drummer would
 * (ornaments.ts): timed for the BPM each MIDI is made at.
 */
function createOrnaments(api: alphaTab.AlphaTabApi) {
  /** The score, once it is known to have any. */
  let score: alphaTab.model.Score | null = null;
  let placedBpm = 0;
  const bpmNow = (of: alphaTab.model.Score) => of.tempo * api.playbackSpeed;

  /** Before a MIDI is made: the flams go where they belong at the speed set now. */
  const place = () => {
    if (!score) return;
    placedBpm = bpmNow(score);
    placeFlams(score, placedBpm);
  };

  return {
    place,

    /** A score just read, before alphaTab has it: it is drawn, and its first MIDI made, from this. */
    prepare(next: alphaTab.model.Score) {
      markBuzzes(next);
      score = hasOrnaments(next) ? next : null;
      place();
    },

    /** On midiLoad: the buzz strokes, which alphaTab has left out. */
    write(file: alphaTab.midi.MidiFile) {
      if (score) writeBuzzes(file, playedBuzzes(score, playedBars(api)), placedBpm);
    },

    /** The speed has moved too far from the one they were timed for. */
    outgrown: () => score !== null && !ornamentsStillFit(placedBpm, bpmNow(score)),
  };
}

/** One instrument of a backing, as it plays once through the form. */
interface BackingPart {
  kind: 'band' | 'drums' | 'cymbals';
  /** What its channel is sent before anything plays: program, level, pan. None for a kit but its level and pan. */
  setup: readonly (alphaTab.midi.ControlChangeEvent | alphaTab.midi.ProgramChangeEvent)[];
  notes: readonly { tick: number; end: number; key: number; velocity: number }[];
}

/** A backing read into notes: its parts and how long its form lasts. */
export interface BackingForm {
  ticks: number;
  parts: readonly BackingPart[];
}

/** A channel of a written backing and what it plays, for its level. */
export interface BackingChannel {
  kind: BackingPart['kind'];
  channel: number;
}

/** The band that plays with an exercise: its notes go into each MIDI the exercise is made into. */
function createBackingBand(api: alphaTab.AlphaTabApi) {
  let form: BackingForm | null = null;
  let channels: readonly BackingChannel[] = [];
  let mix: BackingMix = { volume: 1, drumsMuted: true };
  let kitGain = 1;

  const applyVolumes = () => {
    for (const { kind, channel } of channels) {
      const level =
        kind === 'band' ? 1 : mix.drumsMuted ? 0 : kitGain * (kind === 'cymbals' ? CYMBAL_GAIN : 1);
      api.player?.setChannelVolume(channel, level * mix.volume);
    }
  };

  return {
    choose(next: Backing | null) {
      form = next && readBacking(next.alphaTex);
    },

    /** How long the form lasts, in quarter notes; 0 with no backing. */
    beats: () => (form ? form.ticks / TICKS_PER_QUARTER : 0),

    /** On midiLoad. */
    write(file: alphaTab.midi.MidiFile) {
      channels = form ? writeBacking(file, form, playedBars(api).at(-1)?.end ?? 0) : [];
    },

    /** Sent with each new MIDI: a channel can have been the metronome's or a muted kit's in the last. */
    applyVolumes,

    setMix(next: BackingMix) {
      mix = next;
      applyVolumes();
    },

    setKitGain(gain: number) {
      kitGain = gain;
      applyVolumes();
    },
  };
}

/** A backing's notes, by instrument, from its alphaTex; a kit's cymbals apart, to be lifted as a song's are. */
export function readBacking(alphaTex: string): BackingForm {
  const { midi } = alphaTab;
  const settings = new alphaTab.Settings();
  const score = alphaTab.importer.ScoreLoader.loadAlphaTex(alphaTex, settings);
  const file = new midi.MidiFile();
  const generator = new midi.MidiFileGenerator(
    score,
    settings,
    new midi.AlphaSynthMidiFileHandler(file),
  );
  generator.generate();
  const parts = score.tracks.flatMap((track): BackingPart[] => {
    const channel = track.playbackInfo.primaryChannel;
    const setup: (alphaTab.midi.ControlChangeEvent | alphaTab.midi.ProgramChangeEvent)[] = [];
    const notes: { tick: number; end: number; key: number; velocity: number }[] = [];
    // A note struck again as it ends: the end is the earlier one's, whichever event comes first.
    const sounding = new Map<number, typeof notes>();
    for (const event of file.events) {
      if (!('channel' in event) || event.channel !== channel) continue;
      if (event instanceof midi.NoteOnEvent) {
        const note = {
          tick: event.tick,
          end: event.tick,
          key: event.noteKey,
          velocity: event.noteVelocity,
        };
        notes.push(note);
        sounding.set(note.key, [...(sounding.get(note.key) ?? []), note]);
      } else if (event instanceof midi.NoteOffEvent) {
        const ended = sounding.get(event.noteKey)?.shift();
        if (ended) ended.end = event.tick;
      } else if (
        event.tick === 0 &&
        (event instanceof midi.ControlChangeEvent || event instanceof midi.ProgramChangeEvent)
      ) {
        setup.push(event);
      }
    }
    if (channel !== PERCUSSION_CHANNEL) return [{ kind: 'band', setup, notes }];
    // playKitOn chooses a kit's bank and program.
    const mix = setup.filter(
      (event) => event instanceof midi.ControlChangeEvent && !isBankSelect(event),
    );
    const isCymbal = ({ key }: { key: number }) => CYMBAL_KEYS.has(key);
    return [
      { kind: 'drums', setup: mix, notes: notes.filter((note) => !isCymbal(note)) },
      { kind: 'cymbals', setup: [], notes: notes.filter(isCymbal) },
    ];
  });
  return {
    ticks: generator.tickLookup.masterBars.at(-1)?.end ?? 0,
    parts: parts.filter((part) => part.notes.length > 0),
  };
}

/**
 * Writes a backing into an exercise's MIDI, its form round and round for
 * `lengthInTicks` (the exercise's every round, which end as a form does:
 * `roundsFor`), each part on a channel of its own. So band, click and exercise
 * are notes of one file played by one synth, and can't part.
 */
export function writeBacking(
  file: alphaTab.midi.MidiFile,
  form: BackingForm,
  lengthInTicks: number,
): BackingChannel[] {
  const { midi } = alphaTab;
  const target = file.tracks[0];
  if (!target || form.ticks <= 0) return [];
  const used = new Set<number>();
  for (const event of file.tracks.flatMap((track) => track.events)) {
    if ('channel' in event && typeof event.channel === 'number') used.add(event.channel);
  }
  const channels = form.parts.map(({ kind, setup, notes }): BackingChannel => {
    const channel = freeChannel(used);
    used.add(channel);
    target.events.unshift(
      ...setup.map((event) =>
        event instanceof midi.ProgramChangeEvent
          ? new midi.ProgramChangeEvent(0, 0, channel, event.program)
          : new midi.ControlChangeEvent(0, 0, channel, event.controller, event.value),
      ),
    );
    if (kind !== 'band') playKitOn(file, channel, new Set(notes.map((note) => note.key)));
    for (let round = 0; round < lengthInTicks; round += form.ticks) {
      for (const note of notes) {
        if (round + note.tick >= lengthInTicks) break;
        // The file's own ticks start before the score's where a grace note comes before beat one.
        const at = file.tickShift + round;
        // Not past the exercise's end: the file would last longer, and the loop's seam come late.
        const end = Math.min(at + note.end, file.tickShift + lengthInTicks);
        target.events.push(
          new midi.NoteOnEvent(0, at + note.tick, channel, note.key, note.velocity),
          new midi.NoteOffEvent(0, end, channel, note.key, 0),
        );
      }
    }
    return { kind, channel };
  });
  // Once, as for the metronome: addEvent walks back from the file's end for every note.
  target.events.sort((a, b) => a.tick - b.tick);
  return channels;
}

/** How long a bounce is let sound: cut off as the next one lands, all that is left of it is a tick. */
const BOUNCE_RING_MS = 120;

/** Writes each buzz stroke's bounces (`buzzBounces`, for `bpm`) into a MIDI file, on the drum channel. */
export function writeBuzzes(
  file: alphaTab.midi.MidiFile,
  strokes: readonly { tick: number; ticks: number; key: number }[],
  bpm: number,
): void {
  const { midi } = alphaTab;
  const track = file.tracks[0];
  if (!track || strokes.length === 0) return;
  const ring = msToTicks(BOUNCE_RING_MS, bpm);
  for (const { tick: start, ticks, key } of strokes) {
    for (const bounce of buzzBounces(ticks, bpm)) {
      // The file's own ticks start before the score's where a grace note comes before beat one.
      const tick = file.tickShift + start + bounce.tick;
      track.events.push(
        new midi.NoteOnEvent(0, tick, PERCUSSION_CHANNEL, key, bounce.velocity),
        new midi.NoteOffEvent(0, tick + ring, PERCUSSION_CHANNEL, key, 0),
      );
    }
  }
  // Put in order once: addEvent walks back from the file's end for each, seconds for a slow roll.
  track.events.sort((a, b) => a.tick - b.tick);
}

/**
 * GM keys of the crashes, rides, splash and china. In MuseScore General's kit
 * (public/drumkit) they come out some ten times quieter than its snare and
 * forty times quieter than its kick, so a crash was lost under the band.
 */
export const CYMBAL_KEYS: ReadonlySet<number> = new Set([49, 51, 52, 53, 55, 57, 59]);

/** The cymbals' channel volume over the drum track's. Tune by ear here. */
export const CYMBAL_GAIN = 6;

/** Where one percussion track's notes play. */
export interface PercussionChannels {
  channel: number;
  /** Its crashes, rides, splash and china (liftCymbals), or null for a track with none. */
  cymbals: number | null;
}

/**
 * The programs that are drum kits in the player's soundfonts (Standard, Room,
 * Jazz, Brush). On the drum channel the synth plays the standard kit for any
 * other; on another channel it would play nothing.
 */
export const DRUM_KIT_PROGRAMS: ReadonlySet<number> = new Set([0, 8, 32, 40]);

const drumKitProgram = (program: number) => (DRUM_KIT_PROGRAMS.has(program) ? program : 0);

/**
 * Gives each percussion track a channel of its own, by track index. alphaTab
 * puts them all on the drum channel, where a mute or a level for one is a mute
 * or a level for every one (Drums only with a tambourine after the kit was
 * silence). The first with notes keeps the drum channel, and a song with one
 * drum track is left as it was. Each track's own volume, pan, fades and kit go
 * with its notes. `programOf` is the kit a track starts on: alphaTab writes a
 * program once per channel, so the file lacks the second of two equal ones (and
 * of two equal changes later on the same beat: Accepted SV.2 in docs/plan.md).
 */
export function splitPercussion(
  file: alphaTab.midi.MidiFile,
  programOf: (trackIndex: number) => number = () => 0,
): ReadonlyMap<number, PercussionChannels> {
  const { midi } = alphaTab;
  const used = new Set<number>();
  const percussionTracks = new Set<number>();
  const keysByTrack = new Map<number, Set<number>>();
  for (const event of file.tracks.flatMap((track) => track.events)) {
    if (!('channel' in event) || typeof event.channel !== 'number') continue;
    used.add(event.channel);
    if (event.channel !== PERCUSSION_CHANNEL) continue;
    percussionTracks.add(event.track);
    if (!(event instanceof midi.NoteOnEvent)) continue;
    const keys = keysByTrack.get(event.track) ?? new Set();
    keysByTrack.set(event.track, keys.add(event.noteKey));
  }
  const channelByTrack = new Map<number, number>();
  for (const track of [...keysByTrack.keys()].sort((a, b) => a - b)) {
    const channel = channelByTrack.size === 0 ? PERCUSSION_CHANNEL : freeChannel(used);
    used.add(channel);
    channelByTrack.set(track, channel);
  }
  const split = percussionTracks.size > 1;
  if (split) {
    for (const track of file.tracks) {
      const kept = track.events.filter((event) => {
        if (!('channel' in event) || event.channel !== PERCUSSION_CHANNEL) return true;
        const channel = channelByTrack.get(event.track);
        // A track with no notes has nothing to play, and its volume would land on another's.
        if (channel === undefined) return false;
        // playKitOn chooses the bank.
        if (isBankSelect(event)) return false;
        if (event instanceof midi.ProgramChangeEvent) event.program = drumKitProgram(event.program);
        event.channel = channel;
        return true;
      });
      track.events.splice(0, track.events.length, ...kept);
    }
    for (const [track, channel] of channelByTrack) {
      playKitOn(file, channel, keysByTrack.get(track)!, drumKitProgram(programOf(track)));
    }
  }
  return new Map(
    [...channelByTrack].map(([track, channel]) => [
      track,
      { channel, cymbals: liftCymbals(file, channel, { withPanAndFades: split }) },
    ]),
  );
}

function isBankSelect(event: alphaTab.midi.MidiEvent): boolean {
  const { midi } = alphaTab;
  return (
    event instanceof midi.ControlChangeEvent &&
    (event.controller === midi.ControllerType.BankSelectCoarse ||
      event.controller === midi.ControllerType.BankSelectFine)
  );
}

/**
 * Makes `channel` play a drum kit from the start of `file`. Two things lean on
 * alphaTab 1.9's synth: it loads a percussion preset's samples only for keys
 * played on the drum channel, so each key is also sent there once, silently,
 * before anything else; and a bank select of 128 (MSB 1, LSB 0) then a kit's
 * program makes a channel other than the drum channel play that kit.
 */
function playKitOn(
  file: alphaTab.midi.MidiFile,
  channel: number,
  keys: Iterable<number>,
  program = 0,
): void {
  const { midi } = alphaTab;
  file.tracks[0]?.events.unshift(
    ...[...keys].map((key) => new midi.NoteOnEvent(0, 0, PERCUSSION_CHANNEL, key, 0)),
    new midi.ControlChangeEvent(0, 0, channel, midi.ControllerType.BankSelectCoarse, 1),
    new midi.ControlChangeEvent(0, 0, channel, midi.ControllerType.BankSelectFine, 0),
    new midi.ProgramChangeEvent(0, 0, channel, program),
  );
}

/**
 * Moves the cymbal notes of one percussion channel to a channel of their own
 * that plays the same kit, so they can be turned up apart from the rest of it (a
 * channel volume is the only gain alphaTab's synth has; velocity tops out at
 * 127). Returns that channel, or null when there are no cymbal notes.
 * `withPanAndFades` copies those over; the channel's volume never is, since
 * CYMBAL_GAIN is tuned by ear over a channel at full volume.
 */
export function liftCymbals(
  file: alphaTab.midi.MidiFile,
  from: number = PERCUSSION_CHANNEL,
  { withPanAndFades = false }: { withPanAndFades?: boolean } = {},
): number | null {
  const { midi } = alphaTab;
  const used = new Set<number>();
  const cymbalNotes: alphaTab.midi.NoteEvent[] = [];
  const panAndFades: alphaTab.midi.ControlChangeEvent[] = [];
  const keys = new Set<number>();
  for (const track of file.tracks) {
    for (const event of track.events) {
      if (!('channel' in event) || typeof event.channel !== 'number') continue;
      used.add(event.channel);
      if (
        withPanAndFades &&
        event instanceof midi.ControlChangeEvent &&
        event.channel === from &&
        (event.controller === midi.ControllerType.PanCoarse ||
          event.controller === midi.ControllerType.ExpressionControllerCoarse)
      ) {
        panAndFades.push(event);
      }
      const isNote = event instanceof midi.NoteOnEvent || event instanceof midi.NoteOffEvent;
      if (!isNote || event.channel !== from || !CYMBAL_KEYS.has(event.noteKey)) continue;
      // playKitOn's silent notes stay on the drum channel: they are how samples load.
      if (event instanceof midi.NoteOnEvent && event.noteVelocity === 0) continue;
      cymbalNotes.push(event);
      keys.add(event.noteKey);
    }
  }
  const target = file.tracks[0];
  if (!target || keys.size === 0) return null;
  const channel = freeChannel(used);
  for (const note of cymbalNotes) note.channel = channel;
  for (const { track, tick, controller, value } of panAndFades) {
    target.addEvent(new midi.ControlChangeEvent(track, tick, channel, controller, value));
  }
  playKitOn(file, channel, keys);
  return channel;
}

/**
 * Takes alphaTab's metronome events out of a generated MIDI file and writes
 * `voice`'s notes in their place, on a channel no track uses. Returns that
 * channel, or null for a file with no track to write to.
 *
 * Two things lean on alphaTab 1.9's synth (alphaTabEngine.metronome.test.ts
 * checks the file it is given): it loads a percussion preset's samples only for
 * keys played on the drum channel, so each key is also sent there once,
 * silently, before anything else; and a bank select of 128 (MSB 1, LSB 0) then
 * program 0 makes a channel other than the drum channel play the drum kit.
 */
export function writeMetronome(file: alphaTab.midi.MidiFile, voice: MetronomeVoice): number | null {
  const { midi } = alphaTab;
  const beats: MetronomeBeat[] = [];
  const used = new Set<number>();
  for (const track of file.tracks) {
    const kept = track.events.filter((event) => {
      if (event instanceof midi.AlphaTabMetronomeEvent) {
        beats.push({
          tick: event.tick,
          counter: event.metronomeNumerator,
          durationInTicks: event.metronomeDurationInTicks,
        });
        return false;
      }
      if ('channel' in event && typeof event.channel === 'number') used.add(event.channel);
      return true;
    });
    track.events.splice(0, track.events.length, ...kept);
  }
  const target = file.tracks[0];
  if (!target) return null;
  const channel = freeChannel(used);
  // At the very start, so a silent drum-channel note can't end one of the song's.
  target.events.unshift(
    ...metronomeKeys(voice).map((key) => new midi.NoteOnEvent(0, 0, PERCUSSION_CHANNEL, key, 0)),
    new midi.ControlChangeEvent(0, 0, channel, midi.ControllerType.BankSelectCoarse, 1),
    new midi.ControlChangeEvent(0, 0, channel, midi.ControllerType.BankSelectFine, 0),
    new midi.ProgramChangeEvent(0, 0, channel, 0),
  );
  for (const note of metronomeNotes(beats, voice)) {
    target.events.push(
      new midi.NoteOnEvent(0, note.tick, channel, note.key, note.velocity),
      new midi.NoteOffEvent(0, note.offTick, channel, note.key, 0),
    );
  }
  // One stable sort gives addEvent's own order (after what is already at a tick).
  // addEvent walks back through the song for every note, and a sound changed while
  // playing is silent for as long as this takes.
  target.events.sort((a, b) => a.tick - b.tick);
  return channel;
}

/** The sample's tempo and length: two bars of 4/4, so beat one is heard come round again. */
const SAMPLE_BPM = 100;
const SAMPLE_BARS = 2;
const SAMPLE_BEATS_PER_BAR = 4;
/** Past the last click, so its decay isn't cut off. */
const SAMPLE_TAIL_MS = 400;

/**
 * Two bars of `voice` rendered offline through alphaTab's own synth and the
 * player's soundfonts, as interleaved stereo samples: the Settings page's
 * "Play sample" plays exactly what a song's metronome would.
 */
export function renderMetronomeSample(
  voice: MetronomeVoice,
  soundFonts: Uint8Array[],
  sampleRate: number,
): Float32Array {
  const { midi } = alphaTab;
  const file = new midi.MidiFile();
  const ticksPerBeat = file.division;
  const beatMs = 60000 / SAMPLE_BPM;
  file.addEvent(new midi.TempoChangeEvent(0, Math.round(beatMs * 1000)));
  for (let index = 0; index < SAMPLE_BARS * SAMPLE_BEATS_PER_BAR; index++) {
    file.addEvent(
      new midi.AlphaTabMetronomeEvent(
        0,
        index * ticksPerBeat,
        index % SAMPLE_BEATS_PER_BAR,
        ticksPerBeat,
        beatMs,
      ),
    );
  }
  writeMetronome(file, voice);

  const options = new alphaTab.synth.AudioExportOptions();
  options.soundFonts = soundFonts;
  options.sampleRate = sampleRate;
  // alphaTab's own tick stays off, as in the player.
  options.metronomeVolume = 0;
  const exporter = offlineSynth(sampleRate).exportAudio(options, file, [], new Map());
  const totalMs = SAMPLE_BARS * SAMPLE_BEATS_PER_BAR * beatMs + SAMPLE_TAIL_MS;
  const chunks: Float32Array[] = [];
  let renderedMs = 0;
  while (renderedMs < totalMs) {
    const chunk = exporter.render(250);
    if (!chunk) break;
    chunks.push(chunk.samples);
    renderedMs += 250;
  }
  const samples = new Float32Array(chunks.reduce((sum, chunk) => sum + chunk.length, 0));
  let offset = 0;
  for (const chunk of chunks) {
    samples.set(chunk, offset);
    offset += chunk.length;
  }
  return samples;
}

/** A synth for alphaTab's audio exporter. It never plays, so its output does nothing. */
export function offlineSynth(sampleRate: number): alphaTab.synth.AlphaSynth {
  const event = { on: () => {}, off: () => {} };
  const output = {
    sampleRate,
    open: () => {},
    play: () => {},
    destroy: () => {},
    pause: () => {},
    addSamples: () => {},
    resetSamples: () => {},
    activate: () => {},
    ready: event,
    samplesPlayed: event,
    sampleRequest: event,
    enumerateOutputDevices: () => Promise.resolve([]),
    setOutputDevice: () => Promise.resolve(),
    getOutputDevice: () => Promise.resolve(null),
  } as unknown as alphaTab.synth.ISynthOutput;
  return new alphaTab.synth.AlphaSynth(output, 500);
}

/** The player's soundfonts as bytes, for an offline render. */
export function fetchSoundFonts(
  urls: readonly string[],
  signal: AbortSignal,
): Promise<Uint8Array[]> {
  return Promise.all(urls.map((url) => fetchSoundFont(url, signal)));
}
