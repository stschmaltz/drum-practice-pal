import type { RecordingStatus } from './recordingPlayer';
import { showsVideoFrame } from './recordingGate';

describe('showsVideoFrame', () => {
  it.each<[string, { online: boolean; loaded: boolean; status: RecordingStatus }, boolean]>([
    ['online, nothing loaded yet', { online: true, loaded: false, status: 'loading' }, true],
    ['online, loaded', { online: true, loaded: true, status: 'ready' }, true],
    // A video that refused, or whose player was blocked, still shows what YouTube says of it.
    [
      'online, its player out of reach',
      { online: true, loaded: true, status: 'unavailable' },
      true,
    ],
    ['offline, never loaded', { online: false, loaded: false, status: 'loading' }, false],
    // A player that answered for a frame that never said it loaded: not enough to keep it.
    ['offline, not loaded, player ready', { online: false, loaded: false, status: 'ready' }, false],
    ['offline, loaded, player ready', { online: false, loaded: true, status: 'ready' }, true],
    // The player's script is slow or blocked late; the video itself is in the frame.
    [
      'offline, loaded, player not yet answering',
      { online: false, loaded: true, status: 'loading' },
      true,
    ],
    [
      'offline, loaded, player out of reach',
      { online: false, loaded: true, status: 'unavailable' },
      false,
    ],
  ])('%s', (_, state, shown) => {
    expect(showsVideoFrame(state)).toBe(shown);
  });
});
