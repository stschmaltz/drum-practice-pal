/**
 * How an exercise's flams and buzz strokes sound when its written part is
 * played ("Hear it" on a drill, Unit 33). alphaTab gets both wrong for a
 * drummer: every grace note comes 120 ticks early, which at 60 BPM is an
 * eighth of a second (a pickup note, not a flam), and a buzz is so many equal
 * hits (a machine gun). Pure but for the score it is handed; the engine calls
 * it before each MIDI is made and as it is written (alphaTabEngine.ts).
 *
 * A flam and a bounce are lengths of time, whatever the tempo, but a MIDI is
 * written in ticks and the speed is live, so both stretch as the tempo is
 * changed under them. They are worked out for the BPM the MIDI is made at, and
 * again when that has moved too far (`ornamentsStillFit`) and nothing plays.
 *
 * A drag's two notes keep alphaTab's places, 60 ticks apart: a ruff is played
 * open, and that is a sixty-fourth note at any tempo.
 */
import type { model } from '@coderline/alphatab';
import { TICKS_PER_QUARTER } from './barTicks';

/**
 * How far a flam's grace note comes before its main note. Two sticks heard as
 * one thick note are some 20 to 40 ms apart: closer is one note, wider is two.
 */
export const FLAM_GAP_MS = 30;

/** How far the tempo may move, either way, with a flam still 20 to 40 ms wide. */
const SLOWEST_FIT = 0.75;
const FASTEST_FIT = 1.5;

/** alphaTab's values, by number: importing its enums would load it with this module. */
const NO_GRACE: model.GraceType = 0;
const GRACE_BEFORE_BEAT: model.GraceType = 2;
const BUZZ_STYLE = 1;

/** A length of time in ticks at a tempo: one tick at least. */
export const msToTicks = (ms: number, bpm: number) =>
  Math.max(1, Math.round((ms * bpm * TICKS_PER_QUARTER) / 60_000));

/** Every beat of the score, in order. */
function* beatsOf(score: model.Score): Generator<model.Beat> {
  for (const track of score.tracks)
    for (const staff of track.staves)
      for (const bar of staff.bars) for (const voice of bar.voices) yield* voice.beats;
}

/** The one grace note of a flam; null for a beat with none, or two (a drag). */
function flamOf(beat: model.Beat): model.Beat | null {
  if (beat.graceType !== NO_GRACE || beat.graceGroup?.beats.length !== 1) return null;
  const grace = beat.graceGroup.beats[0]!;
  return grace.graceType === GRACE_BEFORE_BEAT ? grace : null;
}

export const isBuzz = (beat: model.Beat): boolean =>
  beat.isTremolo && (beat.tremoloPicking?.style as number) === BUZZ_STYLE;

/** Whether anything in the score is timed here. */
export function hasOrnaments(score: model.Score): boolean {
  for (const beat of beatsOf(score)) if (isBuzz(beat) || flamOf(beat)) return true;
  return false;
}

/**
 * Turns an exercise's slashed notes into buzz strokes, drawn with the "z" of a
 * press roll. Set on the loaded score, because a Guitar Pro file can't say it:
 * the file has three slashes. With no slash left to count alphaTab plays
 * nothing for them, and the engine writes `buzzBounces` in their place.
 */
export function markBuzzes(score: model.Score): void {
  for (const beat of beatsOf(score)) {
    if (!beat.tremoloPicking) continue;
    beat.tremoloPicking.marks = 0;
    (beat.tremoloPicking as { style: number }).style = BUZZ_STYLE;
  }
}

/**
 * Puts every flam's grace note `FLAM_GAP_MS` before its main note at `bpm`.
 * Places, not steps, so it can be called again for another BPM. The note
 * before is let last until the grace note, as it would with none.
 */
