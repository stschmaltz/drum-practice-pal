/**
 * A sitting: all the practice of one loop, or of the whole song from one
 * source (Unit 21), from the moment it is opened on a player screen until it
 * is left (another loop or source, or the screen). Pure. It is
 * what the practice screen's time and passes count, and what the song's
 * overview sums up afterwards. Sessions are logged as before
 * (sessionTracker.ts); a sitting only adds them up, with whatever was played
 * of a session too short to log.
 */
import { ratioToPercent } from '@/features/player/speed';
import { durationLabel } from './sessions';
import {
  playedMsAt,
  recordRepeats,
  recordTarget,
  sameTarget,
  targetKey,
  type PracticeTarget,
  type TrackedRecord,
  type TrackerState,
} from './sessionTracker';

/** The sitting under way, less the session still open: usePracticeTracker keeps it. */
export interface SittingTally {
  target: PracticeTarget;
  /** Wall-clock ms when the loop (or the source) was opened. */
  beganAt: number;
  startSpeedRatio: number;
  /** The speed last seen while this was the one open. */
  speedRatio: number;
  /** From the sessions that have ended. */
  loggedSeconds: number;
  loggedRepeats: number;
}

export interface SittingInput {
  now: number;
  /** What is practised on the screen; null when nothing is. */
  target: PracticeTarget | null;
  speedRatio: number;
}

/**
 * The tally after any change the tracker hears of. `ended` is the session
 * that step ended, if one did: it joins the tally of its own loop or source
 * only, so a switch starts the new one's sitting from nothing.
 */
export function tallySitting(
  tally: SittingTally | null,
  input: SittingInput,
  ended: TrackedRecord | null,
): SittingTally | null {
  if (input.target === null) return null;
  if (tally === null || !sameTarget(tally.target, input.target)) {
    return {
      target: input.target,
      beganAt: input.now,
      startSpeedRatio: input.speedRatio,
      speedRatio: input.speedRatio,
      loggedSeconds: 0,
      loggedRepeats: 0,
    };
  }
  const mine = ended !== null && sameTarget(recordTarget(ended), tally.target) ? ended : null;
  return {
    ...tally,
    speedRatio: input.speedRatio,
    loggedSeconds: tally.loggedSeconds + (mine?.durationSeconds ?? 0),
    loggedRepeats: tally.loggedRepeats + (mine === null ? 0 : recordRepeats(mine)),
  };
}

/** A sitting so far: the sessions that ended plus the one open now. */
export interface SittingProgress {
  target: PracticeTarget;
  beganAt: number;
  playedSeconds: number;
  repeats: number;
  startSpeedRatio: number;
  endSpeedRatio: number;
}

export function sittingProgress(
  tally: SittingTally | null,
  open: TrackerState,
  now: number,
): SittingProgress | null {
  if (!tally) return null;
  const mine = open !== null && sameTarget(open.target, tally.target) ? open : null;
  return {
    target: tally.target,
    beganAt: tally.beganAt,
    playedSeconds: tally.loggedSeconds + (mine ? Math.floor(playedMsAt(mine, now) / 1000) : 0),
    repeats: tally.loggedRepeats + (mine?.repeats ?? 0),
    startSpeedRatio: tally.startSpeedRatio,
    endSpeedRatio: tally.speedRatio,
  };
}

/** A sitting that has ended, as the song's overview sums it up. */
export interface Sitting extends SittingProgress {
  songId: string;
  /** The loop's name, or the source's ("Played through", "Original"): `practisedName`. */
  name: string;
}

/** Only a sitting with the play time a session needs is worth a line. */
export function keepsSitting(
  sitting: Pick<Sitting, 'playedSeconds'>,
  minPlaySeconds: number,
): boolean {
  return sitting.playedSeconds >= minPlaySeconds;
}

/** The list with this sitting in it once: told again (an effect run twice), it replaces itself. */
export function withSitting(sittings: readonly Sitting[], sitting: Sitting): Sitting[] {
  const isSame = (other: Sitting) =>
    sameTarget(other.target, sitting.target) && other.beganAt === sitting.beganAt;
  return [...sittings.filter((other) => !isSame(other)), sitting];
}

export type SittingLine = Pick<
  Sitting,
  'target' | 'name' | 'playedSeconds' | 'repeats' | 'startSpeedRatio' | 'endSpeedRatio'
> & {
  /** `targetKey` of the target: one line per loop or source. */
  key: string;
};

/**
 * One line per loop or source, in the order first practised: one gone back
 * to is added up.
 */
export function sittingLines(sittings: readonly Sitting[]): SittingLine[] {
  const lines = new Map<string, SittingLine>();
  for (const sitting of [...sittings].sort((a, b) => a.beganAt - b.beganAt)) {
    const key = targetKey(sitting.target);
    const line = lines.get(key);
    lines.set(
      key,
      line
        ? {
            ...line,
            name: sitting.name,
            playedSeconds: line.playedSeconds + sitting.playedSeconds,
            repeats: line.repeats + sitting.repeats,
            endSpeedRatio: sitting.endSpeedRatio,
          }
        : {
            key,
            target: sitting.target,
            name: sitting.name,
            playedSeconds: sitting.playedSeconds,
            repeats: sitting.repeats,
            startSpeedRatio: sitting.startSpeedRatio,
            endSpeedRatio: sitting.endSpeedRatio,
          },
    );
  }
  return [...lines.values()];
}

/**
 * A loop's "12 min, 80% → 90%", or one speed when it didn't change. Compared
 * as the percents shown, so 80% → 80% is never written for two ratios that
 * round alike. A whole song's is its time alone ("12 min"): the plan's
 * "Played through · 12 min", and nothing charts a whole song's speed yet.
 */
export function sittingFacts(line: SittingLine): string {
  if (line.target.kind === 'song') return durationLabel(line.playedSeconds);
  const from = ratioToPercent(line.startSpeedRatio);
  const to = ratioToPercent(line.endSpeedRatio);
  const speed = from === to ? `${to}%` : `${from}% → ${to}%`;
  return `${durationLabel(line.playedSeconds)}, ${speed}`;
}

/** "Verse fill: 12 min, 80% → 90%", or a whole song's "Played through · 12 min" and "Original · 8 min". */
export function sittingLineText(line: SittingLine): string {
  return `${line.name}${sittingSeparator(line)}${sittingFacts(line)}`;
}

/** Between a line's name and its facts: a colon after a loop's name, a dot after a source's. */
export function sittingSeparator(line: Pick<SittingLine, 'target'>): string {
  return line.target.kind === 'song' ? ' · ' : ': ';
}
