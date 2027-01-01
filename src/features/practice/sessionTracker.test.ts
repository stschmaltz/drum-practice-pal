import { bpmToRatio, ratioToPercent } from '@/features/player/speed';
import { FREE_BPM_MAX, FREE_BPM_MIN, SESSION_MAX_DURATION_SECONDS } from '@/lib/schema';
import {
  countRepeat,
  freePhase,
  freeTarget,
  isFreeSessionRecord,
  isLoopSessionRecord,
  observe,
  playedMsAt,
  proveSounding,
  SESSION_MIN_PLAY_SECONDS,
  SOUND_PROOF_GAP_MS,
  trackerPhase,
  loopTarget,
  recordingPhase,
  recordOnExit,
  recordTarget,
  sameTarget,
  targetKey,
  wholeSongTarget,
  type TrackedRecord,
  type TrackerInput,
  type TrackerPhase,
  type TrackerState,
} from './sessionTracker';

const T0 = Date.parse('2026-11-23T18:00:00.000Z');
const SECOND = 1000;

/** The speed a loop's or a whole song's record was logged at; a free session has a BPM instead. */
const speedOf = (record: TrackedRecord | null) =>
  record === null || isFreeSessionRecord(record) ? undefined : record.speedRatio;

/** A change of the page: `loopId` is short for the loop as the target, as most cases have it. */
type Change = Partial<Omit<TrackerInput, 'now'>> & { loopId?: string | null };

/**
 * Drives the tracker the way the page does: one call per change, at a time
 * given in seconds from T0. Collects every session that ended.
 */
function tracking({ minPlaySeconds }: { minPlaySeconds?: number } = {}) {
  let state: TrackerState = null;
  let nextId = 1;
  const ended: TrackedRecord[] = [];
  const input: Omit<TrackerInput, 'now'> = { target: null, phase: 'stopped', speedRatio: 1 };

  const at = (seconds: number, { loopId, ...change }: Change) => {
    Object.assign(input, change);
    if (loopId !== undefined) input.target = loopId === null ? null : loopTarget(loopId);
    const step = observe(
      state,
      { ...input, now: T0 + seconds * SECOND },
      { newId: () => `session-${nextId++}`, minPlaySeconds },
    );
    state = step.state;
    if (step.ended) ended.push(step.ended);
    return step.ended;
  };
  /** The player proves it sounds (a position from the synth), at a time in seconds from T0. */
  const prove = (seconds: number) => {
    state = proveSounding(state, T0 + seconds * SECOND);
  };
  return {
    at,
    wrap: () => {
      state = countRepeat(state);
    },
    prove,
    /** The click really sounding from `from` to `to`: a proof every `every` seconds, the ends included. */
    sounds: (from: number, to: number, every = 1) => {
      for (let seconds = from; seconds < to; seconds += every) prove(seconds);
      prove(to);
    },
    ended,
    state: () => state,
  };
}

// Free practice's cases (Unit 23), and the proof of sound's, start from these.
const FREE = freeTarget();
const click = (bpm: number, beatsPerBar = 4, beatUnit = 4) => ({ bpm, beatsPerBar, beatUnit });
/** The proof of sound's tolerance, in seconds. */
const GAP = SOUND_PROOF_GAP_MS / SECOND;
/** Free practice starting to sound, as the page feeds it: its time needs proof. */
const playing = (bpm = 120) =>
  ({ target: FREE, phase: 'sounding', click: click(bpm), needsProof: true }) as const;

describe('SESSION_MIN_PLAY_SECONDS', () => {
  it('is the 30 seconds of the plan', () => {
    expect(SESSION_MIN_PLAY_SECONDS).toBe(30);
  });
});

describe('reading the session a routine would leave', () => {
  it('applies the proof cutoff and minimum before rounding without banking the preview', () => {
    const t = tracking({ minPlaySeconds: 4 });
    t.at(0, { ...playing(110), target: freeTarget('doubles') });
    t.sounds(0, 3.9);
    const open = t.state()!;
    expect(recordOnExit(open, T0 + 20 * SECOND, 4)).toBeNull();
    expect(recordOnExit(open, T0 + 4 * SECOND)).toBeNull();
    const preview = recordOnExit(open, T0 + 4 * SECOND, 4);
    expect(preview).toMatchObject({ durationSeconds: 4, lastClick: click(110) });
    expect(open.playedMs).toBe(0);
    expect(t.at(4, { target: null })).toEqual(preview);
  });
});

describe('a minute of practice', () => {
  it('is one session with the start, the play time, the speed and the passes', () => {
    const t = tracking();
    t.at(0, { loopId: 'loop-a', phase: 'sounding', speedRatio: 0.85 });
    for (let pass = 0; pass < 7; pass++) t.wrap();

    const session = t.at(60, { phase: 'stopped' });

    expect(session).toEqual({
      id: 'session-1',
      loopId: 'loop-a',
      startedAt: '2026-11-23T18:00:00.000Z',
      durationSeconds: 60,
      speedRatio: 0.85,
      repeats: 7,
    });
    expect(t.ended).toHaveLength(1);
    expect(t.state()).toBeNull();
  });

  it('logs nothing more when the stop is reported again', () => {
    const t = tracking();
    t.at(0, { loopId: 'loop-a', phase: 'sounding' });
    t.at(60, { phase: 'stopped' });

    t.at(61, { phase: 'stopped' });
    t.at(62, { speedRatio: 0.5 });

    expect(t.ended).toHaveLength(1);
  });
});

describe('the 30-second minimum', () => {
  it.each([
    [29.999, false],
    [30, true],
    [30.001, true],
  ])('a stop after %s s of play logs: %s', (seconds, logs) => {
    const t = tracking();
    t.at(0, { loopId: 'loop-a', phase: 'sounding' });

    t.at(seconds, { phase: 'stopped' });

    expect(t.ended).toHaveLength(logs ? 1 : 0);
  });

  it('keeps a short stretch and adds the next to it, pauses left out', () => {
    const t = tracking();
    t.at(0, { loopId: 'loop-a', phase: 'sounding' });
    t.at(20, { phase: 'stopped' });
    expect(t.ended).toHaveLength(0);

    // A five-minute break, then 15 more seconds.
    t.at(320, { phase: 'sounding' });
    const session = t.at(335, { phase: 'stopped' });

    expect(session).toMatchObject({
      id: 'session-1',
      startedAt: '2026-11-23T18:00:00.000Z',
      durationSeconds: 35,
    });
  });

  it('starts a new session, with a new id, after one was logged', () => {
    const t = tracking();
    t.at(0, { loopId: 'loop-a', phase: 'sounding' });
    t.at(40, { phase: 'stopped' });

    t.at(100, { phase: 'sounding' });
    t.wrap();
    const second = t.at(145, { phase: 'stopped' });

    expect(t.ended.map((session) => session.id)).toEqual(['session-1', 'session-2']);
    expect(second).toMatchObject({
      startedAt: '2026-11-23T18:01:40.000Z',
      durationSeconds: 45,
      repeats: 1,
    });
  });

  it('adds up many short goes, and logs at the stop that takes it past the minimum', () => {
    const t = tracking();
    t.at(0, { loopId: 'loop-a', phase: 'sounding' });
    // Ten goes of 3 s, a 7 s rest after each, one pass in every go.
    for (let go = 0; go < 10; go++) {
      const start = go * 10;
      t.at(start, { phase: 'sounding' });
      t.wrap();
      t.at(start + 3, { phase: 'stopped' });
      expect(t.ended).toHaveLength(go < 9 ? 0 : 1);
    }

    expect(t.ended[0]).toEqual({
      id: 'session-1',
      loopId: 'loop-a',
      startedAt: '2026-11-23T18:00:00.000Z',
      durationSeconds: 30,
      speedRatio: 1,
      repeats: 10,
    });
  });

  it.each([
    [29.999, false],
    [30, true],
  ])('leaving the loop after %s s of play logs: %s', (seconds, logs) => {
    const toAnotherLoop = tracking();
    toAnotherLoop.at(0, { loopId: 'loop-a', phase: 'sounding' });
    toAnotherLoop.at(seconds, { loopId: 'loop-b' });
    expect(toAnotherLoop.ended).toHaveLength(logs ? 1 : 0);

    const toTheWholeSong = tracking();
    toTheWholeSong.at(0, { loopId: 'loop-a', phase: 'sounding' });
    toTheWholeSong.at(seconds, { loopId: null });
    expect(toTheWholeSong.ended).toHaveLength(logs ? 1 : 0);
  });

  it('a session dropped for being short takes its passes with it', () => {
    const t = tracking();
    t.at(0, { loopId: 'loop-a', phase: 'sounding' });
    t.wrap();
    t.wrap();
    t.at(20, { loopId: null });

    t.at(30, { loopId: 'loop-a' });
    t.wrap();

    expect(t.at(70, { phase: 'stopped' })).toMatchObject({ durationSeconds: 40, repeats: 1 });
  });

  it('can be tuned', () => {
    const t = tracking({ minPlaySeconds: 3 });
    t.at(0, { loopId: 'loop-a', phase: 'sounding' });

    expect(t.at(3, { phase: 'stopped' })).toMatchObject({ durationSeconds: 3 });
  });
});

describe('what counts as play time', () => {
  it('nothing in jam mode, however long it plays', () => {
    const t = tracking();
    t.at(0, { loopId: null, phase: 'sounding' });
    t.at(600, { phase: 'stopped' });

    expect(t.ended).toHaveLength(0);
    expect(t.state()).toBeNull();
  });

  it('not the count-in before the start', () => {
    const t = tracking();
    t.at(0, { loopId: 'loop-a', phase: 'countingIn' });
    expect(t.state()).toBeNull();

    t.at(4, { phase: 'sounding' });
    const session = t.at(44, { phase: 'stopped' });

    expect(session).toMatchObject({ startedAt: '2026-11-23T18:00:04.000Z', durationSeconds: 40 });
  });

  it('not the count-in before every repeat, which does not end the session either', () => {
    const t = tracking();
    t.at(0, { loopId: 'loop-a', phase: 'sounding' });
    // Four passes of 10 s, each followed by a 2 s count-in.
    for (let pass = 0; pass < 4; pass++) {
      const passEnd = pass * 12 + 10;
      t.wrap();
      t.at(passEnd, { phase: 'countingIn' });
      t.at(passEnd + 2, { phase: 'sounding' });
    }
    expect(t.ended).toHaveLength(0);

    const session = t.at(50, { phase: 'stopped' });

    expect(session).toMatchObject({ durationSeconds: 42, repeats: 4 });
    expect(t.ended).toHaveLength(1);
  });

  it('a count-in called off after enough play logs at the stop, not at the count-in', () => {
    const t = tracking();
    t.at(0, { loopId: 'loop-a', phase: 'sounding' });
    expect(t.at(35, { phase: 'countingIn' })).toBeNull();

    expect(t.at(36, { phase: 'stopped' })).toMatchObject({ durationSeconds: 35 });
  });

  it('not time before the clock was set back mid-stretch', () => {
    const t = tracking();
    t.at(100, { loopId: 'loop-a', phase: 'sounding' });

    t.at(40, { phase: 'stopped' });

    expect(t.ended).toHaveLength(0);
    expect(t.state()).toMatchObject({ playedMs: 0, playingSince: null });
  });

  it('never more than the database takes, when the clock jumps ahead', () => {
    const t = tracking();
    t.at(0, { loopId: 'loop-a', phase: 'sounding' });

    const session = t.at(3 * SESSION_MAX_DURATION_SECONDS, { phase: 'stopped' });

    expect(session?.durationSeconds).toBe(SESSION_MAX_DURATION_SECONDS);
  });

  it('rounds to whole seconds', () => {
    const t = tracking();
    t.at(0, { loopId: 'loop-a', phase: 'sounding' });

    expect(t.at(45.6, { phase: 'stopped' })?.durationSeconds).toBe(46);
  });
});

