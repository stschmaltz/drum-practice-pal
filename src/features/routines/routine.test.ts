import { describe, expect, it } from 'vitest';
import type { FreeSession } from '@/features/practice/freeSessions';
import { DEFAULT_FREE_SETTING } from '@/features/freePractice/freeSetting';
import { resolveStep, timerLabel, type RoutineStep } from './routine';

const step: RoutineStep = {
  id: '1',
  practiceId: 'a',
  label: 'Doubles',
  grooveKey: null,
  meter: { beatsPerBar: 3, beatUnit: 4 },
  suggestedBpm: 80,
  minutes: 5,
  cue: '',
};
const row: FreeSession = {
  kind: 'free',
  id: 's',
  started_at: '2027-01-01',
  duration_seconds: 40,
  practice_id: 'a',
  bpm: 90,
  beats_per_bar: 4,
  beat_unit: 4,
  last_click_bpm: 99,
  last_click_beats_per_bar: 6,
  last_click_beat_unit: 8,
};

describe('routine settings', () => {
  it('keeps the explicit meter while using the last sounding click from the correct practice', () => {
    const match = resolveStep(
      step,
      [{ ...row, practice_id: 'b', last_click_bpm: 132 }, row],
      DEFAULT_FREE_SETTING,
      true,
    );
    expect(match?.setting).toEqual({ bpm: 99, meter: step.meter });
    expect(step.suggestedBpm).toBe(80);
    expect(resolveStep(step, [], DEFAULT_FREE_SETTING, true)?.setting.bpm).toBe(80);
    expect(
      resolveStep({ ...step, suggestedBpm: null }, [], DEFAULT_FREE_SETTING, true)?.setting.bpm,
    ).toBe(120);
  });
  it('keeps groove tempo separate and refuses missing or unavailable backing', () => {
    const band = { ...step, grooveKey: 'rock' };
    expect(resolveStep(band, [row], DEFAULT_FREE_SETTING, true)?.setting.bpm).not.toBe(99);
    expect(
      resolveStep(band, [{ ...row, groove: 'rock', bpm: 109 }], DEFAULT_FREE_SETTING, true)?.setting
        .bpm,
    ).toBe(109);
    expect(resolveStep(band, [], DEFAULT_FREE_SETTING, false)).toBeNull();
    expect(
      resolveStep({ ...band, grooveKey: 'removed' }, [], DEFAULT_FREE_SETTING, true),
    ).toBeNull();
    expect(
      resolveStep(
        step,
        [{ ...row, groove: 'rock', last_click_bpm: null }],
        DEFAULT_FREE_SETTING,
        true,
      )?.setting.bpm,
    ).toBe(80);
  });
  it('keeps the current click across a backing only within its own practice', () => {
    const click = { bpm: 113, meter: step.meter };
    const band = { ...step, grooveKey: 'rock' };
    const same = resolveStep(band, [], click, true, 'a')!;
    expect(same.setting.previousClick).toEqual(click);
    const changed = resolveStep({ ...band, practiceId: 'b' }, [], same.setting, true, 'a')!;
    expect(changed.setting.previousClick).toBeUndefined();
  });

  it('rounds up to zero and stays there across an overrun', () => {
    expect(timerLabel(5, -500)).toBe('5:00');
    expect(timerLabel(5, 299_999)).toBe('0:01');
    expect(timerLabel(5, 300_000)).toBe('Time up');
    expect(timerLabel(5, 500_000)).toBe('Time up');
    expect(timerLabel(null, 100)).toBe('Untimed');
  });
});
