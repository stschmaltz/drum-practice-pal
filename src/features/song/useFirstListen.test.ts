import { act, renderHook } from '@testing-library/react';
import { PlayerService } from '@/features/player/PlayerService';
import { DEFAULT_PLAYER_OPTIONS } from '@/features/player/playerOptions';
import { FakePlayerEngine } from '@/test/fakePlayerEngine';
import { useFirstListen } from './useFirstListen';

it('restores a temporary mix once after StrictMode remount and an exit during start', () => {
  const engine = new FakePlayerEngine();
  const player = new PlayerService(engine, { drumTrackIndex: 1, options: DEFAULT_PLAYER_OPTIONS });
  player.load(new Uint8Array([1]));
  engine.finishLoading();
  engine.fire('trackPlayback', [
    { percussion: false, playable: true, hasNotes: true },
    { percussion: true, playable: true, hasNotes: true },
    { percussion: false, playable: true, hasNotes: true },
  ]);
  player.setTrackMuted(0, true);
  player.setDrumsOnly(true);
  player.setAllMuted(true);
  const prior = player.getSnapshot();
  const { result, unmount } = renderHook(() => useFirstListen(true, player), {
    reactStrictMode: true,
  });
  try {
    act(() => {
      result.current.accept();
      result.current.toggle();
    });
    expect(engine.soundingTracks()).toEqual([2]);
    expect(engine.play).toHaveBeenCalledTimes(1);
    unmount();
    expect(engine.pause).toHaveBeenCalledTimes(1);
    expect(player.getSnapshot()).toEqual(prior);
    engine.fire('stateChanged', { playing: true });
    expect(engine.sounding).toBe(false);
    expect(player.getSnapshot()).toEqual(prior);
  } finally {
    player.dispose();
  }
});

it('rechecks the mix and current loop before acting on stale play and replay presses', () => {
  const engine = new FakePlayerEngine();
  const player = new PlayerService(engine, { drumTrackIndex: 1, options: DEFAULT_PLAYER_OPTIONS });
  player.load(new Uint8Array([1]));
  engine.finishLoading();
  engine.fire('trackPlayback', [
    { percussion: false, playable: true, hasNotes: true },
    { percussion: true, playable: true, hasNotes: true },
    { percussion: true, playable: true, hasNotes: true },
  ]);
  const { result, unmount } = renderHook(() => useFirstListen(true, player));
  try {
    const stalePlay = result.current.toggle;
    player.setTrackMuted(0, true);
    act(stalePlay);
    expect(engine.play).not.toHaveBeenCalled();
    expect(engine.soundingTracks()).toEqual([1, 2]);
    player.setTrackMuted(0, false);
    act(stalePlay);
    expect(engine.soundingTracks()).toEqual([0]);
    act(result.current.reveal);
    expect(engine.soundingTracks()).toEqual([0, 1, 2]);
    const staleReplay = result.current.replay;
    player.setRange({ startBar: 1, endBar: 4 });
    player.setAllMuted(true);
    act(() => {
      staleReplay();
    });
    expect(engine.seek).not.toHaveBeenCalled();
    expect(engine.soundingTracks()).toEqual([]);
    expect(engine.play).toHaveBeenCalledTimes(1);
  } finally {
    unmount();
    player.dispose();
  }
});