describe('the speed of a session', () => {
  it('is the speed most of it was played at, not the one it ended on (Unit 17)', () => {
    const t = tracking();
    t.at(0, { loopId: 'loop-a', phase: 'sounding', speedRatio: 0.8 });
    // Ten minutes at 80%, then a minute's try at full speed.
    t.at(600, { speedRatio: 1 });

    expect(t.at(660, { phase: 'stopped' })).toMatchObject({
      durationSeconds: 660,
      speedRatio: 0.8,
    });
    expect(t.ended).toHaveLength(1);
  });

  it('adds up a speed gone back to, across pauses and count-ins', () => {
    const t = tracking();
    t.at(0, { loopId: 'loop-a', phase: 'sounding', speedRatio: 0.7 });
    t.at(10, { speedRatio: 0.9 });
    t.at(25, { phase: 'stopped' });
    t.at(30, { speedRatio: 0.7 });
    t.at(31, { phase: 'countingIn' });
    t.at(33, { phase: 'sounding' });

    // 70% for 10 + 10 seconds, 90% for 15, though 90% had the longest single stretch.
    expect(t.at(43, { phase: 'stopped' })).toMatchObject({ durationSeconds: 35, speedRatio: 0.7 });
  });

  it('on a tie is the speed played later', () => {
    const t = tracking();
    t.at(0, { loopId: 'loop-a', phase: 'sounding', speedRatio: 0.7 });
    t.at(20, { speedRatio: 0.75 });

    expect(speedOf(t.at(40, { phase: 'stopped' }))).toBe(0.75);
  });

  it('on a tie with a speed gone back to is that speed, the one played last', () => {
    const t = tracking();
    t.at(0, { loopId: 'loop-a', phase: 'sounding', speedRatio: 0.7 });
    t.at(10, { speedRatio: 0.75 });
    t.at(30, { speedRatio: 0.7 });

    expect(speedOf(t.at(40, { phase: 'stopped' }))).toBe(0.7);
  });

  it('counts two ratios that show as one percent as one speed, logged as the later ratio', () => {
    const t = tracking();
    t.at(0, { loopId: 'loop-a', phase: 'sounding', speedRatio: 0.708333 });
    t.at(20, { speedRatio: 0.9 });
    t.at(50, { speedRatio: 0.71 });

    // "71%" for 20 + 20 seconds against 30 at 90%.
    expect(speedOf(t.at(70, { phase: 'stopped' }))).toBe(0.71);
  });

  it('a change of speed neither ends the session nor starts its stretch again', () => {
    const t = tracking();
    t.at(0, { loopId: 'loop-a', phase: 'sounding', speedRatio: 0.7 });
    t.wrap();
    expect(t.at(35, { speedRatio: 0.75 })).toBeNull();
    expect(playedMsAt(t.state()!, T0 + 40 * SECOND)).toBe(40 * SECOND);

    expect(t.at(50, { phase: 'stopped' })).toMatchObject({
      startedAt: '2026-11-23T18:00:00.000Z',
      durationSeconds: 50,
      repeats: 1,
    });
  });

  it('is the exact ratio, never the whole percent it shows as', () => {
    const t = tracking();
    t.at(0, { loopId: 'loop-a', phase: 'sounding', speedRatio: 0.855556 });

    expect(speedOf(t.at(31, { loopId: 'loop-b', speedRatio: 0.5 }))).toBe(0.855556);
  });

  it('a speed set while paused counts from the next stretch, for the time played at it', () => {
    const t = tracking();
    t.at(0, { loopId: 'loop-a', phase: 'sounding', speedRatio: 0.7 });
    t.at(10, { phase: 'stopped' });
    t.at(11, { speedRatio: 0.9 });
    t.at(12, { phase: 'sounding' });

    expect(t.at(40, { phase: 'stopped' })).toMatchObject({ durationSeconds: 38, speedRatio: 0.9 });
  });

  it('a speed set in the same step as the stop was never played, so it is not the speed', () => {
    const t = tracking();
    t.at(0, { loopId: 'loop-a', phase: 'sounding', speedRatio: 0.7 });

    expect(speedOf(t.at(40, { phase: 'stopped', speedRatio: 1 }))).toBe(0.7);
  });

  it('a speed only passed through while paused or counting in is never the speed', () => {
    const t = tracking();
    t.at(0, { loopId: 'loop-a', phase: 'sounding', speedRatio: 0.7 });
    t.at(20, { phase: 'stopped' });
    t.at(21, { speedRatio: 1.5 });
    t.at(22, { speedRatio: 0.8 });
    t.at(23, { phase: 'countingIn' });
    t.at(24, { speedRatio: 0.7 });
    t.at(25, { phase: 'sounding' });

    expect(t.at(40, { phase: 'stopped' })).toMatchObject({ durationSeconds: 35, speedRatio: 0.7 });
  });

  it('leaving the loop mid-stretch counts the stretch at the speed it was played at', () => {
    const t = tracking();
    t.at(0, { loopId: 'loop-a', phase: 'sounding', speedRatio: 0.6 });
    t.at(10, { speedRatio: 0.8 });

    expect(t.at(50, { loopId: null })).toMatchObject({ durationSeconds: 50, speedRatio: 0.8 });
  });

  it('a clock set back mid-stretch takes no time from the speed played before it', () => {
    const t = tracking();
    t.at(0, { loopId: 'loop-a', phase: 'sounding', speedRatio: 0.7 });
    t.at(40, { speedRatio: 0.9 });
    t.at(20, { speedRatio: 1 });

    expect(t.at(30, { phase: 'stopped' })).toMatchObject({ durationSeconds: 50, speedRatio: 0.7 });
  });

  // Unit 20, batch 5 Copilot review: a stretch of no time is no play at its speed.
  it('a speed gone back to in the same instant as the stop was not played again, so a tie stays with the other', () => {
    const t = tracking();
    t.at(0, { loopId: 'loop-a', phase: 'sounding', speedRatio: 0.7 });
    t.at(20, { speedRatio: 0.8 });
    t.at(40, { speedRatio: 0.7 });

    expect(t.at(40, { phase: 'stopped' })).toMatchObject({ durationSeconds: 40, speedRatio: 0.8 });
  });

  it('a ratio of the same percent set in the same instant as the stop does not replace the ratio played', () => {
    const t = tracking();
    t.at(0, { loopId: 'loop-a', phase: 'sounding', speedRatio: 0.708333 });
    t.at(40, { speedRatio: 0.71 });

    expect(speedOf(t.at(40, { phase: 'stopped' }))).toBe(0.708333);
  });

  it('a stretch the clock was set back under is no play at its speed either', () => {
    const t = tracking();
    t.at(0, { loopId: 'loop-a', phase: 'sounding', speedRatio: 0.7 });
    t.at(20, { speedRatio: 0.8 });
    t.at(40, { speedRatio: 0.7 });

    expect(t.at(30, { phase: 'stopped' })).toMatchObject({ durationSeconds: 40, speedRatio: 0.8 });
  });

  it('a first stretch of no time leaves the session open, with the time that follows at its own speed', () => {
    const t = tracking();
    t.at(0, { loopId: 'loop-a', phase: 'sounding', speedRatio: 0.9 });
    t.at(0, { speedRatio: 0.7 });

    expect(t.state()).toMatchObject({
      id: 'session-1',
      playedMs: 0,
      speedTimes: [],
      playingSince: T0,
    });
    expect(t.at(40, { phase: 'stopped' })).toMatchObject({
      id: 'session-1',
      durationSeconds: 40,
      speedRatio: 0.7,
    });
  });

  it('a session of no time at all, where the minimum allows one, is logged at the speed it was set to', () => {
    const t = tracking({ minPlaySeconds: 0 });
    t.at(0, { loopId: 'loop-a', phase: 'sounding', speedRatio: 0.85 });

    expect(t.at(0, { phase: 'stopped' })).toMatchObject({ durationSeconds: 0, speedRatio: 0.85 });
  });
});

