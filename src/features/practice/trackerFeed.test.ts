import { describe, expect, it } from 'vitest';
import { freeTarget, loopTarget, wholeSongTarget } from './sessionTracker';
import {
  practiceTargetOf,
  trackerFeed,
  type TrackerFeedInput,
  type WholeSong,
} from './trackerFeed';

const TAB: WholeSong = { songId: 'song-1', recording: null };
const original = (playing: boolean, rate = 1, buffering = false): WholeSong => ({
  songId: 'song-1',
  recording: { source: 'original', playing, buffering, rate },
});

const feed = (input: Partial<TrackerFeedInput>) =>
  trackerFeed({
    loopId: null,
    status: 'ready',
    speedRatio: 1,
    wholeSong: null,
    pageHidden: false,
    ...input,
  });

describe('practiceTargetOf', () => {
  it.each<[string, string | null, WholeSong | null, ReturnType<typeof practiceTargetOf>]>([
    ['a loop on its practice screen', 'loop-a', null, loopTarget('loop-a')],
    ['nothing on a screen with no loop and no whole song', null, null, null],
    ['the tab with no loop set, on the play screen', null, TAB, wholeSongTarget('song-1', 'tab')],
    ['a loop set on the play screen', 'loop-a', TAB, loopTarget('loop-a')],
    ['a recording on show', null, original(false), wholeSongTarget('song-1', 'original')],
    [
      'a recording on show over a loop left set up on the tab',
      'loop-a',
      original(true),
      wholeSongTarget('song-1', 'original'),
    ],
  ])('%s', (_what, loopId, wholeSong, target) => {
    expect(practiceTargetOf(loopId, wholeSong)).toEqual(target);
  });
});

describe('trackerFeed', () => {
  it('the tab and loops: the player’s status, with a hidden page stopped', () => {
    expect(feed({ wholeSong: TAB, status: 'playing' })).toEqual({
      target: wholeSongTarget('song-1', 'tab'),
      phase: 'sounding',
      speedRatio: 1,
    });
    expect(feed({ wholeSong: TAB, status: 'playing', pageHidden: true }).phase).toBe('stopped');
    expect(feed({ loopId: 'loop-a', status: 'countingIn', speedRatio: 0.8 })).toEqual({
      target: loopTarget('loop-a'),
      phase: 'countingIn',
      speedRatio: 0.8,
    });
  });

  it('a recording: the video’s playing, hidden page or not, at the video’s rate', () => {
    expect(feed({ wholeSong: original(true, 0.75) })).toEqual({
      target: wholeSongTarget('song-1', 'original'),
      phase: 'sounding',
      speedRatio: 0.75,
    });
    expect(feed({ wholeSong: original(true), pageHidden: true }).phase).toBe('sounding');
    expect(feed({ wholeSong: original(false) }).phase).toBe('stopped');
  });

  it('a recording buffering is a gap in its session, hidden page or not (21 Review)', () => {
    expect(feed({ wholeSong: original(false, 1, true) }).phase).toBe('countingIn');
    expect(feed({ wholeSong: original(false, 1, true), pageHidden: true }).phase).toBe(
      'countingIn',
    );
  });

  it('a recording ignores the tab’s player, which sits silent under it', () => {
    expect(feed({ wholeSong: original(false), status: 'playing', speedRatio: 0.5 })).toMatchObject({
      phase: 'stopped',
      speedRatio: 1,
    });
  });

  it('keeps a rate within the bounds a session can be saved with', () => {
    expect(feed({ wholeSong: original(true, 4) }).speedRatio).toBe(2);
    expect(feed({ wholeSong: original(true, 0.1) }).speedRatio).toBe(0.25);
    expect(feed({ wholeSong: original(true, Number.NaN) }).speedRatio).toBe(1);
  });
});

describe('drills (Unit 33)', () => {
  const click = { bpm: 92, beatsPerBar: 4, beatUnit: 4 };

  it('a drill is free practice of that drill, under the same phase, click and proof of sound', () => {
    const free = { click, drill: 'flam-tap' };
    expect(practiceTargetOf(null, null, free)).toEqual(freeTarget(null, 'flam-tap'));
    expect(feed({ free, status: 'playing', pageHidden: true })).toMatchObject({
      target: freeTarget(null, 'flam-tap'),
      phase: 'sounding',
      click,
      needsProof: true,
    });
  });

  it('no drill, said or left out, is the metronome alone', () => {
    expect(practiceTargetOf(null, null, { click, drill: null })).toEqual(freeTarget());
    expect(practiceTargetOf(null, null, { click })).toEqual(freeTarget());
  });
});

