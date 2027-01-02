/**
 * Works out practice sessions from what the player is doing. Pure: every
 * function takes the tracker's state and the time, and returns the next state
 * plus the session that ended, if one did. usePracticeTracker.ts feeds it.
 *
 * The rules (docs/agents/practice.md and free-practice.md):
 * - What is practised is a loop, the whole song from one source (the tab
 *   with no loop set, or a YouTube recording playing in the app), or free
 *   practice to the metronome with no song: a `PracticeTarget`. Only time it
 *   is sounding counts: count-ins, pauses and (for the tab and loops) time the
 *   page is hidden are left out.
 * - A session is logged when playback stops with at least SESSION_MIN_PLAY_SECONDS
 *   of play time. A shorter stretch is kept and added to when playback carries
 *   on, so three 15-second goes at a fill are one session.
 * - Changing what is practised (another loop, back to the whole song, another
 *   source, the loop deleted, the page left) ends the session: it is logged if
 *   long enough, dropped if not.
 * - A session's speed is the speed most of it was played at (the later one on
 *   a tie), not the speed it ended on: ten minutes at 80% and a last minute's
 *   try at 100% is practice at 80% (Unit 17). Free practice has no speed: its
 *   click's BPM and meter take the speed's place, by the same rule.
 * - Proof of sound, for a target whose time counts with nobody watching
 *   (`TrackerInput.needsProof`; so far free practice, which counts with the
 *   page hidden). The clock alone can't be trusted there: a laptop that slept
 *   with the click on comes back with the player still saying it plays. So a
 *   stretch of such a session counts only while the player goes on proving
 *   that it sounds (`proveSounding`, fed from the synth's reports of samples
 *   played), in three steps:
 *   - a stretch begins unheard, and counts nothing until its first proof,
 *     so starts and presses with the sound gone never add up to practice
 *     (23 Test round 2). That first proof makes it count from its start;
 *   - from then on it counts up to now, while the last proof is no older
 *     than SOUND_PROOF_GAP_MS, and only up to that proof once it is;
 *   - a proof after such a silence starts a new stretch there: the silence
 *     is a gap in the session, like a count-in, not counted and not its end.
 */
import type { PlayerStatus } from '@/features/player/PlayerService';
import { ratioToPercent } from '@/features/player/speed';
import type { Database } from '@/lib/database.types';
import { SESSION_MAX_DURATION_SECONDS } from '@/lib/schema';

/** What a whole-song session was played along to (Unit 21): the tab's synth, or a YouTube recording. */
export type SongSource = Database['public']['Enums']['song_session_source'];

/**
 * What is being practised: a loop, the whole song from one source, or free
 * practice (Unit 23: the metronome with no song; one target per name, whatever
 * its BPM and meter), or one of the app's drills (Unit 33: each a target of its
 * own, by its key). The tracker's key: a change of it ends the session under way.
 */
export type PracticeTarget =
  | { kind: 'loop'; loopId: string }
  | { kind: 'song'; songId: string; source: SongSource }
  /** One or neither, never both (`freeTarget`). Left off when not set, never null. */
  | { kind: 'free'; practiceId?: string; drill?: string };

export function loopTarget(loopId: string): PracticeTarget {
  return { kind: 'loop', loopId };
}

export function wholeSongTarget(songId: string, source: SongSource): PracticeTarget {
  return { kind: 'song', songId, source };
}

const FREE_TARGET: PracticeTarget = { kind: 'free' };

/**
 * Free practice: under a practice's name, on a drill, or neither. The one rule
 * for what a drill excludes: it is what is being worked on, so it takes no
 * practice's name (and, in `recordOf`, no backing).
 */
export function freeTarget(practiceId?: string | null, drill?: string | null): PracticeTarget {
  if (drill) return { kind: 'free', drill };
  return practiceId ? { kind: 'free', practiceId } : FREE_TARGET;
}

/** One string per target, for a dependency list or a map: equal exactly when `sameTarget` is. */
export function targetKey(target: PracticeTarget): string {
  if (target.kind === 'free') {
    if (target.drill) return `free:drill:${target.drill}`;
    return target.practiceId ? `free:${target.practiceId}` : 'free';
  }
  return target.kind === 'loop'
    ? `loop:${target.loopId}`
    : `song:${target.songId}:${target.source}`;
}