// Unit 20, batch 5 Test: the windows a speed can change in, one row each.
describe('the speed of a session, window by window', () => {
  const totalOf = (state: TrackerState) =>
    (state?.speedTimes ?? []).reduce((total, time) => total + time.playedMs, 0);

  it('through many changes it is still the speed with the most time, and no time is lost or counted twice', () => {
    const t = tracking();
    // Seconds played at each speed in turn: 60% has 9 + 9 + 9, 70% has 8 + 8 + 8, the rest a few each.
    const stretches: [number, number][] = [
      [0.6, 9],
      [0.7, 8],
      [0.8, 3],
      [0.6, 9],
      [0.9, 5],
      [0.7, 8],
      [1, 2],
      [0.6, 9],
      [0.7, 8],
      [1.25, 4],
    ];
    let clock = 0;
    t.at(0, { loopId: 'loop-a', phase: 'sounding', speedRatio: 0.6 });
    for (const [speedRatio, seconds] of stretches) {
      t.at(clock, { speedRatio });
      // What is banked is always everything played before this stretch.
      expect(totalOf(t.state())).toBe(t.state()!.playedMs);
      expect(playedMsAt(t.state()!, T0 + clock * SECOND)).toBe(clock * SECOND);
      clock += seconds;
    }

    expect(t.at(clock, { phase: 'stopped' })).toMatchObject({
      durationSeconds: 65,
      speedRatio: 0.6,
    });
    expect(t.ended).toHaveLength(1);
  });

  it('keeps one entry per speed shown, however often it is gone back to', () => {
    const t = tracking();
    t.at(0, { loopId: 'loop-a', phase: 'sounding', speedRatio: 0.7 });
    for (let second = 1; second <= 20; second++) {
      t.at(second, { speedRatio: second % 2 === 0 ? 0.7 : 0.75 });
    }

    // The stretch banked last (19 to 20 s, at 75%) is the last entry.
    expect(t.state()!.speedTimes).toEqual([
      { speedRatio: 0.7, playedMs: 10 * SECOND },
      { speedRatio: 0.75, playedMs: 10 * SECOND },
    ]);
  });

  it('a speed set during a count-in counts from the downbeat, for the time played at it', () => {
    const t = tracking();
    t.at(0, { loopId: 'loop-a', phase: 'countingIn', speedRatio: 0.7 });
    t.at(1, { speedRatio: 0.9 });
    t.at(2, { phase: 'sounding' });

    expect(t.at(34, { phase: 'stopped' })).toMatchObject({
      startedAt: '2026-11-23T18:00:02.000Z',
      durationSeconds: 32,
      speedRatio: 0.9,
    });
  });

  it('a speed set during the count-in before a repeat takes none of the pass before it', () => {
    const t = tracking();
    t.at(0, { loopId: 'loop-a', phase: 'sounding', speedRatio: 0.7 });
    t.at(20, { phase: 'countingIn' });
    t.at(21, { speedRatio: 1 });
    t.at(22, { phase: 'sounding' });

    // 20 s at 70%, then 15 at 100%: the two seconds of clicks are nobody's.
    expect(t.at(37, { phase: 'stopped' })).toMatchObject({ durationSeconds: 35, speedRatio: 0.7 });
  });

  it('a speed that arrives with the count-in is not what the pass before it was played at', () => {
    const t = tracking();
    t.at(0, { loopId: 'loop-a', phase: 'sounding', speedRatio: 0.7 });
    t.at(20, { phase: 'countingIn', speedRatio: 1 });
    t.at(22, { phase: 'sounding' });

    expect(t.at(37, { phase: 'stopped' })).toMatchObject({ durationSeconds: 35, speedRatio: 0.7 });
  });

  it('a session still under the minimum carries each go at its own speed across the pauses', () => {
    const t = tracking();
    // Three goes of 12 seconds, the speed changed in each pause: 60%, 75%, back to 60%.
    t.at(0, { loopId: 'loop-a', phase: 'sounding', speedRatio: 0.6 });
    expect(t.at(12, { phase: 'stopped' })).toBeNull();
    t.at(60, { speedRatio: 0.75 });
    t.at(61, { phase: 'sounding' });
    expect(t.at(73, { phase: 'stopped' })).toBeNull();
    t.at(120, { speedRatio: 0.6 });
    t.at(121, { phase: 'sounding' });

    expect(t.at(133, { phase: 'stopped' })).toEqual({
      id: 'session-1',
      loopId: 'loop-a',
      startedAt: '2026-11-23T18:00:00.000Z',
      durationSeconds: 36,
      speedRatio: 0.6,
      repeats: 0,
    });
  });

  it('a session still under the minimum that ends on a try at full speed is logged at the speed it mostly had', () => {
    const t = tracking();
    t.at(0, { loopId: 'loop-a', phase: 'sounding', speedRatio: 0.6 });
    t.at(25, { phase: 'stopped' });
    t.at(26, { speedRatio: 1 });
    t.at(27, { phase: 'sounding' });

    expect(t.at(33, { phase: 'stopped' })).toMatchObject({ durationSeconds: 31, speedRatio: 0.6 });
  });

  it("a typed BPM's exact ratio is what is logged when most of the time was at it, whatever came after", () => {
    const t = tracking();
    // 85 BPM typed at 120 is 0.708333; then a round nudge to 75% and a try at 100%.
    t.at(0, { loopId: 'loop-a', phase: 'sounding', speedRatio: 0.708333 });
    t.at(40, { speedRatio: 0.75 });
    t.at(55, { speedRatio: 1 });

    expect(speedOf(t.at(60, { phase: 'stopped' }))).toBe(0.708333);
  });

  it('a session logged leaves none of its speeds to the next one', () => {
    const t = tracking();
    t.at(0, { loopId: 'loop-a', phase: 'sounding', speedRatio: 0.6 });
    t.at(300, { phase: 'stopped' });
    t.at(301, { speedRatio: 0.9 });
    t.at(302, { phase: 'sounding' });

    // Five minutes at 60% were the last session's: this one is 31 seconds at 90%.
    expect(t.at(333, { phase: 'stopped' })).toMatchObject({
      id: 'session-2',
      durationSeconds: 31,
      speedRatio: 0.9,
    });
  });

  it('another loop starts with none of the time of the loop left, at any speed', () => {
    const t = tracking();
    t.at(0, { loopId: 'loop-a', phase: 'sounding', speedRatio: 0.6 });
    t.at(300, { loopId: 'loop-b', speedRatio: 0.6 });
    expect(t.state()).toMatchObject({ target: loopTarget('loop-b'), playedMs: 0, speedTimes: [] });
    t.at(310, { speedRatio: 0.9 });

    // On loop B: 10 s at 60%, 25 at 90%. Loop A's five minutes at 60% don't count here.
    expect(t.at(335, { phase: 'stopped' })).toMatchObject({
      loopId: 'loop-b',
      durationSeconds: 35,
      speedRatio: 0.9,
    });
  });

  it('a session dropped for being short takes its speeds with it', () => {
    const t = tracking();
    t.at(0, { loopId: 'loop-a', phase: 'sounding', speedRatio: 0.6 });
    t.at(20, { loopId: null });
    expect(t.ended).toHaveLength(0);
    t.at(30, { loopId: 'loop-a', speedRatio: 0.9 });
    t.at(46, { speedRatio: 0.6 });

    // 16 s at 90%, 15 at 60%: the 20 dropped at 60% would have made it a session at 60%.
    expect(t.at(61, { phase: 'stopped' })).toMatchObject({ durationSeconds: 31, speedRatio: 0.9 });
  });

  it('the hidden page ends the stretch at the speed it was played at, like any stop', () => {
    const t = tracking();
    t.at(0, { loopId: 'loop-a', phase: 'sounding', speedRatio: 0.8 });
    t.at(600, { speedRatio: 1 });

    // trackerPhase gives "stopped" for a hidden page, while the player is still "playing".
    expect(t.at(660, { phase: trackerPhase('playing', true) })).toMatchObject({
      durationSeconds: 660,
      speedRatio: 0.8,
    });
  });

  it('a speed reported again unchanged while sounding moves nothing', () => {
    const t = tracking();
    t.at(0, { loopId: 'loop-a', phase: 'sounding', speedRatio: 0.7 });
    const before = t.state();
    t.at(10, { speedRatio: 0.7 });

    expect(t.state()).toBe(before);
  });
});

describe('leaving the loop', () => {
  it('for another loop logs the first at its own speed and opens the second', () => {
    const t = tracking();
    t.at(0, { loopId: 'loop-a', phase: 'sounding', speedRatio: 0.6 });
    t.wrap();

    // "Play loop" on B: the loop and B's saved speed change in the same step.
    const first = t.at(45, { loopId: 'loop-b', speedRatio: 1.1 });

    expect(first).toEqual({
      id: 'session-1',
      loopId: 'loop-a',
      startedAt: '2026-11-23T18:00:00.000Z',
      durationSeconds: 45,
      speedRatio: 0.6,
      repeats: 1,
    });
    expect(t.state()).toMatchObject({
      id: 'session-2',
      target: loopTarget('loop-b'),
      startedAt: T0 + 45 * SECOND,
      repeats: 0,
      speedRatio: 1.1,
    });

    expect(t.at(80, { phase: 'stopped' })).toMatchObject({
      loopId: 'loop-b',
      durationSeconds: 35,
      speedRatio: 1.1,
    });
  });

  it('back to the whole song logs it while playback carries on', () => {
    const t = tracking();
    t.at(0, { loopId: 'loop-a', phase: 'sounding' });

    expect(t.at(31, { loopId: null })).toMatchObject({ loopId: 'loop-a', durationSeconds: 31 });
    expect(t.state()).toBeNull();
  });

  it('drops a session that is still too short', () => {
    const t = tracking();
    t.at(0, { loopId: 'loop-a', phase: 'sounding' });

    expect(t.at(20, { loopId: null })).toBeNull();
    expect(t.state()).toBeNull();
    // Coming back starts from nothing.
    t.at(30, { loopId: 'loop-a' });
    expect(t.at(45, { phase: 'stopped' })).toBeNull();
  });

  it('while paused or counting in logs the time already banked, if that is enough', () => {
    const short = tracking();
    short.at(0, { loopId: 'loop-a', phase: 'sounding' });
    short.at(25, { phase: 'stopped' });
    short.at(30, { phase: 'sounding' });
    short.at(32, { phase: 'countingIn' });
    // 27 seconds banked, however long the pause before leaving.
    expect(short.at(500, { loopId: null })).toBeNull();

    const enough = tracking();
    enough.at(0, { loopId: 'loop-a', phase: 'sounding' });
    enough.at(35, { phase: 'countingIn' });
    expect(enough.at(500, { loopId: 'loop-b' })).toMatchObject({
      loopId: 'loop-a',
      durationSeconds: 35,
    });
  });

  it('opens nothing for a loop that is not sounding', () => {
    const t = tracking();
    t.at(0, { loopId: 'loop-a', phase: 'stopped' });
    t.at(5, { loopId: 'loop-b', phase: 'countingIn' });

    expect(t.state()).toBeNull();
  });
});

describe('countRepeat', () => {
  it('counts nothing outside a session', () => {
    expect(countRepeat(null)).toBeNull();
  });

  it('counts a pass that ends as its count-in begins', () => {
    const t = tracking();
    t.at(0, { loopId: 'loop-a', phase: 'sounding' });
    t.at(10, { phase: 'countingIn' });
    t.wrap();

    expect(t.state()).toMatchObject({ repeats: 1 });
  });
});

describe('playedMsAt', () => {
  it('adds the stretch still sounding to what is banked', () => {
    const t = tracking();
    t.at(0, { loopId: 'loop-a', phase: 'sounding' });
    t.at(10, { phase: 'stopped' });
    t.at(20, { phase: 'sounding' });
    const state = t.state();
    if (!state) throw new Error('expected an open session');

    expect(playedMsAt(state, T0 + 25 * SECOND)).toBe(15 * SECOND);
  });
});

describe('trackerPhase', () => {
  it.each<[Parameters<typeof trackerPhase>[0], boolean, TrackerPhase]>([
    ['playing', false, 'sounding'],
    ['countingIn', false, 'countingIn'],
    ['ready', false, 'stopped'],
    ['loading', false, 'stopped'],
    ['error', false, 'stopped'],
    ['playing', true, 'stopped'],
    ['countingIn', true, 'stopped'],
    ['ready', true, 'stopped'],
  ])('%s with the page hidden=%s is %s', (status, hidden, phase) => {
    expect(trackerPhase(status, hidden)).toBe(phase);
  });
});

describe('recordingPhase (Unit 21)', () => {
  it('is the video’s own playing, with no count-in and no say for the page', () => {
    expect(recordingPhase(true, false)).toBe('sounding');
    expect(recordingPhase(false, false)).toBe('stopped');
  });

  it('buffering is a gap, like a count-in: neither time nor a stop (21 Review)', () => {
    expect(recordingPhase(false, true)).toBe('countingIn');
    const t = tracking();
    t.at(0, { target: wholeSongTarget('song-1', 'original'), phase: recordingPhase(true, false) });
    expect(t.at(40, { phase: recordingPhase(false, true) })).toBeNull();
    t.at(45, { phase: recordingPhase(true, false) });
    expect(t.at(65, { phase: recordingPhase(false, false) })).toMatchObject({
      source: 'original',
      durationSeconds: 60,
    });
  });
});

describe('the whole song (Unit 21)', () => {
  const WHOLE_SONG = wholeSongTarget('song-1', 'tab');
  const ORIGINAL = wholeSongTarget('song-1', 'original');
  const DRUMLESS = wholeSongTarget('song-1', 'drumless');

  it('a minute of the tab with no loop set is one tab session of the song, with no passes', () => {
    const t = tracking();
    t.at(0, { target: WHOLE_SONG, phase: 'sounding', speedRatio: 0.9 });
    t.wrap();

    expect(t.at(60, { phase: 'stopped' })).toEqual({
      kind: 'song',
      id: 'session-1',
      songId: 'song-1',
      source: 'tab',
      startedAt: '2026-11-23T18:00:00.000Z',
      durationSeconds: 60,
      speedRatio: 0.9,
    });
  });

  it('a 20-second go logs nothing until it is added to', () => {
    const t = tracking();
    t.at(0, { target: WHOLE_SONG, phase: 'sounding' });
    expect(t.at(20, { phase: 'stopped' })).toBeNull();
    t.at(100, { phase: 'sounding' });
    expect(t.at(115, { phase: 'stopped' })).toMatchObject({ kind: 'song', durationSeconds: 35 });
  });

  it('a count-in adds no time', () => {
    const t = tracking();
    t.at(0, { target: WHOLE_SONG, phase: 'countingIn' });
    t.at(4, { phase: 'sounding' });
    expect(t.at(64, { phase: 'stopped' })).toMatchObject({ durationSeconds: 60 });
  });

  it('a loop then the whole song then the loop: each logged under its own kind', () => {
    const t = tracking();
    t.at(0, { loopId: 'loop-a', phase: 'sounding', speedRatio: 0.7 });
    // Exit loop mid-play: the whole song plays on from there.
    const loop = t.at(600, { target: WHOLE_SONG, speedRatio: 1 });
    const whole = t.at(720, { loopId: 'loop-a', speedRatio: 0.7 });
    t.at(780, { phase: 'stopped' });

    expect(loop).toMatchObject({ loopId: 'loop-a', durationSeconds: 600, speedRatio: 0.7 });
    expect(whole).toMatchObject({
      kind: 'song',
      source: 'tab',
      durationSeconds: 120,
      speedRatio: 1,
    });
    expect(t.ended).toHaveLength(3);
    expect(t.ended[2]).toMatchObject({ loopId: 'loop-a', durationSeconds: 60 });
  });

  it('a switch of source ends one session and opens the next', () => {
    const t = tracking();
    t.at(0, { target: ORIGINAL, phase: 'sounding' });
    const original = t.at(300, { target: DRUMLESS });
    t.at(400, { phase: 'stopped' });

    expect(original).toMatchObject({ source: 'original', durationSeconds: 300 });
    expect(t.ended[1]).toMatchObject({ source: 'drumless', durationSeconds: 100 });
  });

  it('a switch of source drops a stretch too short to log', () => {
    const t = tracking();
    t.at(0, { target: ORIGINAL, phase: 'sounding' });
    expect(t.at(10, { target: WHOLE_SONG, phase: 'stopped' })).toBeNull();
    expect(t.state()).toBeNull();
  });

  it('two songs on the same source are two things practised', () => {
    const t = tracking();
    t.at(0, { target: WHOLE_SONG, phase: 'sounding' });
    const first = t.at(60, { target: wholeSongTarget('song-2', 'tab') });
    expect(first).toMatchObject({ songId: 'song-1', durationSeconds: 60 });
    expect(t.state()).toMatchObject({ target: wholeSongTarget('song-2', 'tab') });
  });

  it("a video's rate is its speed, the one most of it was played at", () => {
    const t = tracking();
    t.at(0, { target: ORIGINAL, phase: recordingPhase(true, false), speedRatio: 0.75 });
    t.at(200, { speedRatio: 1 });
    expect(t.at(260, { phase: recordingPhase(false, false) })).toMatchObject({ speedRatio: 0.75 });
  });

  it('countRepeat counts nothing on a whole song', () => {
    const t = tracking();
    t.at(0, { target: WHOLE_SONG, phase: 'sounding' });
    t.wrap();
    expect(t.state()).toMatchObject({ repeats: 0 });
  });
});