export function placeFlams(score: model.Score, bpm: number): void {
  const gap = msToTicks(FLAM_GAP_MS, bpm);
  for (const beat of beatsOf(score)) {
    const grace = flamOf(beat);
    if (!grace) continue;
    grace.playbackStart = beat.playbackStart - gap;
    grace.playbackDuration = gap;
    const before = grace.previousBeat;
    if (!before) continue;
    // The bar before ends where this one starts, and a grace note before beat one is behind it.
    const barStart =
      before.voice === beat.voice ? 0 : before.voice.bar.masterBar.calculateDuration();
    before.playbackDuration = barStart + grace.playbackStart - before.playbackStart;
  }
}

/** Whether flams and buzzes timed for `placedBpm` still sound like themselves at `bpm`. */
export function ornamentsStillFit(placedBpm: number, bpm: number): boolean {
  const moved = bpm / placedBpm;
  return moved >= SLOWEST_FIT && moved <= FASTEST_FIT;
}

/** One bounce of a buzz stroke: ticks after the stroke lands, and its MIDI velocity. */
export interface Bounce {
  tick: number;
  velocity: number;
}

/** The stroke itself: under a plain note (95), as a press into the head is. */
const BUZZ_VELOCITY = 72;
/** What the first bounce keeps of the stroke, and each one after it of the one before. */
const FIRST_BOUNCE_SOFTER = 0.6;
const BOUNCE_SOFTER = 0.92;
const FIRST_BOUNCE_MS = 30;
const BOUNCE_SOONER = 0.94;
const LAST_BOUNCE_MS = 13;
/** Below this a bounce can't be heard, and the stick has come to rest. */
const QUIETEST_BOUNCE = 6;

/**
 * A stick pressed into the head: the stroke, then bounces that come closer and
 * softer until the other hand's stroke (`strokeTicks` later) or until they die
 * away, whichever is first. So a slow roll has gaps between the hands, as a
 * real one does.
 */
export function buzzBounces(strokeTicks: number, bpm: number): Bounce[] {
  const bounces: Bounce[] = [];
  const strokeMs = (strokeTicks * 60_000) / (bpm * TICKS_PER_QUARTER);
  let at = 0;
  let gap = FIRST_BOUNCE_MS;
  let velocity = BUZZ_VELOCITY;
  // The last one leaves room, or it would thicken the next hand's stroke.
  while (velocity >= QUIETEST_BOUNCE && at <= strokeMs - LAST_BOUNCE_MS) {
    const tick = at === 0 ? 0 : msToTicks(at, bpm);
    bounces.push({ tick, velocity: Math.round(velocity) });
    at += gap;
    gap = Math.max(LAST_BOUNCE_MS, gap * BOUNCE_SOONER);
    velocity *= bounces.length === 1 ? FIRST_BOUNCE_SOFTER : BOUNCE_SOFTER;
  }
  return bounces;
}

/** Every buzz stroke of a score as it is played: where it lands, how long until the next note, its key. */
export function playedBuzzes(
  score: model.Score,
  bars: readonly { barIndex: number; start: number }[],
): { tick: number; ticks: number; key: number }[] {
  const byBar = new Map<number, model.Beat[]>();
  for (const beat of beatsOf(score)) {
    if (!isBuzz(beat)) continue;
    const { index } = beat.voice.bar;
    byBar.set(index, [...(byBar.get(index) ?? []), beat]);
  }
  return bars.flatMap(({ barIndex, start }) =>
    (byBar.get(barIndex) ?? []).flatMap((beat) =>
      beat.notes.map((note) => ({
        tick: start + beat.playbackStart,
        ticks: beat.playbackDuration,
        key: percussionKey(note),
      })),
    ),
  );
}

/** The drum a note of a percussion track hits, as its MIDI key. */
function percussionKey(note: model.Note): number {
  const { percussionArticulations } = note.beat.voice.bar.staff.track;
  // A file that keeps no list of its own names the key itself.
  return (
    percussionArticulations[note.percussionArticulation]?.outputMidiNumber ??
    note.percussionArticulation
  );
}