export function sameTarget(a: PracticeTarget | null, b: PracticeTarget | null): boolean {
  if (a === null || b === null) return a === b;
  return targetKey(a) === targetKey(b);
}

/** Play time a session needs before it is worth logging. Tunable. */
export const SESSION_MIN_PLAY_SECONDS = 30;

/**
 * The longest silence between two proofs of sound (`proveSounding`) that still
 * counts as sounding, for a session that needs proof. While it plays, the
 * synth reports its position about every 10 ms, so anything near a second is
 * already unusual. Five seconds is longer than every stall measured with the
 * click really running (about a second from "playing" to the first sample, a
 * metronome sound change's rebuild, a slow phone's main thread held up), and
 * far shorter than anything that matters the other way (a closed lid, a
 * locked phone). So a stall keeps its time, a sleep loses all of it, and the
 * most that can ever be counted with nothing sounding is these five seconds
 * after sound that was really reported. Shorter than SESSION_MIN_PLAY_SECONDS,
 * so a silence can never make a session, by itself or added to others.
 */
export const SOUND_PROOF_GAP_MS = 5000;

/**
 * What free practice's click is set to (Unit 23). `bpm` is clicks a minute, a
 * click being one beat of the meter: a quarter note in 4/4, an eighth in 6/8.
 */
export interface ClickSetting {
  bpm: number;
  beatsPerBar: number;
  beatUnit: number;
}

export function isSameClick(a: ClickSetting | undefined, b: ClickSetting | undefined): boolean {
  if (a === undefined || b === undefined) return a === b;
  return a.bpm === b.bpm && a.beatsPerBar === b.beatsPerBar && a.beatUnit === b.beatUnit;
}

/** Play time at one speed (or, in free practice, one click setting) within a session. */
export interface SpeedTime {
  /** The ratio last played of those that show as this speed's percent. */
  speedRatio: number;
  /** Free practice: the click this time was played to. Absent for a loop or a song. */
  click?: ClickSetting;
  groove?: string | null;
  playedMs: number;
}

/** A session under way: one loop or whole song, from the first moment it sounded. */
export interface OpenSession {
  /** Chosen when the session opens and kept through every retry, so it can't be logged twice. */
  id: string;
  target: PracticeTarget;
  /** Wall-clock ms when the loop first sounded. */
  startedAt: number;
  /** Play time banked from stretches that have ended, in ms. */
  playedMs: number;
  /**
   * The banked play time by speed: one entry per speed as the app shows it (a
   * whole percent), the speed played most recently last. Adds up to `playedMs`.
   * Only speeds with play time are here: a stretch of no time adds none.
   */
  speedTimes: readonly SpeedTime[];
  /** When the stretch sounding now began; null while paused, counting in or hidden. */
  playingSince: number | null;
  /** Loop passes completed. Always 0 for a whole song, which has no passes. */
  repeats: number;
  /**
   * The speed last seen while this was what was being practiced: what the
   * stretch sounding now is played at, or the next one will be.
   */
  speedRatio: number;
  /** Free practice: the click last seen, as `speedRatio` is for a loop or a song. */
  click?: ClickSetting;
  groove?: string | null;
  /**
   * Only on a session whose time needs proof of sound (`TrackerInput.needsProof`):
   * when the player last proved that the stretch sounding now sounds. A stretch
   * begins with its own start here. Absent, the session counts by the clock.
   */
  provenAt?: number;
  /**
   * The stretch sounding now has had no proof yet: `provenAt` is still its
   * start, and none of the stretch counts until the player reports in it.
   */
  unheard?: boolean;
}

export type TrackerState = OpenSession | null;

/**
 * A finished loop session, ready to send: the practice_sessions columns in the
 * app's terms. No `kind` is ever set on it: records queued by builds before
 * Unit 21 have none, and the outbox still holds them.
 */
export interface SessionRecord {
  kind?: 'loop';
  id: string;
  loopId: string;
  /** ISO timestamp. */
  startedAt: string;
  durationSeconds: number;
  speedRatio: number;
  repeats: number;
}

/** A finished whole-song session (Unit 21): the song_sessions columns in the app's terms. */
export interface SongSessionRecord {
  kind: 'song';
  id: string;
  songId: string;
  source: SongSource;
  /** ISO timestamp. */
  startedAt: string;
  durationSeconds: number;
  speedRatio: number;
}