describe('targets', () => {
  it('are the same exactly when their key is', () => {
    expect(sameTarget(loopTarget('a'), loopTarget('a'))).toBe(true);
    expect(sameTarget(loopTarget('a'), loopTarget('b'))).toBe(false);
    expect(sameTarget(wholeSongTarget('s', 'tab'), wholeSongTarget('s', 'tab'))).toBe(true);
    expect(sameTarget(wholeSongTarget('s', 'tab'), wholeSongTarget('s', 'original'))).toBe(false);
    expect(sameTarget(loopTarget('s'), wholeSongTarget('s', 'tab'))).toBe(false);
    expect(sameTarget(null, null)).toBe(true);
    expect(sameTarget(null, loopTarget('a'))).toBe(false);
    expect(targetKey(wholeSongTarget('s', 'drumless'))).toBe('song:s:drumless');
  });

  it('free practice on a drill is that drill’s own target, apart from the metronome alone (Unit 33)', () => {
    expect(sameTarget(freeTarget(null, 'flam-tap'), freeTarget(null, 'flam-tap'))).toBe(true);
    expect(sameTarget(freeTarget(null, 'flam-tap'), freeTarget(null, 'flam-accent'))).toBe(false);
    expect(sameTarget(freeTarget(null, 'flam-tap'), freeTarget())).toBe(false);
    expect(sameTarget(freeTarget(null, null), freeTarget())).toBe(true);
    expect(targetKey(freeTarget())).toBe('free');
    expect(targetKey(freeTarget(null, 'flam-tap'))).toBe('free:drill:flam-tap');
    // A practice whose id happened to be a drill's key is still another thing.
    expect(sameTarget(freeTarget('flam-tap'), freeTarget(null, 'flam-tap'))).toBe(false);
  });

  it('a record says what it was practice of', () => {
    expect(
      recordTarget({
        id: 'x',
        loopId: 'a',
        startedAt: '',
        durationSeconds: 1,
        speedRatio: 1,
        repeats: 0,
      }),
    ).toEqual(loopTarget('a'));
  });
});