describe('free practice (Unit 23)', () => {
  const click = { bpm: 96, beatsPerBar: 6, beatUnit: 8 };

  it('is what the Free practice page practises, whatever else is given', () => {
    expect(practiceTargetOf(null, null, { click })).toEqual(freeTarget());
    expect(practiceTargetOf('loop-a', TAB, { click })).toEqual(freeTarget());
    // Left out everywhere else, where nothing changes.
    expect(practiceTargetOf(null, TAB)).toEqual(wholeSongTarget('song-1', 'tab'));
    expect(practiceTargetOf(null, TAB, null)).toEqual(wholeSongTarget('song-1', 'tab'));
  });

  it('sounds while its player plays, and is banked under its click', () => {
    expect(feed({ free: { click }, status: 'playing', speedRatio: 0.8 })).toEqual({
      target: freeTarget(),
      phase: 'sounding',
      speedRatio: 0.8,
      click,
      needsProof: true,
    });
    expect(feed({ free: { click }, status: 'ready' }).phase).toBe('stopped');
    expect(feed({ free: { click }, status: 'loading' }).phase).toBe('stopped');
  });

  it('a hidden page does not stop it: the exercise is often in another window', () => {
    expect(feed({ free: { click }, status: 'playing', pageHidden: true }).phase).toBe('sounding');
    expect(feed({ free: { click }, status: 'ready', pageHidden: true }).phase).toBe('stopped');
  });

  it('needs proof that it sounds, whatever its state: it counts unseen, where a machine can sleep (23 QA issue 1)', () => {
    for (const status of ['playing', 'ready', 'loading', 'error', 'countingIn'] as const) {
      for (const pageHidden of [false, true]) {
        expect(feed({ free: { click }, status, pageHidden }).needsProof).toBe(true);
        expect(feed({ free: { click, silent: true }, status, pageHidden }).needsProof).toBe(true);
      }
    }
  });

  it('asks no proof of a loop, the tab or a recording: their time is the clock’s, as before', () => {
    const video = { source: 'original', playing: true, buffering: false, rate: 1 } as const;
    expect(feed({ loopId: 'loop-a', status: 'playing' })).not.toHaveProperty('needsProof');
    expect(feed({ wholeSong: TAB, status: 'playing' })).not.toHaveProperty('needsProof');
    expect(
      feed({
        wholeSong: { songId: 'song-1', recording: video },
        status: 'ready',
        pageHidden: true,
      }),
    ).not.toHaveProperty('needsProof');
  });

  it('gives no click to a loop or a song', () => {
    expect(feed({ loopId: 'loop-a', status: 'playing' })).not.toHaveProperty('click');
    expect(feed({ wholeSong: TAB, status: 'playing' })).not.toHaveProperty('click');
  });

  it('a click running at volume 0 is a gap, not sound: on show or hidden', () => {
    const silent = { click, silent: true };
    expect(feed({ free: silent, status: 'playing' })).toEqual({
      target: freeTarget(),
      phase: 'countingIn',
      speedRatio: 1,
      click,
      needsProof: true,
    });
    expect(feed({ free: silent, status: 'playing', pageHidden: true }).phase).toBe('countingIn');
    // Heard again, it sounds again.
    expect(feed({ free: { click, silent: false }, status: 'playing' }).phase).toBe('sounding');
  });

  it('silence never keeps a stopped click open: paused, loading and failed are stopped all the same', () => {
    const silent = { click, silent: true };
    expect(feed({ free: silent, status: 'ready' }).phase).toBe('stopped');
    expect(feed({ free: silent, status: 'loading' }).phase).toBe('stopped');
    expect(feed({ free: silent, status: 'error' }).phase).toBe('stopped');
  });

  it.each(['loading', 'ready', 'error'] as const)(
    'a %s player never sounds, whatever the page shows',
    (status) => {
      expect(feed({ free: { click }, status }).phase).toBe('stopped');
      expect(feed({ free: { click }, status, pageHidden: true }).phase).toBe('stopped');
    },
  );
});
