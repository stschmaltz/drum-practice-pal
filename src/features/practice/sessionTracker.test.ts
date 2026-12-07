import { SESSION_MAX_DURATION_SECONDS } from '@/lib/schema';
import {
  countRepeat,
  freePhase,
  freeTarget,
  isFreeSessionRecord,
  isLoopSessionRecord,
  observe,
  playedMsAt,
  SESSION_MIN_PLAY_SECONDS,
  trackerPhase,
  loopTarget,
  recordingPhase,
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

/**
 * Drives the tracker the way the page does: one call per change, at a time
 * given in seconds from T0. Collects every session that ended.
 */
/** A change of the page: `loopId` is short for the loop as the target, as most cases have it. */
type Change = Partial<Omit<TrackerInput, 'now'>> & { loopId?: string | null };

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
  return {
    at,
    wrap: () => {
      state = countRepeat(state);
    },
    ended,
    state: () => state,
  };
}

describe('SESSION_MIN_PLAY_SECONDS', () => {
  it('is the 30 seconds of the plan', () => {
    expect(SESSION_MIN_PLAY_SECONDS).toBe(30);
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
  const FREE = freeTarget();
  const click = (bpm: number, beatsPerBar = 4, beatUnit = 4) => ({ bpm, beatsPerBar, beatUnit });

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
    // 123 and 124 BPM of 120 are 102.5% and 103.33%: both "103%".
    t.at(0, { target: FREE, phase: 'sounding', click: click(123), speedRatio: 1.025 });
    t.at(25, { click: click(124), speedRatio: 1.033333 });
    t.at(45, { click: click(90), speedRatio: 0.75 });

    // 25 s at 123, 20 at 124, 22 at 90: as one speed 123 and 124 would have won with 124.
    expect(t.at(67, { phase: 'stopped' })).toMatchObject({ durationSeconds: 67, bpm: 123 });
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
});
