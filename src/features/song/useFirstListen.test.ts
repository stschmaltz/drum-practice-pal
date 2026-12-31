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
    { percussion: false, playable: true },
    { percussion: true, playable: true },
    { percussion: false, playable: true },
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