describe('free practice (Unit 23)', () => {
  it('a minute to the click is one free session, at its BPM and meter', () => {
    const t = tracking();
    t.at(0, { target: FREE, phase: 'sounding', click: click(96, 3, 4) });

    expect(t.at(60, { phase: 'stopped' })).toEqual({
      kind: 'free',
      id: 'session-1',
      startedAt: new Date(T0).toISOString(),
      durationSeconds: 60,
      bpm: 96,
      beatsPerBar: 3,
      beatUnit: 4,
    });
    expect(t.state()).toBeNull();
  });

  it('20 seconds logs nothing until it is added to', () => {
    const t = tracking();
    t.at(0, { target: FREE, phase: 'sounding', click: click(120) });
    expect(t.at(20, { phase: 'stopped' })).toBeNull();
    t.at(100, { phase: 'sounding' });

    expect(t.at(115, { phase: 'stopped' })).toMatchObject({ kind: 'free', durationSeconds: 35 });
  });

  it('is logged at the BPM most of it was played at, not the one it ended on', () => {
    const t = tracking();
    t.at(0, { target: FREE, phase: 'sounding', click: click(100) });
    t.at(480, { click: click(130) });

    expect(t.at(540, { phase: 'stopped' })).toMatchObject({ durationSeconds: 540, bpm: 100 });
  });

  it('on a tie is the BPM played later', () => {
    const t = tracking();
    t.at(0, { target: FREE, phase: 'sounding', click: click(100) });
    t.at(20, { click: click(110) });

    expect(t.at(40, { phase: 'stopped' })).toMatchObject({ bpm: 110 });
  });

  it('tells BPMs a step apart from each other, though both are one percent of the click score', () => {
    const t = tracking();
    // 122 and 123 BPM of 120 are 101.67% and 102.5%, which the app shows as "102%" both
    // (1.025 * 100 is 102.49999999999999 in floating point).
    expect(ratioToPercent(1.016667)).toBe(ratioToPercent(1.025));
    t.at(0, { target: FREE, phase: 'sounding', click: click(122), speedRatio: 1.016667 });
    t.at(25, { click: click(123), speedRatio: 1.025 });
    t.at(45, { click: click(90), speedRatio: 0.75 });

    // 25 s at 122, 20 at 123, 22 at 90: as one speed 122 and 123 would have won with 123.
    expect(t.at(67, { phase: 'stopped' })).toMatchObject({ durationSeconds: 67, bpm: 122 });
  });

  it('banks time per whole BPM, never per percent shown: 60 s at 105 then 10 s at 106 is 105', () => {
    const t = tracking();
    // Of the click score's 120, 105 and 106 BPM are 87.5% and 88.33%: both "88%". Banked
    // by percent, the 70 seconds would be one speed, logged as the BPM played last (Copilot
    // on the plan). The BPM logged is the whole BPM that was set, never one worked back.
    t.at(0, { target: FREE, phase: 'sounding', click: click(105), speedRatio: 0.875 });
    t.at(60, { click: click(106), speedRatio: 0.883333 });

    expect(t.at(70, { phase: 'stopped' })).toMatchObject({ durationSeconds: 70, bpm: 105 });
  });

  it('two BPMs that share a percent, tied: the later one', () => {
    const t = tracking();
    t.at(0, { target: FREE, phase: 'sounding', click: click(105), speedRatio: 0.875 });
    t.at(20, { click: click(106), speedRatio: 0.883333 });

    expect(t.at(40, { phase: 'stopped' })).toMatchObject({ bpm: 106 });
  });

  it('is logged in the meter most of it was played in, with the BPM played in it', () => {
    const t = tracking();
    t.at(0, { target: FREE, phase: 'sounding', click: click(120, 4, 4) });
    t.at(10, { click: click(120, 6, 8) });

    expect(t.at(50, { phase: 'stopped' })).toMatchObject({
      durationSeconds: 50,
      bpm: 120,
      beatsPerBar: 6,
      beatUnit: 8,
    });
  });

  it('a change of BPM or meter neither ends the session nor starts its time again', () => {
    const t = tracking();
    t.at(0, { target: FREE, phase: 'sounding', click: click(120) });
    expect(t.at(10, { click: click(125) })).toBeNull();
    expect(t.at(20, { click: click(125, 3, 4) })).toBeNull();

    expect(t.at(31, { phase: 'stopped' })).toMatchObject({ durationSeconds: 31 });
    expect(t.ended).toHaveLength(1);
  });

  it('a BPM set and changed in the same instant was never played', () => {
    const t = tracking();
    t.at(0, { target: FREE, phase: 'sounding', click: click(100) });
    t.at(20, { click: click(110) });
    t.at(40, { click: click(100) });
    // 100 again for no time at all, then stopped: a tie of 20 s each, 110 played later.
    expect(t.at(40, { phase: 'stopped' })).toMatchObject({ bpm: 110 });
  });

  it('a click set while paused is the one the next stretch counts under', () => {
    const t = tracking();
    t.at(0, { target: FREE, phase: 'sounding', click: click(100) });
    t.at(10, { phase: 'stopped' });
    t.at(20, { click: click(140) });
    t.at(30, { phase: 'sounding' });

    expect(t.at(55, { phase: 'stopped' })).toMatchObject({ durationSeconds: 35, bpm: 140 });
  });

  it('counts while the page is hidden: its phase is the player alone', () => {
    expect(freePhase('playing')).toBe('sounding');
    expect(freePhase('ready')).toBe('stopped');
    expect(freePhase('loading')).toBe('stopped');
    expect(freePhase('error')).toBe('stopped');
    // No count-in is offered there; if one ever ran it would be a gap, as on a song.
    expect(freePhase('countingIn')).toBe('countingIn');
  });

  it('leaving the page ends it: logged if long enough, dropped if not', () => {
    const long = tracking();
    long.at(0, { target: FREE, phase: 'sounding', click: click(120) });
    expect(long.at(45, { target: null, phase: 'stopped' })).toMatchObject({
      kind: 'free',
      durationSeconds: 45,
    });

    const short = tracking();
    short.at(0, { target: FREE, phase: 'sounding', click: click(120) });
    expect(short.at(10, { target: null, phase: 'stopped' })).toBeNull();
    expect(short.state()).toBeNull();
  });

  it('is one target whatever its BPM and meter, and none of a loop or a song', () => {
    expect(sameTarget(freeTarget(), freeTarget())).toBe(true);
    expect(sameTarget(freeTarget(), loopTarget('a'))).toBe(false);
    expect(sameTarget(freeTarget(), wholeSongTarget('s', 'tab'))).toBe(false);
    expect(targetKey(freeTarget())).toBe('free');
  });

  it('counts no passes, and its record says what it was', () => {
    const t = tracking();
    t.at(0, { target: FREE, phase: 'sounding', click: click(120) });
    t.wrap();
    expect(t.state()).toMatchObject({ repeats: 0 });

    const record = t.at(60, { phase: 'stopped' });
    expect(record && recordTarget(record)).toEqual(freeTarget());
    expect(record && isFreeSessionRecord(record)).toBe(true);
    expect(record && isLoopSessionRecord(record)).toBe(false);
  });

  it('with no click to log it under, logs nothing rather than a row with no BPM', () => {
    const t = tracking();
    t.at(0, { target: FREE, phase: 'sounding' });
    expect(t.at(60, { phase: 'stopped' })).toBeNull();
  });

  it("a loop's record is still the one with no mark", () => {
    const t = tracking();
    t.at(0, { loopId: 'loop-a', phase: 'sounding' });
    const record = t.at(60, { phase: 'stopped' });
    expect(record && isLoopSessionRecord(record)).toBe(true);
    expect(record).not.toHaveProperty('click');
    expect(record).not.toHaveProperty('bpm');
  });

  describe('the minimum, to the millisecond', () => {
    const playedFor = (ms: number) => {
      const t = tracking();
      t.at(0, { target: FREE, phase: 'sounding', click: click(120) });
      return t.at(ms / 1000, { phase: 'stopped' });
    };

    it('a millisecond under 30 seconds logs nothing, though it rounds to 30', () => {
      expect(playedFor(29_999)).toBeNull();
    });

    it('30 seconds to the millisecond is a session of 30', () => {
      expect(playedFor(30_000)).toMatchObject({ kind: 'free', durationSeconds: 30 });
    });

    it('two goes that only add up to it when the gap between them is counted log nothing', () => {
      const t = tracking();
      t.at(0, { target: FREE, phase: 'sounding', click: click(120) });
      t.at(14, { phase: 'stopped' });
      // Ten minutes with nothing sounding.
      t.at(614, { phase: 'sounding' });
      expect(t.at(629, { phase: 'stopped' })).toBeNull();
      // One more second of sound is the thirtieth.
      t.at(700, { phase: 'sounding' });
      expect(t.at(701, { phase: 'stopped' })).toMatchObject({ durationSeconds: 30 });
    });
  });

  describe('what must not count', () => {
    it('nothing is recorded while nothing sounds, however long the page is open', () => {
      const t = tracking();
      t.at(0, { target: FREE, phase: 'stopped', click: click(120) });
      t.at(600, { click: click(140) });
      t.at(1200, { click: click(140, 3, 4) });
      expect(t.at(3600, { target: null })).toBeNull();
      expect(t.ended).toEqual([]);
      expect(t.state()).toBeNull();
    });

    it('a pause in the middle is left out of the time, and out of the BPM’s share', () => {
      const t = tracking();
      t.at(0, { target: FREE, phase: 'sounding', click: click(100) });
      t.at(20, { phase: 'stopped' });
      // Paused for an hour with 140 on show: none of that is time at 140.
      t.at(25, { click: click(140) });
      t.at(3625, { phase: 'sounding' });

      expect(t.at(3640, { phase: 'stopped' })).toMatchObject({ durationSeconds: 35, bpm: 100 });
    });

    it('a gap (a count-in, if one is ever offered here) is neither time nor an end', () => {
      const t = tracking();
      t.at(0, { target: FREE, phase: 'sounding', click: click(120) });
      expect(t.at(20, { phase: 'countingIn' })).toBeNull();
      expect(t.at(320, { phase: 'sounding' })).toBeNull();

      expect(t.at(335, { phase: 'stopped' })).toMatchObject({ durationSeconds: 35 });
      expect(t.ended).toHaveLength(1);
    });

    it('a gap, however long, never makes a session by itself', () => {
      const t = tracking();
      t.at(0, { target: FREE, phase: 'countingIn', click: click(120) });
      expect(t.at(3600, { phase: 'stopped' })).toBeNull();
      expect(t.state()).toBeNull();
    });

    it('a clock set back under a stretch counts as no time, at no BPM', () => {
      const t = tracking();
      t.at(100, { target: FREE, phase: 'sounding', click: click(100) });
      t.at(140, { click: click(130) });
      // The clock goes back an hour while 130 plays; the stop comes "before" its stretch began.
      expect(t.at(-3460, { phase: 'stopped' })).toMatchObject({ durationSeconds: 40, bpm: 100 });
    });

    it('a click running at volume 0 is a gap: no time, and no end to what was heard before', () => {
      expect(freePhase('playing', true)).toBe('countingIn');
      expect(freePhase('playing', false)).toBe('sounding');
      // Stopped is stopped, heard or not: silence can't keep a session open past a pause.
      expect(freePhase('ready', true)).toBe('stopped');
      expect(freePhase('loading', true)).toBe('stopped');
      expect(freePhase('error', true)).toBe('stopped');
      expect(freePhase('countingIn', true)).toBe('countingIn');
    });

    it('a session whose only long stretch was silent is too short to log', () => {
      const t = tracking();
      t.at(0, { target: FREE, phase: 'sounding', click: click(120) });
      // Volume to 0 after 20 s, an hour unheard, then paused.
      t.at(20, { phase: freePhase('playing', true) });
      expect(t.at(3620, { phase: freePhase('ready', true) })).toBeNull();
      // Twelve more heard seconds make 32.
      t.at(3700, { phase: freePhase('playing') });
      expect(t.at(3712, { phase: 'stopped' })).toMatchObject({ durationSeconds: 32 });
    });

    it('never logs more than the day the table takes', () => {
      const t = tracking();
      t.at(0, { target: FREE, phase: 'sounding', click: click(120) });
      expect(t.at(3 * SESSION_MAX_DURATION_SECONDS, { phase: 'stopped' })).toMatchObject({
        durationSeconds: SESSION_MAX_DURATION_SECONDS,
      });
    });
  });

  describe('a change of meter mid-session', () => {
    it('banks the same BPM in two meters apart: the session is one of them, never a blend', () => {
      const t = tracking();
      // 100 BPM throughout: 25 s in 4/4, 20 s in 3/4, 22 s in 6/8.
      t.at(0, { target: FREE, phase: 'sounding', click: click(100, 4, 4) });
      t.at(25, { click: click(100, 3, 4) });
      t.at(45, { click: click(100, 6, 8) });

      expect(t.at(67, { phase: 'stopped' })).toMatchObject({
        durationSeconds: 67,
        bpm: 100,
        beatsPerBar: 4,
        beatUnit: 4,
      });
    });

    it('a meter gone back to adds to the time it already had', () => {
      const t = tracking();
      t.at(0, { target: FREE, phase: 'sounding', click: click(120, 4, 4) });
      t.at(20, { click: click(120, 3, 4) });
      t.at(50, { click: click(120, 4, 4) });

      // 4/4 has 20 s and then 15 s, 3/4 has 30 s: 35 against 30.
      expect(t.at(65, { phase: 'stopped' })).toMatchObject({ beatsPerBar: 4, beatUnit: 4 });
    });

    it('tied between two meters, it is the one played later', () => {
      const t = tracking();
      t.at(0, { target: FREE, phase: 'sounding', click: click(120, 4, 4) });
      t.at(20, { click: click(120, 7, 8) });

      expect(t.at(40, { phase: 'stopped' })).toMatchObject({ beatsPerBar: 7, beatUnit: 8 });
    });

    it('tied with a meter gone back to, that one was played later', () => {
      const t = tracking();
      t.at(0, { target: FREE, phase: 'sounding', click: click(120, 4, 4) });
      t.at(10, { click: click(120, 3, 4) });
      t.at(30, { click: click(120, 4, 4) });

      // 4/4: 10 s + 10 s, 3/4: 20 s. A tie, and 4/4 is where it ended up.
      expect(t.at(40, { phase: 'stopped' })).toMatchObject({ beatsPerBar: 4, beatUnit: 4 });
    });

    it('tells 6/8 from 6/4 and from 3/8: both numbers of the meter are the key', () => {
      const t = tracking();
      // 25 s in 6/8, 20 in 3/4, 15 in 6/4, 22 in 3/8. Keyed by the beats alone, "3" has 42 s
      // against 40 and 3/8 is logged; by the unit alone, "8" has 47 s and 3/8 is logged.
      t.at(0, { target: FREE, phase: 'sounding', click: click(120, 6, 8) });
      t.at(25, { click: click(120, 3, 4) });
      t.at(45, { click: click(120, 6, 4) });
      t.at(60, { click: click(120, 3, 8) });

      expect(t.at(82, { phase: 'stopped' })).toMatchObject({ beatsPerBar: 6, beatUnit: 8 });
    });

    it('the BPM logged is one that was played in the meter logged', () => {
      const t = tracking();
      // 30 s at 90 in 3/4, then 4/4 at 150 for 20 s and at 152 for 20 s: most time in 4/4,
      // but no one setting of it beats 90 in 3/4. Never "152 in 3/4" or "90 in 4/4".
      t.at(0, { target: FREE, phase: 'sounding', click: click(90, 3, 4) });
      t.at(30, { click: click(150, 4, 4) });
      t.at(50, { click: click(152, 4, 4) });

      expect(t.at(70, { phase: 'stopped' })).toMatchObject({
        durationSeconds: 70,
        bpm: 90,
        beatsPerBar: 3,
        beatUnit: 4,
      });
    });
  });

  describe('the ends of the BPM’s range', () => {
    it.each([
      // The click score is written at 120: 30 is a quarter of it and 240 twice, the player's own limits.
      { bpm: 30, speedRatio: 0.25 },
      { bpm: 240, speedRatio: 2 },
    ])('a minute at $bpm is logged at $bpm', ({ bpm, speedRatio }) => {
      const t = tracking();
      t.at(0, { target: FREE, phase: 'sounding', click: click(bpm), speedRatio });
      expect(t.at(60, { phase: 'stopped' })).toMatchObject({ durationSeconds: 60, bpm });
    });

    it('a step in from each end is a bucket of its own', () => {
      const low = tracking();
      low.at(0, { target: FREE, phase: 'sounding', click: click(30), speedRatio: 0.25 });
      low.at(40, { click: click(31), speedRatio: 0.258333 });
      expect(low.at(60, { phase: 'stopped' })).toMatchObject({ bpm: 30 });

      const high = tracking();
      high.at(0, { target: FREE, phase: 'sounding', click: click(240), speedRatio: 2 });
      high.at(15, { click: click(239), speedRatio: 1.991667 });
      expect(high.at(45, { phase: 'stopped' })).toMatchObject({ bpm: 239 });
    });

    it('one BPM is one bucket whatever ratio came with it', () => {
      const t = tracking();
      // The same 100 BPM handed over with two ratios (a rounding the page never does, but
      // the click is the key, not the ratio): 20 s + 15 s at 100 against 30 s at 130.
      t.at(0, { target: FREE, phase: 'sounding', click: click(100), speedRatio: 0.833333 });
      t.at(20, { click: click(130), speedRatio: 1.083333 });
      t.at(50, { click: click(100), speedRatio: 0.8333 });

      expect(t.at(65, { phase: 'stopped' })).toMatchObject({ bpm: 100 });
    });
  });

  describe('every pair of neighbouring BPMs that one percent of the click score hides', () => {
    // The click score is written at 120, so a BPM is 0.83% of it and some neighbours show
    // as one percent (105 and 106 are both "88%"). Found from the app's own sums, so the
    // table is every such pair the page can set, and none that only looks like one.
    const ratioOf = (bpm: number) => bpmToRatio(bpm, 120)!;
    const hiddenPairs: { slower: number; faster: number }[] = [];
    for (let bpm = FREE_BPM_MIN; bpm < FREE_BPM_MAX; bpm++) {
      if (ratioToPercent(ratioOf(bpm)) === ratioToPercent(ratioOf(bpm + 1))) {
        hiddenPairs.push({ slower: bpm, faster: bpm + 1 });
      }
    }

    it('there are such pairs across the whole range, 105 and 106 among them', () => {
      expect(hiddenPairs).toContainEqual({ slower: 105, faster: 106 });
      expect(hiddenPairs.length).toBeGreaterThan(30);
      expect(hiddenPairs[0]!.slower).toBeLessThan(40);
      expect(hiddenPairs.at(-1)!.faster).toBeGreaterThan(230);
    });

    it.each(hiddenPairs)(
      '60 s at $slower then 10 s at $faster logs $slower',
      ({ slower, faster }) => {
        const t = tracking();
        t.at(0, {
          target: FREE,
          phase: 'sounding',
          click: click(slower),
          speedRatio: ratioOf(slower),
        });
        t.at(60, { click: click(faster), speedRatio: ratioOf(faster) });
        expect(t.at(70, { phase: 'stopped' })).toMatchObject({ durationSeconds: 70, bpm: slower });
      },
    );

    it.each(hiddenPairs)(
      '60 s at $faster then 10 s at $slower logs $faster',
      ({ slower, faster }) => {
        const t = tracking();
        t.at(0, {
          target: FREE,
          phase: 'sounding',
          click: click(faster),
          speedRatio: ratioOf(faster),
        });
        t.at(60, { click: click(slower), speedRatio: ratioOf(slower) });
        expect(t.at(70, { phase: 'stopped' })).toMatchObject({ durationSeconds: 70, bpm: faster });
      },
    );

    it.each(hiddenPairs)('$slower and $faster tied: the later, $faster', ({ slower, faster }) => {
      const t = tracking();
      t.at(0, {
        target: FREE,
        phase: 'sounding',
        click: click(slower),
        speedRatio: ratioOf(slower),
      });
      t.at(20, { click: click(faster), speedRatio: ratioOf(faster) });
      expect(t.at(40, { phase: 'stopped' })).toMatchObject({ bpm: faster });
    });
  });

  describe('loops and whole songs keep the percent rule (unchanged by Unit 23)', () => {
    // 0.875 and 0.883333 are both shown as "88%": for a speed that is one bucket, and the
    // ratio logged is the one played last. (For a click, 105 and 106 BPM, they are two.)
    it('a loop: 60 s then 10 s at two ratios of one percent is 70 s at the later ratio', () => {
      const t = tracking();
      t.at(0, { loopId: 'loop-a', phase: 'sounding', speedRatio: 0.875 });
      t.at(60, { speedRatio: 0.883333 });
      const record = t.at(70, { phase: 'stopped' });

      expect(record).toMatchObject({ loopId: 'loop-a', durationSeconds: 70 });
      expect(speedOf(record)).toBe(0.883333);
      expect(record).not.toHaveProperty('bpm');
    });

    it('a whole song: the same', () => {
      const t = tracking();
      t.at(0, { target: wholeSongTarget('song-1', 'tab'), phase: 'sounding', speedRatio: 0.875 });
      t.at(60, { speedRatio: 0.883333 });
      const record = t.at(70, { phase: 'stopped' });

      expect(record).toMatchObject({ kind: 'song', durationSeconds: 70 });
      expect(speedOf(record)).toBe(0.883333);
    });

    it('a loop: two ratios of one percent together outweigh a third speed', () => {
      const t = tracking();
      // 25 s + 20 s at "88%" against 30 s at 100%: one bucket of 45 s. (As clicks, 105, 106
      // and 120 BPM for the same times, 120 would win.)
      t.at(0, { loopId: 'loop-a', phase: 'sounding', speedRatio: 0.875 });
      t.at(25, { speedRatio: 0.883333 });
      t.at(45, { speedRatio: 1 });

      expect(speedOf(t.at(75, { phase: 'stopped' }))).toBe(0.883333);
    });

    it('the same times as clicks: three buckets, and the third wins', () => {
      const t = tracking();
      t.at(0, { target: FREE, phase: 'sounding', click: click(105), speedRatio: 0.875 });
      t.at(25, { click: click(106), speedRatio: 0.883333 });
      t.at(45, { click: click(120), speedRatio: 1 });

      expect(t.at(75, { phase: 'stopped' })).toMatchObject({ bpm: 120 });
    });

    it('a session that goes from a loop to free practice ends the loop’s on its own speed', () => {
      const t = tracking();
      t.at(0, { loopId: 'loop-a', phase: 'sounding', speedRatio: 0.8 });
      // The target and the click arrive in one step; the loop's record takes neither.
      const loops = t.at(40, { target: FREE, click: click(200), speedRatio: 1.666667 });
      expect(loops).toMatchObject({ loopId: 'loop-a', durationSeconds: 40 });
      expect(speedOf(loops)).toBe(0.8);
      expect(loops).not.toHaveProperty('bpm');

      expect(t.at(80, { phase: 'stopped' })).toMatchObject({
        kind: 'free',
        durationSeconds: 40,
        bpm: 200,
      });
    });
  });
});

