import { describe, expect, it } from 'vitest';
import { DEFAULT_PLAYER_OPTIONS } from '@/features/player/playerOptions';
import {
  CLICK_SCORE_DRAWN_BARS,
  clickRangeOf,
  FREE_PLAYER_ERROR_MESSAGES,
  freePlayerOptions,
} from './freePlayer';

describe('how the page sets its player up', () => {
  it('keeps the account’s metronome volume and sounds, at the page’s BPM', () => {
    const options = freePlayerOptions(
      {
        ...DEFAULT_PLAYER_OPTIONS,
        metronomeVolume: 0.35,
        metronomeVoice: { sound: 'cowbell', accent: true, accentSound: 'claves', subdivision: 2 },
      },
      90,
    );
    expect(options).toMatchObject({
      speedRatio: 0.75,
      metronomeVolume: 0.35,
      metronomeVoice: { sound: 'cowbell', accent: true, accentSound: 'claves', subdivision: 2 },
    });
  });

  it('always has the metronome on and no count-in, whatever the account’s settings', () => {
    const options = freePlayerOptions(
      {
        ...DEFAULT_PLAYER_OPTIONS,
        metronomeOn: false,
        countInBars: 2,
        countInMode: 'every_repeat',
        drumsMuted: true,
      },
      120,
    );
    expect(options).toMatchObject({ metronomeOn: true, countInBars: 0, drumsMuted: false });
  });

  it('loops the section of the meter chosen, and draws one bar of the score nobody sees', () => {
    expect(clickRangeOf({ beatsPerBar: 4, beatUnit: 4 })).toEqual({ startBar: 401, endBar: 520 });
    expect(clickRangeOf({ beatsPerBar: 11, beatUnit: 8 })).toBeNull();
    expect(CLICK_SCORE_DRAWN_BARS).toEqual({ startBar: 1, endBar: 1 });
  });

  it('says its failures without a song to reload or upload', () => {
    for (const message of Object.values(FREE_PLAYER_ERROR_MESSAGES)) {
      expect(message).not.toMatch(/song|upload/i);
    }
  });
});