/**
 * A finished free practice session (Unit 23): the free_sessions columns in the
 * app's terms. The BPM and meter are the ones most of it was played at.
 */
export interface FreeSessionRecord {
  practiceId?: string;
  lastClick?: ClickSetting;
  groove?: string;
  kind: 'free';
  id: string;
  /** ISO timestamp. */
  startedAt: string;
  durationSeconds: number;
  bpm: number;
  beatsPerBar: number;
  beatUnit: number;
  /**
   * The drill it was played on (Unit 33). Left off for the metronome alone, as
   * on every record queued by a build from before drills.
   */
  drill?: string;
}

/**
 * Any session the tracker ends: a loop's, a whole song's or free practice's.
 * Everything that sends one takes this.
 */
export type TrackedRecord = SessionRecord | SongSessionRecord | FreeSessionRecord;

export function isSongSessionRecord(record: TrackedRecord): record is SongSessionRecord {
  return record.kind === 'song';
}

export function isFreeSessionRecord(record: TrackedRecord): record is FreeSessionRecord {
  return record.kind === 'free';
}

/** A loop's record: the one kind with no mark (see `SessionRecord`). */
export function isLoopSessionRecord(record: TrackedRecord): record is SessionRecord {
  return record.kind === undefined || record.kind === 'loop';
}

/** What a finished session was practice of. */
export function recordTarget(record: TrackedRecord): PracticeTarget {
  if (isFreeSessionRecord(record)) return freeTarget(record.practiceId, record.drill);
  return isSongSessionRecord(record)
    ? wholeSongTarget(record.songId, record.source)
    : loopTarget(record.loopId);
}

/** The loop passes a finished session counted: only a loop has any. */
export function recordRepeats(record: TrackedRecord): number {
  return isLoopSessionRecord(record) ? record.repeats : 0;
}

/**
 * What is sounding. `sounding`: playing (for the tab and loops, with the page
 * on show). `countingIn`: a gap, a count-in clicking (before the start or
 * before a repeat) or a video buffering; its time isn't practice, but it
 * doesn't end the session either. `stopped`: paused, stopped, not loaded, or
 * (the tab) the page is hidden.
 */
export type TrackerPhase = 'sounding' | 'countingIn' | 'stopped';

/** What the page knows at one moment. */
export interface TrackerInput {
  /** Wall-clock ms (Date.now()). */
  now: number;
  /** What is being practised; null when nothing is (a screen with no loop), and when the page is being left. */
  target: PracticeTarget | null;
  phase: TrackerPhase;
  speedRatio: number;
  /**
   * Free practice: what the click is set to. It stands where the speed does
   * for a loop: time is banked per setting, and the record takes the one most
   * of the session was played to. Left out for a loop or a song.
   */
  click?: ClickSetting;
  groove?: string | null;
  /**
   * The player's status isn't enough to say this sounds: the target counts
   * with nobody watching (free practice, with the page hidden, where a machine
   * can sleep unseen). Its time counts only between proofs of sound, which
   * whoever feeds the tracker hands to `proveSounding`.
   */
  needsProof?: boolean;
  /** The New form is naming an open, previously unnamed session. */
  naming?: boolean;
}

export interface TrackerStep {
  state: TrackerState;
  /** The session this step ended, to be logged; null when none ended or it was too short. */
  ended: TrackedRecord | null;
}

export interface TrackerOptions {
  /** A new session's id; randomUuid in the app. */
  newId: () => string;
  minPlaySeconds?: number;
}

/** Whether the player has said nothing for so long since a proof of sound that what followed it wasn't heard. */
function isSilenceSince(provenAt: number, now: number): boolean {
  return now - provenAt > SOUND_PROOF_GAP_MS;
}

/**
 * Where the stretch sounding now has counted to at `now`: `now` itself for a
 * session that counts by the clock. For one that needs proof of sound, `now`
 * only while the stretch has been heard and its last proof is recent;
 * otherwise that proof (for an unheard stretch, its own start, so nothing).
 * Nothing was heard after it (the machine slept, the phone locked), so none
 * of that counts, the tolerance included: when unsure, less.
 */
function countedUntil(session: OpenSession, now: number): number {
  const { provenAt } = session;
  if (provenAt === undefined) return now;
  return session.unheard || isSilenceSince(provenAt, now) ? provenAt : now;
}

