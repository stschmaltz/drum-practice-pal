import { describe, expect, it } from 'vitest';
import { DEFAULT_PLAYER_OPTIONS } from '@/features/player/playerOptions';
import { initialPlayerSnapshot } from '@/features/player/PlayerService';
import type { FreeSession } from '@/features/practice/freeSessions';
import { GROOVES } from './grooves/catalogue';
import {
  backingSetting,
  clickSetting,
  grooveLabel,
  limitTempo,
  practiceIsSilent,
  practiceSetupKey,
  resumeSetting,
} from './backing';

const blues = GROOVES.find((g) => g.key === 'blues')!;
const swing = GROOVES.find((g) => g.key === 'swing')!;
const row = (groove: string | null, bpm: number): FreeSession => ({
  kind: 'free',
  practice_id: 'practice',
  id: 'session',
  started_at: '2026-12-31T00:00:00Z',
  duration_seconds: 60,
  bpm,
  beats_per_bar: 4,
  beat_unit: 4,
  groove,
});

describe('backing tempo and recall', () => {
  it('keeps every tempo in range for the player and database', () => {
    expect([limitTempo(-1, swing), limitTempo(500, swing)]).toEqual([35, 240]);
    expect([limitTempo(-1, blues), limitTempo(500, blues)]).toEqual([45, 240]);
    for (const groove of GROOVES) {
      for (const entered of [0, 33.9, groove.bpm, 244, Infinity, NaN]) {
        const bpm = limitTempo(entered, groove);
        expect(Number.isInteger(bpm)).toBe(true);
        expect(bpm).toBeGreaterThanOrEqual(30);
        expect(bpm).toBeLessThanOrEqual(240);
        expect(bpm / groove.bpm).toBeGreaterThanOrEqual(0.25);
        expect(bpm / groove.bpm).toBeLessThanOrEqual(2);
      }
    }
  });
  it('keeps the last sounding click even inside a session mostly played to a band', () => {
    const history = [
      row('swing', 200),
      {
        ...row('blues', 112),
        last_click_bpm: 94,
        last_click_beats_per_bar: 3,
        last_click_beat_unit: 4,
      },
      row(null, 70),
    ];
    expect(resumeSetting(history, true)).toMatchObject({ bpm: 200, groove: swing });
    expect(clickSetting(history)).toEqual({ bpm: 94, meter: { beatsPerBar: 3, beatUnit: 4 } });
    expect(backingSetting(blues, history)).toEqual({ bpm: 112, meter: blues.meter, groove: blues });
    expect(backingSetting(blues, []).bpm).toBe(180);
    expect(resumeSetting(history, false)).toEqual(clickSetting(history));
  });
  it('resumes the latest matching click without crossing meters or taking the band tempo', () => {
    const four = row(null, 102);
    const three = { ...row(null, 88), beats_per_bar: 3 };
    const history = [
      { ...four, last_click_bpm: 85, last_click_beats_per_bar: 3, last_click_beat_unit: 4 },
      three,
    ];
    expect(resumeSetting(history, true, practiceSetupKey(four))).toEqual({
      bpm: 102,
      meter: { beatsPerBar: 4, beatUnit: 4 },
    });
    expect(resumeSetting(history, true, practiceSetupKey(three))).toEqual({
      bpm: 85,
      meter: { beatsPerBar: 3, beatUnit: 4 },
    });
    const mixed = [{ ...history[0]!, groove: 'rock' }, three];
    expect(resumeSetting(mixed, true, practiceSetupKey(three)).bpm).toBe(85);
    expect(resumeSetting(mixed, false, practiceSetupKey(mixed[0]!)).bpm).toBe(85);
    expect(resumeSetting(mixed, true, 'gone')).toEqual(resumeSetting(mixed, true));
  });
  it('keeps a retired review backing on the safe click, even with a different band played recently', () => {
    const retired = row('retired', 185);
    const history = [row('rock', 120), retired, row(null, 92)];
    expect(resumeSetting(history, true, practiceSetupKey(retired))).toEqual(clickSetting(history));
  });
  it('uses a safe click for a retired key, never its band tempo', () => {
    expect(grooveLabel('missing')).toBe('A groove no longer in the app');
    expect(resumeSetting([row('missing', 240), row(null, 92)], true).bpm).toBe(92);
    expect(resumeSetting([row('missing', 240)], true).bpm).toBe(120);
    expect(backingSetting(blues, [row('blues', 300)]).bpm).toBe(240);
  });
  it('counts an audible band alone and refuses every silent mix', () => {
    const snapshot = {
      ...initialPlayerSnapshot(0, DEFAULT_PLAYER_OPTIONS),
      metronomeOn: false,
      tracks: [
        { index: 0, name: 'Kit', drums: true, muted: true },
        { index: 1, name: 'Bass', drums: false, muted: false },
      ],
    };
    expect(practiceIsSilent(snapshot, true)).toBe(false);
    expect(practiceIsSilent(snapshot, false)).toBe(true);
    expect(practiceIsSilent({ ...snapshot, songVolume: 0 }, true)).toBe(true);
    expect(practiceIsSilent({ ...snapshot, allMuted: true }, true)).toBe(true);
    expect(practiceIsSilent({ ...snapshot, metronomeOn: true, allMuted: true }, true)).toBe(false);
    const muted = snapshot.tracks.map((t) => ({ ...t, muted: true }));
    expect(practiceIsSilent({ ...snapshot, tracks: muted }, true)).toBe(true);
    expect(practiceIsSilent({ ...snapshot, drumsOnly: true, drumsMuted: false }, true)).toBe(false);
  });
});
