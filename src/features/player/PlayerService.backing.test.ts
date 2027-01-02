/** The band that plays with an exercise (a drill's backing, Unit 38), as the service sees it. */
import { FakeClickOutput, FakePlayerEngine, startOfBar } from '@/test/fakePlayerEngine';
import { PlayerService, type PlayerServiceConfig } from './PlayerService';
import { DEFAULT_PLAYER_OPTIONS } from './playerOptions';

const ROCK = { key: 'rock', alphaTex: 'rock' };
const FUNK = { key: 'funk', alphaTex: 'funk' };

function setup(config: Partial<PlayerServiceConfig> = {}, countInBars: 0 | 1 = 0) {
  const engine = new FakePlayerEngine();
  const clicks = new FakeClickOutput();
  const player = new PlayerService(engine, {
    drumTrackIndex: 0,
    options: { ...DEFAULT_PLAYER_OPTIONS, countInBars },
    wakeLock: { setActive: vi.fn(), dispose: vi.fn() },
    unlockAudio: vi.fn(),
    clicks,
    ...config,
  });
  player.load(new Uint8Array([1]));
  player.setLooping(true);
  return { engine, player, clicks };
}

beforeEach(() => vi.useFakeTimers());
afterEach(() => vi.useRealTimers());

it('has no backing until one is given, with its drums off and its level full', () => {
  const { engine, player } = setup();
  expect(player.getSnapshot()).toMatchObject({
    backing: null,
    backingDrumsMuted: true,
    backingVolume: 1,
  });
  expect(engine.setBacking).not.toHaveBeenCalled();
});

it('gives the engine the one it opens with before the score, so one MIDI is made', () => {
  const { engine, player } = setup({ backing: ROCK, backingDrums: true, backingVolume: 0.5 });
  expect(player.getSnapshot()).toMatchObject({
    backing: 'rock',
    backingDrumsMuted: false,
    backingVolume: 0.5,
  });
  expect(engine.setBacking).toHaveBeenCalledWith(ROCK);
  expect(engine.setBacking.mock.invocationCallOrder[0]!).toBeLessThan(
    engine.loadScore.mock.invocationCallOrder[0]!,
  );
  expect(engine.setBackingMix).toHaveBeenLastCalledWith({ volume: 0.25, drumsMuted: false });
  expect(engine.setBackingMix.mock.invocationCallOrder.at(-1)!).toBeLessThan(
    engine.loadScore.mock.invocationCallOrder[0]!,
  );
  // The same one again, from a screen that says what it shows, is nothing new.
  player.setBacking({ ...ROCK });
  expect(engine.setBacking).toHaveBeenCalledTimes(1);
});

it('changes it at rest without playing, and while playing without leaving "playing"', () => {
  const { engine, player } = setup();
  engine.finishLoading();
  player.setBacking(ROCK);
  expect(player.getSnapshot().status).toBe('ready');
  player.play();
  engine.fire('stateChanged', { playing: true });
  const restarts = engine.restartCalls();
  const statuses: string[] = [];
  player.subscribe(() => statuses.push(player.getSnapshot().status));
  player.setBacking(FUNK);
  player.setBacking(null);
  expect(player.getSnapshot()).toMatchObject({ status: 'playing', backing: null });
  expect(new Set(statuses)).toEqual(new Set(['playing']));
  expect(engine.restartCalls()).toBe(restarts);
});

it('believes the first bar again after a change, whatever was asked for just before', () => {
  const { engine, player } = setup();
  engine.finishLoading();
  player.play();
  engine.fire('stateChanged', { playing: true });
  player.seekToBar(3);
  expect(player.getSnapshot().barNumber).toBe(3);
  player.setBacking(ROCK);
  engine.fire('position', { tick: 100 });
  expect(player.getSnapshot().barNumber).toBe(1);
});

it('counts in again for a band chosen during the count, and plays once', () => {
  const { engine, player, clicks } = setup({}, 1);
  engine.finishLoading();
  player.seekToBar(2);
  player.play();
  vi.advanceTimersByTime(1_200);
  expect(player.getSnapshot()).toMatchObject({ status: 'countingIn', countInCause: 'start' });
  const before = clicks.scheduled.length;
  player.setBacking(ROCK);
  expect(clicks.cancelSession).toHaveBeenCalledTimes(1);
  expect(player.getSnapshot()).toMatchObject({ status: 'countingIn', barNumber: 2 });
  // A whole bar of it again: the old one's downbeat passes with nothing played.
  vi.advanceTimersByTime(1_200);
  expect(engine.play).not.toHaveBeenCalled();
  vi.advanceTimersByTime(1_500);
  expect(engine.play).toHaveBeenCalledTimes(1);
  expect(clicks.scheduled.length).toBeGreaterThan(before);
  expect(engine.seek).toHaveBeenLastCalledWith(startOfBar(2));
});

it('takes a band chosen just past the downbeat, before the engine says it plays, as one start', () => {
  const { engine, player } = setup({}, 1);
  engine.finishLoading();
  player.play();
  vi.advanceTimersByTime(2_500);
  expect(engine.play).toHaveBeenCalledTimes(1);
  expect(player.getSnapshot().status).toBe('countingIn');
  player.setBacking(ROCK);
  expect(engine.setBacking).toHaveBeenLastCalledWith(ROCK);
  // No second count: the engine starts the new notes itself (rebuildForBacking).
  vi.advanceTimersByTime(3_000);
  expect(engine.play).toHaveBeenCalledTimes(1);
  engine.fire('stateChanged', { playing: true });
  expect(player.getSnapshot().status).toBe('playing');
});

it('sends its level and its drums live, clamped, and nothing after it is disposed', () => {
  const { engine, player } = setup({ backing: ROCK });
  engine.finishLoading();
  const restarts = engine.restartCalls();
  player.setBackingVolume(0.5);
  player.setBackingDrumsMuted(false);
  expect(player.getSnapshot()).toMatchObject({ backingVolume: 0.5, backingDrumsMuted: false });
  // Half way along the slider is a quarter of the gain, as for a song's volume.
  expect(engine.setBackingMix).toHaveBeenLastCalledWith({ volume: 0.25, drumsMuted: false });
  player.setBackingVolume(7);
  expect(player.getSnapshot().backingVolume).toBe(1);
  // Another band keeps both.
  player.setBackingVolume(0.5);
  player.setBacking(FUNK);
  expect(engine.setBackingMix).toHaveBeenLastCalledWith({ volume: 0.25, drumsMuted: false });
  expect(engine.restartCalls()).toBe(restarts);

  player.dispose();
  const sent = engine.setBackingMix.mock.calls.length;
  player.setBacking(ROCK);
  player.setBackingVolume(1);
  player.setBackingDrumsMuted(true);
  expect(engine.setBackingMix).toHaveBeenCalledTimes(sent);
});
