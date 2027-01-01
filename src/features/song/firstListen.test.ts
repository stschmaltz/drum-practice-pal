import { listenGate } from './firstListen';

const kit = {
  index: 0,
  name: 'Kit',
  drums: true,
  muted: false,
  percussion: true,
  playable: true,
  hasNotes: true,
};
const bass = {
  index: 1,
  name: 'Bass',
  drums: false,
  muted: false,
  playable: true,
  percussion: false,
};
const mix = {
  status: 'ready',
  tracks: [kit, bass],
  allMuted: false,
  drumsOnly: false,
  songVolume: 1,
} as const;

describe('first listen', () => {
  it('waits for loaded audio, even with track names available', () => {
    expect(listenGate({ ...mix, status: 'loading' })).toBe('waiting');
    expect(listenGate({ ...mix, status: 'error' })).toBe('waiting');
    expect(listenGate(mix)).toBe('ready');
  });
  it('accepts a muted kit for replay but rejects one with zero gain', () => {
    expect(listenGate({ ...mix, tracks: [{ ...kit, muted: true }, bass] })).toBe('ready');
    expect(listenGate({ ...mix, tracks: [{ ...kit, playable: false }, bass] })).toBe('unavailable');
  });
  it('needs a real kit and at least one audible non-percussion track', () => {
    for (const tracks of [
      [kit],
      [kit, { index: 1, name: 'Bass', drums: false, muted: false }],
      [bass],
      [kit, { ...bass, muted: true }],
      [kit, { ...bass, percussion: true }],
      [kit, { ...bass, playable: false }],
      [{ ...kit, percussion: false }, bass],
      [{ ...kit, hasNotes: false }, bass],
    ]) {
      expect(listenGate({ ...mix, tracks })).toBe('unavailable');
    }
  });
  it('asks before overriding a global mute without changing individual choices', () => {
    for (const item of [{ allMuted: true }, { drumsOnly: true }, { songVolume: 0 }]) {
      expect(listenGate({ ...mix, ...item })).toBe('confirm');
      expect(listenGate({ ...mix, ...item, tracks: [kit, { ...bass, muted: true }] })).toBe(
        'unavailable',
      );
    }
  });
});