describe('drills (Unit 33)', () => {
  const PARADIDDLE = freeTarget(null, 'single-paradiddle');
  const FLAMS = freeTarget(null, 'flam-tap');

  it('a minute on a drill is one free session with the drill’s key', () => {
    const t = tracking();
    t.at(0, { ...playing(92), target: PARADIDDLE });
    t.sounds(0, 60);

    const record = t.at(60, { phase: 'stopped' });
    expect(record).toEqual({
      kind: 'free',
      id: 'session-1',
      startedAt: new Date(T0).toISOString(),
      durationSeconds: 60,
      bpm: 92,
      beatsPerBar: 4,
      beatUnit: 4,
      drill: 'single-paradiddle',
      lastClick: { bpm: 92, beatsPerBar: 4, beatUnit: 4 },
    });
    expect(record && recordTarget(record)).toEqual(PARADIDDLE);
  });

  it('a drill takes no practice’s name and no backing, whatever it is given', () => {
    expect(freeTarget('practice-1', 'flam-tap')).toEqual({ kind: 'free', drill: 'flam-tap' });
    const t = tracking();
    t.at(0, { ...playing(92), target: freeTarget('practice-1', 'flam-tap'), groove: 'rock' });
    t.sounds(0, 60);
    const record = t.at(60, { phase: 'stopped' });
    expect(record).toMatchObject({ drill: 'flam-tap' });
    expect(record).not.toHaveProperty('practiceId');
    expect(record).not.toHaveProperty('groove');
  });

  it('keeps the BPM most of it was played at, and the last one that sounded', () => {
    const t = tracking();
    t.at(0, { ...playing(92), target: PARADIDDLE });
    t.sounds(0, 40);
    t.at(40, { click: click(104) });
    t.sounds(40, 60);
    // Set, and never heard: it is not where the drill ended.
    t.at(60, { phase: 'stopped', click: click(140) });
    expect(t.ended).toMatchObject([{ bpm: 92, lastClick: { bpm: 104 } }]);
  });

  it('is never given a practice’s name in place: naming is for practice with no name and no drill', () => {
    const t = tracking();
    t.at(0, { ...playing(92), target: PARADIDDLE });
    t.sounds(0, 60);
    const ended = t.at(60, { target: freeTarget('practice-1'), naming: true });
    expect(ended).toMatchObject({ drill: 'single-paradiddle', durationSeconds: 60 });
  });

  it('with no drill the record has no mark of one, as records queued by earlier builds', () => {
    const t = tracking();
    t.at(0, playing());
    t.sounds(0, 60);
    const record = t.at(60, { phase: 'stopped' });
    expect(record).not.toHaveProperty('drill');
    expect(record && recordTarget(record)).toEqual(freeTarget());
  });

  it('changing drill ends one session and opens the next, each with its own time', () => {
    const t = tracking();
    t.at(0, { ...playing(92), target: PARADIDDLE });
    t.sounds(0, 40);
    expect(t.at(40, { target: FLAMS, click: click(70) })).toMatchObject({
      drill: 'single-paradiddle',
      durationSeconds: 40,
      bpm: 92,
    });
    t.sounds(40, 90);
    expect(t.at(90, { phase: 'stopped' })).toMatchObject({
      id: 'session-2',
      drill: 'flam-tap',
      durationSeconds: 50,
      bpm: 70,
    });
  });

  it('from a drill to the metronome alone, and back, are changes too: short goes at each never add up', () => {
    const t = tracking();
    for (const [at, target] of [
      [0, PARADIDDLE],
      [20, FREE],
      [40, PARADIDDLE],
      [60, FLAMS],
    ] as const) {
      t.at(at, { ...playing(), target });
      t.sounds(at, at + 20);
    }
    t.at(80, { phase: 'stopped' });
    expect(t.ended).toEqual([]);
  });

  it('needs proof of sound like all free practice: half an hour asleep on a drill is not practice', () => {
    const t = tracking();
    t.at(0, { ...playing(), target: PARADIDDLE });
    t.sounds(0, 5);
    expect(t.at(1805, { phase: 'stopped' })).toBeNull();
  });
});