/** The stretch sounding now, in ms, as far as it counts. A clock set back mid-stretch counts as nothing. */
function stretchMsAt(session: OpenSession, now: number): number {
  if (session.playingSince === null) return 0;
  return Math.max(0, countedUntil(session, now) - session.playingSince);
}

/** Play time so far, counting the stretch still sounding. */
export function playedMsAt(session: OpenSession, now: number): number {
  return session.playedMs + stretchMsAt(session, now);
}

/**
 * The session with the stretch sounding now, if any, banked under the speed
 * it was played at. Every change of speed and every stop goes through here,
 * so a stretch is only ever at one speed.
 *
 * A stretch of no time (a speed set and changed or stopped in the same
 * instant, or the clock set back under it) was not played: it ends, but it
 * neither makes its speed the one played last nor replaces the ratio that was.
 */
function withStretchBanked(session: OpenSession, now: number): OpenSession {
  if (session.playingSince === null) return session;
  const stretchMs = stretchMsAt(session, now);
  if (stretchMs === 0) return { ...session, playingSince: null };
  const key = settingKey(session);
  const isSameSetting = (time: SpeedTime) => settingKey(time) === key;
  const before = session.speedTimes.find(isSameSetting)?.playedMs ?? 0;
  const played: SpeedTime = { speedRatio: session.speedRatio, playedMs: before + stretchMs };
  if (session.click !== undefined) played.click = session.click;
  if (session.groove) played.groove = session.groove;
  return {
    ...session,
    playedMs: session.playedMs + stretchMs,
    speedTimes: [...session.speedTimes.filter((time) => !isSameSetting(time)), played],
    playingSince: null,
  };
}

/**
 * What tells one setting's play time from another's. A speed is told as the
 * app shows it, a whole percent; a click (free practice) by its BPM and meter,
 * since two BPMs a step apart can round to one percent of the click score's tempo.
 */
function settingKey({
  speedRatio,
  click,
  groove,
}: Pick<SpeedTime, 'speedRatio' | 'click' | 'groove'>): string {
  return click === undefined
    ? `speed:${ratioToPercent(speedRatio)}`
    : `click:${click.bpm}:${click.beatsPerBar}/${click.beatUnit}:${groove ?? ''}`;
}

// A backing can span several tempos. Add them before comparing it to the
// others, including the click alone. The last entry wins equal totals.
function mainGroove(times: readonly SpeedTime[]) {
  const totals = new Map<string | undefined, number>();
  let best = 0;
  let winner: string | undefined;
  for (const time of times) {
    const key = time.groove ?? undefined;
    const played = (totals.get(key) ?? 0) + time.playedMs;
    totals.set(key, played);
    if (played >= best) {
      best = played;
      winner = key;
    }
  }
  return winner;
}

/**
 * The speed (or click) with the most banked play time; on a tie the one
 * played later. Speeds are told apart as the app shows them, so 85 BPM typed
 * twice (two ratios, both "71%") is one speed. Before anything is banked, the
 * one set.
 */
function mainSetting(session: OpenSession): Pick<SpeedTime, 'speedRatio' | 'click' | 'groove'> {
  const groove = session.target.kind === 'free' ? mainGroove(session.speedTimes) : undefined;
  let main: SpeedTime | null = null;
  for (const time of session.speedTimes) {
    if (time.groove !== groove) continue;
    if (main === null || time.playedMs >= main.playedMs) main = time;
  }
  return main ?? session;
}

/**
 * A session with nothing still sounding (withStretchBanked), as the record to
 * log. Null for free practice that was never told its click: there would be
 * no BPM or meter to log it with (the page always sends one).
 */
function recordOf(session: OpenSession): TrackedRecord | null {
  const { playedMs, target } = session;
  const startedAt = new Date(session.startedAt).toISOString();
  // The database refuses longer; a clock that jumped ahead mid-session is the only way there.
  const durationSeconds = Math.min(Math.round(playedMs / 1000), SESSION_MAX_DURATION_SECONDS);
  const { speedRatio, click, groove } = mainSetting(session);
  if (target.kind === 'free') {
    if (!click) return null;
    const record: FreeSessionRecord = {
      kind: 'free',
      id: session.id,
      startedAt,
      durationSeconds,
      ...click,
    };
    if (target.drill) record.drill = target.drill;
    else if (groove) record.groove = groove;
    if (target.practiceId) record.practiceId = target.practiceId;
    // What is worked on by name opens next time where it ended.
    if (target.practiceId || target.drill) {
      // Banking puts only nonzero sounding stretches here, most recent last.
      const lastClick = session.speedTimes.filter((time) => !time.groove).at(-1)?.click;
      if (lastClick) record.lastClick = lastClick;
    }
    return record;
  }
  if (target.kind === 'song') {
    const { songId, source } = target;
    return { kind: 'song', id: session.id, songId, source, startedAt, durationSeconds, speedRatio };
  }
  return {
    id: session.id,
    loopId: target.loopId,
    startedAt,
    durationSeconds,
    speedRatio,
    repeats: session.repeats,
  };
}

