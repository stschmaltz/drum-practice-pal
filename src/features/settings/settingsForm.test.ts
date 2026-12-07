import {
  SETTINGS_FIELDS,
  SETTINGS_SELECT,
  WEEK_START_CHOICES,
  changedSettings,
  percentToVolume,
  validateSettings,
  volumeToPercent,
  type Settings,
} from './settingsForm';
import { isWeekStartDay } from '@/lib/schema';

const defaults: Settings = {
  metronome_on: true,
  metronome_volume: 0.8,
  count_in_bars: 0,
  count_in_mode: 'start',
  metronome_sound: 'click',
  metronome_accent: true,
  metronome_accent_sound: 'click',
  metronome_subdivision: 1,
  drums_muted_default: false,
  week_starts_on: 1,
};

describe('validateSettings', () => {
  it('accepts the DB defaults', () => {
    expect(validateSettings(defaults)).toEqual({});
  });

  it('accepts the volume and count-in limits', () => {
    expect(validateSettings({ ...defaults, metronome_volume: 0, count_in_bars: 2 })).toEqual({});
    expect(
      validateSettings({ ...defaults, metronome_volume: 1, count_in_mode: 'every_repeat' }),
    ).toEqual({});
  });

  it.each([-0.01, 1.01, Number.NaN])('rejects volume %s', (volume) => {
    expect(validateSettings({ ...defaults, metronome_volume: volume })).toEqual({
      metronome_volume: 'Volume must be between 0% and 100%.',
    });
  });

  it.each([-1, 3, 1.5])('rejects %s count-in bars', (bars) => {
    expect(validateSettings({ ...defaults, count_in_bars: bars })).toHaveProperty('count_in_bars');
  });

  it('rejects an unknown count-in mode', () => {
    const settings = { ...defaults, count_in_mode: 'sometimes' } as unknown as Settings;
    expect(validateSettings(settings)).toHaveProperty('count_in_mode');
  });
});

describe('changedSettings', () => {
  it('is empty when nothing changed', () => {
    expect(changedSettings(defaults, { ...defaults })).toEqual({});
  });

  it('includes only the changed fields, false and 0 included', () => {
    const saved = { ...defaults, metronome_on: true, count_in_bars: 2 };
    expect(
      changedSettings(saved, {
        ...saved,
        metronome_on: false,
        count_in_bars: 0,
        metronome_volume: 0.8,
      }),
    ).toEqual({ metronome_on: false, count_in_bars: 0 });
  });
});

describe('volume percent', () => {
  it.each([
    [0, 0],
    [0.8, 80],
    [1, 100],
    [0.333, 33],
  ])('%s is %i%%', (volume, percent) => {
    expect(volumeToPercent(volume)).toBe(percent);
  });

  it.each([
    [0, 0],
    [80, 0.8],
    [100, 1],
    [33.4, 0.33],
  ])('%s%% is %s', (percent, volume) => {
    expect(percentToVolume(percent)).toBe(volume);
  });
});

it('SETTINGS_SELECT lists exactly SETTINGS_FIELDS', () => {
  expect(SETTINGS_SELECT.split(', ')).toEqual([...SETTINGS_FIELDS]);
});

describe('the day the week starts on', () => {
  it('offers days the column takes, Monday first', () => {
    expect(WEEK_START_CHOICES[0]).toBe(1);
    expect(new Set(WEEK_START_CHOICES).size).toBe(WEEK_START_CHOICES.length);
    for (const day of WEEK_START_CHOICES) expect(isWeekStartDay(day)).toBe(true);
  });

  it.each([-1, 7, 1.5])('refuses %j, which is not a day', (day) => {
    expect(validateSettings({ ...defaults, week_starts_on: day })).toEqual({
      week_starts_on: 'Choose the day your week starts on.',
    });
  });

  it.each([0, 1, 6])('takes %i', (day) => {
    expect(validateSettings({ ...defaults, week_starts_on: day })).toEqual({});
  });

  it('is sent alone when it alone changed', () => {
    expect(changedSettings(defaults, { ...defaults, week_starts_on: 0 })).toEqual({
      week_starts_on: 0,
    });
  });
});