describe('proof of sound (23 QA issue 1: time asleep is not practice)', () => {
  it('the tolerance is five seconds: well over a stall, well under the 30 seconds a session needs', () => {
    expect(SOUND_PROOF_GAP_MS).toBe(5000);
    expect(SOUND_PROOF_GAP_MS).toBeLessThan(SESSION_MIN_PLAY_SECONDS * SECOND);
  });

  it('a minute proven throughout is a minute', () => {
    const t = tracking();
    t.at(0, playing());
    t.sounds(0.2, 60, 0.01);

    expect(t.at(60, { phase: 'stopped' })).toMatchObject({ kind: 'free', durationSeconds: 60 });
  });

  it('five seconds of click, the machine asleep for half an hour, then Pause: five seconds, not 1,805', () => {
    const t = tracking({ minPlaySeconds: 2 });
    t.at(0, playing());
    t.sounds(0.2, 5);

    // Nothing ran in between: the first thing the tracker hears is the stop.
    expect(t.at(1805, { phase: 'stopped' })).toMatchObject({ durationSeconds: 5 });
  });

  it('at the real minimum those five seconds are no session at all', () => {
    const t = tracking();
    t.at(0, playing());
    t.sounds(0.2, 5);

    expect(t.at(1805, { phase: 'stopped' })).toBeNull();
    expect(t.ended).toEqual([]);
  });

  it('a gap is not the session’s end: the click heard again carries it on, with its id and its start', () => {
    const t = tracking();
    t.at(0, playing());
    t.sounds(0.2, 40);
    const before = t.state()!;

    // Asleep for half an hour; then the sound is back and the synth reports again.
    t.sounds(1840, 1860);
    expect(t.ended).toEqual([]);
    expect(t.state()).toMatchObject({ id: before.id, startedAt: before.startedAt });

    expect(t.at(1860, { phase: 'stopped' })).toEqual({
      kind: 'free',
      id: 'session-1',
      startedAt: new Date(T0).toISOString(),
      durationSeconds: 60,
      ...click(120),
    });
  });

  it('a gap, then Pause as the first thing heard: only what was proven before the gap', () => {
    const t = tracking();
    t.at(0, playing());
    t.sounds(0.2, 40);

    expect(t.at(1840, { phase: 'stopped' })).toMatchObject({ durationSeconds: 40 });
  });

  it('a gap, then the page left as the first thing heard: the same', () => {
    const t = tracking();
    t.at(0, playing());
    t.sounds(0.2, 40);

    expect(t.at(1840, { target: null })).toMatchObject({ durationSeconds: 40 });
  });

  it.each([
    ['a stall of exactly the tolerance keeps its time', GAP, 40 + GAP + 10],
    ['one a millisecond longer loses all of it, the tolerance included', GAP + 0.001, 50],
    ['a stall of a second (a sound change’s rebuild) keeps its time', 1, 51],
    ['a minute’s silence is a minute not counted', 60, 50],
  ])('%s', (_name, silence, counted) => {
    const t = tracking();
    t.at(0, playing());
    t.sounds(0.2, 40);
    t.sounds(40 + silence, 40 + silence + 10);

    const session = t.at(40 + silence + 10, { phase: 'stopped' });
    expect(session).toMatchObject({ durationSeconds: Math.round(counted) });
  });

  it('the same edges with the stop as the first thing after the silence', () => {
    const stopAfter = (silence: number) => {
      const t = tracking();
      t.at(0, playing());
      t.sounds(0.2, 40);
      return t.at(40 + silence, { phase: 'stopped' });
    };
    expect(stopAfter(GAP)).toMatchObject({ durationSeconds: 45 });
    expect(stopAfter(GAP + 0.001)).toMatchObject({ durationSeconds: 40 });
  });

  it('"playing" is the first proof: a first sample that takes a second still counts from the start', () => {
    const t = tracking();
    t.at(0, playing());
    t.sounds(1.1, 40);

    expect(t.at(40, { phase: 'stopped' })).toMatchObject({ durationSeconds: 40 });
  });

  it('a player that says it plays and never proves it has played nothing', () => {
    const t = tracking({ minPlaySeconds: 2 });
    t.at(0, playing());

    expect(t.at(600, { phase: 'stopped' })).toBeNull();
    expect(t.at(601, { target: null })).toBeNull();
  });

  it('the time not counted is no BPM’s share: a minute at 100, ten seconds at 140 and a night asleep is 100', () => {
    const t = tracking();
    t.at(0, playing(100));
    t.sounds(0.2, 60);
    t.at(60, { click: click(140) });
    t.sounds(60.2, 70);

    // Eight hours with 140 on show and nothing sounding.
    expect(t.at(70 + 8 * 3600, { phase: 'stopped' })).toMatchObject({
      durationSeconds: 70,
      bpm: 100,
    });
  });

  it('a BPM changed as the first thing after a gap takes none of the gap, for either BPM', () => {
    const t = tracking();
    t.at(0, playing(100));
    t.sounds(0.2, 40);
    // Awake again: the press lands before the synth has reported anything.
    t.at(1840, { click: click(140) });
    t.sounds(1840.2, 1850);

    expect(t.at(1850, { phase: 'stopped' })).toMatchObject({ durationSeconds: 50, bpm: 100 });
  });

  it('a meter changed after a gap, and never proven since, has no time at all', () => {
    const t = tracking();
    t.at(0, playing(100));
    t.sounds(0.2, 40);
    t.at(1840, { click: click(100, 3, 4) });

    expect(t.at(3600, { phase: 'stopped' })).toMatchObject({
      durationSeconds: 40,
      beatsPerBar: 4,
    });
  });

  it('a gap never makes a session, and what was played either side of it still adds up', () => {
    const t = tracking();
    t.at(0, playing());
    t.sounds(0.2, 20);
    // 20 s is under the minimum; a silence of an hour must not carry it over.
    t.sounds(3620, 3635);

    expect(t.at(3635, { phase: 'stopped' })).toMatchObject({ durationSeconds: 35 });
    expect(t.ended).toHaveLength(1);
  });

  it('several gaps in one session: each is left out, and it is still one session', () => {
    const t = tracking();
    t.at(0, playing());
    t.sounds(0.2, 20);
    t.sounds(1000, 1020);
    t.sounds(5000, 5020);

    expect(t.at(9000, { phase: 'stopped' })).toMatchObject({
      id: 'session-1',
      durationSeconds: 60,
    });
    expect(t.ended).toHaveLength(1);
  });

  it('proofs while nothing counts start nothing: paused, or the click at volume 0', () => {
    const t = tracking();
    t.at(0, playing());
    t.sounds(0.2, 20);
    t.at(20, { phase: 'countingIn' });
    // The click runs on unheard: the synth still reports, and none of it is time.
    t.sounds(20.2, 620);
    t.at(620, { phase: 'sounding' });
    t.sounds(620.2, 635);

    expect(t.at(635, { phase: 'stopped' })).toMatchObject({ durationSeconds: 35 });
    t.sounds(636, 900);
    expect(t.state()).toBeNull();
  });

  it('a stretch that begins again is its own first proof: the pause before it is not a silence', () => {
    const t = tracking();
    t.at(0, playing());
    t.sounds(0.2, 20);
    t.at(20, { phase: 'stopped' });
    t.at(3620, { phase: 'sounding' });
    // The first sample of the new run, a second late.
    t.sounds(3621, 3635);

    expect(t.at(3635, { phase: 'stopped' })).toMatchObject({ durationSeconds: 35 });
  });

  it('a clock set back between two proofs is no gap and nothing negative: the stretch is the clock’s, as for a loop', () => {
    const t = tracking({ minPlaySeconds: 2 });
    t.at(0, playing());
    t.sounds(0.2, 40);
    // Set back half a minute; the click sounds on.
    t.sounds(10, 15);

    expect(t.at(15, { phase: 'stopped' })).toMatchObject({ durationSeconds: 15 });
  });

  it('what the page reads meanwhile stops at the last proof too', () => {
    const t = tracking();
    t.at(0, playing());
    t.sounds(0.2, 40);

    expect(playedMsAt(t.state()!, T0 + 42 * SECOND)).toBe(42 * SECOND);
    expect(playedMsAt(t.state()!, T0 + 1840 * SECOND)).toBe(40 * SECOND);
  });

  it('the silence straddling a limit on the clock: proven for 50 minutes, then nothing until the hour', () => {
    const t = tracking();
    t.at(0, playing());
    t.sounds(0.2, 3000);
    // The machine woke after the idle hour was up; the page's clock stands at the hour
    // (usePracticeTracker caps it), and the synth reports once more before the stop.
    t.prove(3600);

    expect(t.at(3600, { phase: 'stopped' })).toMatchObject({ durationSeconds: 3000 });
  });

  it('a loop and a whole song need no proof: their time is the clock’s, as before', () => {
    const t = tracking();
    t.at(0, { loopId: 'loop-a', phase: 'sounding' });
    t.prove(1);
    expect(t.state()).not.toHaveProperty('provenAt');
    expect(t.at(600, { phase: 'stopped' })).toMatchObject({ durationSeconds: 600 });

    t.at(700, { target: wholeSongTarget('song-a', 'original'), phase: 'sounding' });
    expect(t.at(1300, { phase: 'stopped' })).toMatchObject({ kind: 'song', durationSeconds: 600 });
  });

  it('a loop’s session opened after free practice carries no proof over', () => {
    const t = tracking();
    t.at(0, playing());
    t.sounds(0.2, 40);
    const free = t.at(40, { loopId: 'loop-a', click: undefined, needsProof: false });
    expect(free).toMatchObject({ kind: 'free', durationSeconds: 40 });

    expect(t.state()).not.toHaveProperty('provenAt');
    expect(t.at(640, { phase: 'stopped' })).toMatchObject({
      loopId: 'loop-a',
      durationSeconds: 600,
    });
  });
});