/** The session, nothing still sounding, as a record if it has enough play time to be logged, else null. */
function recordIfLongEnough(session: OpenSession, minPlayMs: number): TrackedRecord | null {
  return session.playedMs >= minPlayMs ? recordOf(session) : null;
}

/** What leaving this target now would log. A routine may read it before the save starts. */
export function recordOnExit(
  session: OpenSession,
  now: number,
  minPlaySeconds = SESSION_MIN_PLAY_SECONDS,
): TrackedRecord | null {
  return recordIfLongEnough(withStretchBanked(session, now), minPlaySeconds * 1000);
}

/** A session opens the moment what is practised sounds; with nothing practised, or before that moment, there is none. */
function sessionOpenedBy(input: TrackerInput, newId: () => string): TrackerState {
  if (input.target === null || input.phase !== 'sounding') return null;
  return withStretchStarted(
    {
      id: newId(),
      target: input.target,
      startedAt: input.now,
      playedMs: 0,
      speedTimes: [],
      playingSince: null,
      repeats: 0,
      speedRatio: input.speedRatio,
    },
    input,
  );
}

/** The session with a stretch beginning at the input's moment, at its speed and click. */
function withStretchStarted(session: OpenSession, input: TrackerInput): OpenSession {
  const started = withClick(
    { ...session, playingSince: input.now, speedRatio: input.speedRatio },
    input,
  );
  return withProofFrom(started, input.now, input.needsProof ?? false);
}

/** The session set to a click, or to none: an absent click is left off, never stored as undefined. */
function withClick(session: OpenSession, { click, groove }: TrackerInput): OpenSession {
  const next = { ...session };
  if (click === undefined) delete next.click;
  else next.click = click;
  if (groove) next.groove = groove;
  else delete next.groove;
  return next;
}

/**
 * The session with the stretch that begins at `now` marked for proof of
 * sound, or for none. Asked for, the stretch's start stands as its first
 * proof (the player has just said it plays, and its first sample can be a
 * second away), but `unheard`: it counts only once a report has come in it.
 * Not asked for, both marks are left off, never stored as undefined.
 */
function withProofFrom(session: OpenSession, now: number, needsProof: boolean): OpenSession {
  const next = { ...session };
  if (needsProof) {
    next.provenAt = now;
    next.unheard = true;
  } else {
    delete next.provenAt;
    delete next.unheard;
  }
  return next;
}

/**
 * Takes in the page's state after any change to it (what is practised, the
 * player's status, the speed, the page's visibility) and says which session
 * ended.
 */
export function observe(
  state: TrackerState,
  input: TrackerInput,
  { newId, minPlaySeconds = SESSION_MIN_PLAY_SECONDS }: TrackerOptions,
): TrackerStep {
  const minPlayMs = minPlaySeconds * 1000;

  // New can give this open sitting a name. Picking another existing target
  // normally must end it, even when the previous one had no name.
  if (
    input.naming &&
    state &&
    sameTarget(state.target, FREE_TARGET) &&
    input.target?.kind === 'free' &&
    input.target.practiceId &&
    // Muting a playing click pauses the clock but leaves the same session open.
    input.phase !== 'stopped'
  ) {
    state = { ...state, target: input.target };
  }
  if (state && !sameTarget(state.target, input.target)) {
    // Left the loop or the source. Only its own speeds count, never the input's:
    // "Play loop" on another loop sets that loop's saved speed in the same step.
    const ended = recordOnExit(state, input.now, minPlaySeconds);
    return { state: sessionOpenedBy(input, newId), ended };
  }
  if (!state) return { state: sessionOpenedBy(input, newId), ended: null };

  if (input.phase === 'sounding') {
    if (
      state.playingSince !== null &&
      input.speedRatio === state.speedRatio &&
      (input.groove ?? undefined) === state.groove &&
      isSameClick(input.click, state.click)
    ) {
      return { state, ended: null };
    }
    // A new stretch: after a pause or a count-in, or because the speed (or the
    // click's BPM or meter) changed mid-play, which banks what was played at the old one.
    return { state: withStretchStarted(withStretchBanked(state, input.now), input), ended: null };
  }

  // The stretch that just ended, if one was running, was played at the speed
  // the tracker had, whatever speed arrives with the stop.
  const banked = withStretchBanked(state, input.now);
  // A stop is where a session is logged, once it is long enough. A count-in is
  // only a gap in it, and a session too short so far waits for more.
  const ended = input.phase === 'stopped' ? recordIfLongEnough(banked, minPlayMs) : null;
  if (ended) return { state: null, ended };
  // A speed (or click) set while paused is the one the next stretch plays at.
  return {
    state: withClick({ ...banked, speedRatio: input.speedRatio }, input),
    ended: null,
  };
}

/**
 * The player has just proved that it sounds (the synth reported a position,
 * which it does only for samples it really played). Nothing to a session that
 * needs no proof, or with nothing sounding.
 *
 * A proof that comes after a silence (`isSilenceSince`) ends the stretch at
 * the proof before it and starts a new one here: the silence is a gap in the
 * session, like a count-in. The session carries on, with its id, its start
 * and everything banked, at the same speed and click. Either way the stretch
 * has now been heard: a stretch's first proof is what makes its start count.
 *
 * Only a position reported for samples played is proof: the caller leaves out
 * the ones the synth reports for a move (usePracticeTracker.ts).
 */
export function proveSounding(state: TrackerState, now: number): TrackerState {
  if (state === null || state.provenAt === undefined || state.playingSince === null) return state;
  if (now === state.provenAt && !state.unheard) return state;
  const heard = isSilenceSince(state.provenAt, now)
    ? { ...withStretchBanked(state, now), playingSince: now, provenAt: now }
    : { ...state, provenAt: now };
  delete heard.unheard;
  return heard;
}

/**
 * A loop pass ended (the player's `loopWrapped`). Nothing to count outside a
 * loop's session: a whole song has no passes (and none is played with a range
 * set, so none should arrive).
 */
export function countRepeat(state: TrackerState): TrackerState {
  return state?.target.kind === 'loop' ? { ...state, repeats: state.repeats + 1 } : state;
}

/**
 * The tracker's phase for a player status. A hidden page is `stopped`
 * whatever the player says: nobody is reading the score, and a phone that
 * suspends the page would otherwise count the hours until it is opened again.
 */
export function trackerPhase(status: PlayerStatus, pageHidden: boolean): TrackerPhase {
  if (pageHidden) return 'stopped';
  if (status === 'playing') return 'sounding';
  return status === 'countingIn' ? 'countingIn' : 'stopped';
}

/**
 * The tracker's phase for a YouTube recording (Unit 21): the video's own
 * `playing`, with the page on show or hidden. On a laptop the app's tab can
 * be in the background while its video plays on, and that is still practice
 * (Shane, 2026-12-05). A phone that locks stops the video (iOS), so its time
 * stops with it. A recording has no count-in; buffering (a stall, or a seek
 * while playing) is its gap, so a stall mid-song neither counts nor splits the
 * session in two (21 QA issue 2).
 */
export function recordingPhase(playing: boolean, buffering: boolean): TrackerPhase {
  if (playing) return 'sounding';
  return buffering ? 'countingIn' : 'stopped';
}

/**
 * The tracker's phase for free practice (Unit 23): the player's own status,
 * with the page on show or hidden. The exercise is often in another window
 * while the click runs, and that is still practice; what keeps a click left
 * running from being recorded for hours is the page's idle stop
 * (freePractice/idleStop.ts), not the page's visibility; and what keeps time
 * the machine slept through from being recorded is that free practice needs
 * proof of sound (`proveSounding`).
 */
export function freePhase(status: PlayerStatus, silent = false): TrackerPhase {
  const phase = trackerPhase(status, false);
  // Only silence across both click and band makes a gap. Raising either volume resumes the session.
  return silent && phase === 'sounding' ? 'countingIn' : phase;
}