// 23 Test, round 2. The rule above was written before its tests, so these come at it from
// the other side: every way a silence could still be counted, every way a real stretch
// could be lost, and a table of made-up sittings checked against the rule restated.
describe('proof of sound, attacked (23 Test round 2)', () => {
  describe('silences never add up to a session: a stretch nothing was heard in counts nothing', () => {
    it('started and stopped ten times, four seconds each, with nothing ever heard: no session, no time', () => {
      const t = tracking();
      for (let go = 0; go < 10; go++) {
        t.at(go * 10, playing());
        expect(t.at(go * 10 + 4, { phase: 'stopped' })).toBeNull();
      }

      expect(t.ended).toEqual([]);
      expect(t.state()?.playedMs ?? 0).toBe(0);
      // Nor is it waiting to be added to: a real half minute after it is a session of 30.
      t.at(200, playing());
      t.sounds(200.2, 230);
      expect(t.at(230, { phase: 'stopped' })).toMatchObject({ durationSeconds: 30 });
    });

    it('after a sleep, the tempo stepped every four seconds for a minute with nothing heard: only what was heard before', () => {
      const t = tracking();
      t.at(0, playing(100));
      t.sounds(0.2, 40);
      // Awake, the sound gone (the system took it): each press is a press, not a proof.
      for (let press = 0; press < 15; press++) {
        t.at(1840 + press * 4, { click: click(101 + press) });
      }

      expect(t.at(1900, { phase: 'stopped' })).toMatchObject({ durationSeconds: 40, bpm: 100 });
    });

    it('tapped tempo with the sound gone from the start: every tap a new BPM, a minute of them, and nothing', () => {
      const t = tracking();
      t.at(0, playing(120));
      for (let tap = 1; tap <= 120; tap++) t.at(tap * 0.5, { click: click(120 + (tap % 7)) });

      expect(t.at(61, { phase: 'stopped' })).toBeNull();
      expect(t.at(62, { target: null })).toBeNull();
      expect(t.ended).toEqual([]);
    });

    it('a meter chosen again and again with nothing heard since the sleep: the same', () => {
      const t = tracking();
      t.at(0, playing());
      t.sounds(0.2, 40);
      for (let press = 0; press < 20; press++) {
        t.at(1840 + press * 3, { click: click(120, 3 + (press % 3), 4) });
      }

      expect(t.at(1900, { phase: 'stopped' })).toMatchObject({
        durationSeconds: 40,
        beatsPerBar: 4,
      });
    });

    it('the volume taken to 0 and back every few seconds with nothing heard: raising it proves nothing', () => {
      const t = tracking();
      t.at(0, playing());
      t.sounds(0.2, 40);
      for (let turn = 0; turn < 20; turn++) {
        t.at(1840 + turn * 5, { phase: 'countingIn' });
        t.at(1841 + turn * 5, { phase: 'sounding' });
      }

      expect(t.at(1940, { phase: 'stopped' })).toMatchObject({ durationSeconds: 40 });
    });

    it('29 seconds heard, then presses with the sound gone, never make up the minimum', () => {
      const t = tracking();
      t.at(0, playing());
      t.sounds(0.2, 29);
      // A sleep, then two presses four seconds apart and a stop: none of it was heard.
      t.at(1000, { click: click(125) });
      t.at(1004, { click: click(130) });

      expect(t.at(1008, { phase: 'stopped' })).toBeNull();
      expect(t.state()).toMatchObject({ playedMs: 29 * SECOND });
    });
  });

  describe('a stretch that is heard counts from its start', () => {
    it.each([
      ['a first sample 4.9 seconds after "playing" still counts from "playing"', 4.9, 40],
      ['one that takes exactly the tolerance: the same', GAP, 40],
      ['one that takes a millisecond longer counts from the sample, not before', GAP + 0.001, 35],
      ['one that takes a minute (a start the system held up) counts from the sample', 60, 30],
    ])('%s', (_name, firstSample, counted) => {
      const t = tracking({ minPlaySeconds: 2 });
      const end = Math.max(40, firstSample + 30);
      t.at(0, playing());
      t.sounds(firstSample, end);

      const expected = firstSample > GAP ? end - firstSample : counted + (end - 40);
      expect(t.at(end, { phase: 'stopped' })).toMatchObject({
        durationSeconds: Math.round(expected),
      });
    });

    it('a proof in the same millisecond as the start is a proof', () => {
      const t = tracking({ minPlaySeconds: 2 });
      t.at(0, playing());
      t.prove(0);

      expect(t.at(4, { phase: 'stopped' })).toMatchObject({ durationSeconds: 4 });
    });

    it('a BPM stepped while it really sounds loses nothing: thirty seconds each side are a minute', () => {
      const t = tracking();
      t.at(0, playing(100));
      t.sounds(0.01, 30, 0.01);
      t.at(30, { click: click(105) });
      t.sounds(30.01, 60, 0.01);

      expect(t.at(60, { phase: 'stopped' })).toMatchObject({ durationSeconds: 60, bpm: 105 });
    });

    it('a stop that lands before the first report after a step loses only that sliver, and the step has no share', () => {
      const t = tracking();
      t.at(0, playing(100));
      t.sounds(0.01, 40, 0.01);
      t.at(40, { click: click(105) });

      expect(t.at(40.005, { phase: 'stopped' })).toMatchObject({ durationSeconds: 40, bpm: 100 });
    });

    it('ten stalls of four seconds in a sitting, each inside the tolerance and each followed by sound, keep all their time', () => {
      const t = tracking();
      t.at(0, playing());
      // Six seconds heard, four not, ten times over: a busy main thread, not a sleep.
      for (let round = 0; round < 10; round++) t.sounds(round * 10 + 0.01, round * 10 + 6, 0.5);
      t.prove(100);

      expect(t.at(100, { phase: 'stopped' })).toMatchObject({ durationSeconds: 100 });
    });
  });

  describe('the first thing after a gap, whatever it is, takes none of the gap', () => {
    const heardFortyThenAsleep = () => {
      const t = tracking();
      t.at(0, playing(100));
      t.sounds(0.2, 40);
      return t;
    };

    it('another target (the screen changed to a loop): the free session is what was heard', () => {
      const t = heardFortyThenAsleep();

      expect(
        t.at(1840, { loopId: 'loop-a', click: undefined, needsProof: false, phase: 'sounding' }),
      ).toMatchObject({ kind: 'free', durationSeconds: 40 });
      expect(t.at(1900, { phase: 'stopped' })).toMatchObject({
        loopId: 'loop-a',
        durationSeconds: 60,
      });
    });

    it('the volume to 0: the stretch ends at its last proof, and what is heard after counts on', () => {
      const t = heardFortyThenAsleep();
      t.at(1840, { phase: 'countingIn' });
      t.sounds(1840.2, 1900);
      t.at(1900, { phase: 'sounding' });
      t.sounds(1900.01, 1920);

      expect(t.at(1920, { phase: 'stopped' })).toMatchObject({ durationSeconds: 60, bpm: 100 });
    });

    it('a stop reported twice, then a start: nothing of the gap, and the session carries on', () => {
      const t = heardFortyThenAsleep();
      expect(t.at(1840, { phase: 'stopped' })).toMatchObject({ durationSeconds: 40 });
      expect(t.at(1841, { phase: 'stopped' })).toBeNull();
      expect(t.state()).toBeNull();
    });

    it('a late report from before the stop, heard after it, starts nothing and proves nothing', () => {
      const t = tracking();
      t.at(0, playing());
      t.sounds(0.2, 20);
      t.at(20, { phase: 'stopped' });
      const paused = t.state();

      t.prove(20.004);
      t.prove(4000);

      expect(t.state()).toBe(paused);
      t.at(4000, playing());
      t.sounds(4000.01, 4010);
      expect(t.at(4010, { phase: 'stopped' })).toMatchObject({ durationSeconds: 30 });
    });

    it('reports before any session is open (the player says it plays a render later) open nothing', () => {
      const t = tracking();
      t.prove(0);
      t.prove(1);

      expect(t.state()).toBeNull();
      expect(t.ended).toEqual([]);
    });
  });

  describe('the clock', () => {
    it('set forward by less than the tolerance mid-click is a stall, and counted: at most the tolerance a step', () => {
      const t = tracking();
      t.at(0, playing());
      t.sounds(0.01, 30, 0.5);
      // The clock is corrected by three seconds between two reports.
      t.sounds(33.01, 43, 0.5);

      expect(t.at(43, { phase: 'stopped' })).toMatchObject({ durationSeconds: 43 });
    });

    it('set forward by an hour mid-click is a gap like any other', () => {
      const t = tracking();
      t.at(0, playing());
      t.sounds(0.01, 30, 0.5);
      t.sounds(3630.01, 3640, 0.5);

      expect(t.at(3640, { phase: 'stopped' })).toMatchObject({ durationSeconds: 40 });
    });

    it('set back under a stretch, with the click sounding on: never more than the clock says, and nothing negative', () => {
      const t = tracking({ minPlaySeconds: 1 });
      t.at(100, playing());
      t.sounds(100.01, 140, 0.5);
      // An hour back; ten minutes of click follow, all before the stretch's own start.
      t.sounds(-3460, -2860, 0.5);

      const session = t.at(-2860, { phase: 'stopped' });
      expect(session).toBeNull();
      expect(t.state()).toMatchObject({ playedMs: 0 });
    });

    it('set back and then asleep: the sleep is still a gap on the new clock', () => {
      const t = tracking({ minPlaySeconds: 1 });
      t.at(0, playing());
      t.sounds(0.01, 40, 0.5);
      // Ten seconds back, sounding on to 60 on the new clock, then asleep to an hour.
      t.sounds(30, 60, 0.5);

      expect(t.at(3600, { phase: 'stopped' })).toMatchObject({ durationSeconds: 60 });
    });
  });

  describe('with the 30 seconds a session needs', () => {
    it('two sleeps and a pause between three short goes: they add up to a session of what was heard', () => {
      const t = tracking();
      t.at(0, playing());
      t.sounds(0.2, 20);
      t.sounds(1820, 1825);
      expect(t.at(5000, { phase: 'stopped' })).toBeNull();
      expect(t.ended).toEqual([]);

      t.at(6000, playing());
      t.sounds(6000.2, 6010);
      expect(t.at(6010, { phase: 'stopped' })).toMatchObject({
        id: 'session-1',
        startedAt: new Date(T0).toISOString(),
        durationSeconds: 35,
      });
    });

    it('29.9 seconds heard and a night asleep is no session, on any way out', () => {
      for (const out of [{ phase: 'stopped' }, { target: null }] as const) {
        const t = tracking();
        t.at(0, playing());
        t.sounds(0.01, 29.9, 0.01);

        expect(t.at(30_000, out)).toBeNull();
        expect(t.ended).toEqual([]);
      }
    });

    it('the tolerance is never added on: 28 seconds heard and a stop 5.001 seconds later is 28, not 33', () => {
      const t = tracking();
      t.at(0, playing());
      t.sounds(0.01, 28, 0.01);

      expect(t.at(28 + GAP + 0.001, { phase: 'stopped' })).toBeNull();
      expect(t.state()).toMatchObject({ playedMs: 28 * SECOND });
    });
  });

  // The rule restated as intervals, with none of the reducer's own steps: within a stretch
  // (from a start, a change of click or the volume raised, to the next of those or a stop)
  // time counts from the start if a report comes within the tolerance of it, between two
  // reports no further apart than the tolerance, and from the last report to the stretch's
  // end if that is within the tolerance. A stretch with no report counts nothing.
  describe('made-up sittings, against the rule restated', () => {
    /** A small seeded generator (mulberry32), so a failure can be run again. */
    const random = (seed: number) => () => {
      seed = (seed + 0x6d2b79f5) | 0;
      let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };

    interface Stretch {
      start: number;
      end: number | null;
      proofs: number[];
    }
    const countedOf = ({ start, end, proofs }: Stretch): number => {
      if (end === null || proofs.length === 0) return 0;
      let ms = 0;
      if (proofs[0]! - start <= SOUND_PROOF_GAP_MS) ms += proofs[0]! - start;
      for (let i = 1; i < proofs.length; i++) {
        if (proofs[i]! - proofs[i - 1]! <= SOUND_PROOF_GAP_MS) ms += proofs[i]! - proofs[i - 1]!;
      }
      if (end - proofs.at(-1)! <= SOUND_PROOF_GAP_MS) ms += end - proofs.at(-1)!;
      return ms;
    };

    function sitting(seed: number) {
      const next = random(seed);
      const pick = (max: number) => Math.floor(next() * max);
      let state: TrackerState = null;
      let now = T0;
      let running = false;
      let silent = false;
      let bpm = 120;
      const stretches: Stretch[] = [];
      const heard = { ms: 0 };
      const logged: TrackedRecord[] = [];
      const open = () => stretches.at(-1) ?? null;
      const closeStretch = () => {
        const stretch = open();
        if (stretch && stretch.end === null) stretch.end = now;
      };
      const feed = () => {
        const phase = !running ? 'stopped' : silent ? 'countingIn' : 'sounding';
        const step = observe(
          state,
          { now, target: FREE, phase, speedRatio: 1, click: click(bpm), needsProof: true },
          { newId: () => `s${seed}`, minPlaySeconds: 0.001 },
        );
        state = step.state;
        if (step.ended) logged.push(step.ended);
      };
      const startStretch = () => {
        closeStretch();
        if (running && !silent) stretches.push({ start: now, end: null, proofs: [] });
      };
      const prove = () => {
        state = proveSounding(state, now);
        const stretch = open();
        if (running && !silent && stretch && stretch.end === null) stretch.proofs.push(now);
      };

      for (let step = 0; step < 60; step++) {
        const move = pick(9);
        if (move === 0) {
          // Play or Pause.
          running = !running;
          startStretch();
          feed();
        } else if (move === 1) {
          bpm = 60 + pick(120);
          startStretch();
          feed();
        } else if (move === 2) {
          silent = !silent;
          startStretch();
          feed();
        } else if (move === 3) {
          // Asleep, or the sound taken: the clock alone.
          now += SOUND_PROOF_GAP_MS + 1 + pick(3_600_000);
        } else if (move === 4) {
          // A stall inside the tolerance.
          now += pick(SOUND_PROOF_GAP_MS + 1);
        } else {
          // Sounding (if it is): reports every 400 ms for a while. With the sound gone
          // (`dead`), the clock moves and nothing is reported.
          const reports = 1 + pick(40);
          const dead = pick(6) === 0;
          for (let report = 0; report < reports; report++) {
            now += 400;
            if (!dead) {
              prove();
              if (running && !silent) heard.ms += 400;
            }
          }
        }
      }
      running = false;
      closeStretch();
      feed();
      const counted = stretches.reduce((ms, stretch) => ms + countedOf(stretch), 0);
      const recorded = logged.reduce((seconds, record) => seconds + record.durationSeconds, 0);
      const stalls = stretches.length * 2 * SOUND_PROOF_GAP_MS;
      return {
        counted,
        recorded,
        heard: heard.ms,
        logged,
        proofs: stretches.flatMap((stretch) => stretch.proofs),
        unheardStretches: stretches.filter(
          (stretch) => stretch.proofs.length === 0 && stretch.end! > stretch.start,
        ).length,
        stalls,
      };
    }

    const seeds = Array.from({ length: 400 }, (_, index) => index + 1);

    it('every sitting is recorded as exactly what the rule counts, to the second', () => {
      for (const seed of seeds) {
        const { counted, recorded, logged } = sitting(seed);
        // The minimum here is a millisecond, so every stop logs what it has: each row is
        // rounded to a whole second, which is all the two sums may differ by.
        expect(Math.abs(recorded - counted / 1000), `seed ${seed}`).toBeLessThanOrEqual(
          0.5 * Math.max(1, logged.length),
        );
        if (counted === 0) expect(logged, `seed ${seed}`).toEqual([]);
      }
    });

    it('the table is worth its name: sittings with sleeps, with stretches never heard, and with real minutes', () => {
      const all = seeds.map(sitting);
      expect(all.filter(({ heard }) => heard > 60_000).length).toBeGreaterThan(50);
      expect(all.filter(({ unheardStretches }) => unheardStretches > 0).length).toBeGreaterThan(50);
      expect(all.filter(({ recorded }) => recorded > 0).length).toBeGreaterThan(100);
    });

    it('a sitting in which nothing was ever reported records nothing, whatever was pressed', () => {
      let silentSittings = 0;
      for (const seed of seeds) {
        const { proofs, recorded } = sitting(seed);
        if (proofs.length > 0) continue;
        silentSittings += 1;
        expect(recorded, `seed ${seed}`).toBe(0);
      }
      // The table has such sittings: a rule that held for none of them proves nothing.
      expect(silentSittings).toBeGreaterThan(0);
    });

    it('never more than was heard plus the tolerance either side of each stretch, and never less than was heard', () => {
      for (const seed of seeds) {
        const { recorded, heard, stalls, logged } = sitting(seed);
        const slack = 0.5 * Math.max(1, logged.length);
        expect(recorded * 1000, `seed ${seed}: more than heard`).toBeLessThanOrEqual(
          heard + stalls + slack * 1000,
        );
        // Each run of reports starts 400 ms after the event before it, which the rule may not count.
        expect(recorded * 1000, `seed ${seed}: real practice lost`).toBeGreaterThanOrEqual(
          heard - 60 * 400 - slack * 1000,
        );
      }
    });
  });
});
