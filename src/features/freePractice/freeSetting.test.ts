import { describe, expect, it } from 'vitest';
import { DEFAULT_FREE_METER } from './clickScore';
import { DEFAULT_FREE_SETTING, freeSecondsToday, lastFreeSetting, todayLine } from './freeSetting';

describe('where the page opens', () => {
  const free = (started_at: string, bpm: number, beats_per_bar = 4, beat_unit = 4) => ({
    kind: 'free' as const,
    started_at,
    duration_seconds: 600,
    bpm,
    beats_per_bar,
    beat_unit,
  });
  const loop = (started_at: string) => ({ started_at, duration_seconds: 600 });
  const song = (started_at: string) => ({
    kind: 'song' as const,
    started_at,
    duration_seconds: 600,
  });

  it('is never moved by practice added by hand (Unit 22), which has a day and no BPM', () => {
    const outside = { kind: 'outside' as const, practised_on: '2026-12-09', duration_seconds: 60 };
    expect(lastFreeSetting([outside])).toEqual(DEFAULT_FREE_SETTING);
    expect(lastFreeSetting([free('2026-12-03T10:00:00Z', 104), outside]).bpm).toBe(104);
  });

  it('is 120 in 4/4 the first time, and before the sessions are read', () => {
    expect(DEFAULT_FREE_SETTING).toEqual({ bpm: 120, meter: { beatsPerBar: 4, beatUnit: 4 } });
    expect(lastFreeSetting(undefined)).toEqual(DEFAULT_FREE_SETTING);
    expect(lastFreeSetting([])).toEqual(DEFAULT_FREE_SETTING);
    expect(lastFreeSetting([loop('2026-12-01T10:00:00Z'), song('2026-12-02T10:00:00Z')])).toEqual(
      DEFAULT_FREE_SETTING,
    );
  });

  it('is the BPM and meter of the free session that started last, whatever came after it', () => {
    const sessions = [
      free('2026-12-01T10:00:00Z', 90),
      free('2026-12-03T10:00:00Z', 104, 6, 8),
      loop('2026-12-04T10:00:00Z'),
      song('2026-12-05T10:00:00Z'),
    ];
    expect(lastFreeSetting(sessions)).toEqual({ bpm: 104, meter: { beatsPerBar: 6, beatUnit: 8 } });
  });

  it('is not moved by a drill (Unit 26): its tempo is the drill’s own', () => {
    const drill = (started_at: string, bpm: number) => ({
      ...free(started_at, bpm, 3, 4),
      drill: 'single-paradiddle',
    });
    const alone = { ...free('2026-12-03T10:00:00Z', 104, 6, 8), drill: null };
    expect(lastFreeSetting([alone, drill('2026-12-05T10:00:00Z', 70)])).toEqual({
      bpm: 104,
      meter: { beatsPerBar: 6, beatUnit: 8 },
    });
    expect(lastFreeSetting([drill('2026-12-05T10:00:00Z', 70)])).toEqual(DEFAULT_FREE_SETTING);
  });

  it('goes by when a session started, not by its place in the list', () => {
    const sessions = [free('2026-12-03T10:00:00Z', 104), free('2026-12-01T10:00:00Z', 90)];
    expect(lastFreeSetting(sessions).bpm).toBe(104);
  });

  it('of two that started in the same instant, takes the later in the list', () => {
    const sessions = [free('2026-12-03T10:00:00Z', 104), free('2026-12-03T10:00:00Z', 111)];
    expect(lastFreeSetting(sessions).bpm).toBe(111);
  });

  it('keeps the BPM and falls back to 4/4 for a meter the page doesn’t offer', () => {
    expect(lastFreeSetting([free('2026-12-03T10:00:00Z', 140, 12, 8)])).toEqual({
      bpm: 140,
      meter: DEFAULT_FREE_METER,
    });
  });

  it('brings a BPM outside the page’s bounds to the nearest end', () => {
    expect(lastFreeSetting([free('2026-12-03T10:00:00Z', 300)]).bpm).toBe(240);
    expect(lastFreeSetting([free('2026-12-03T10:00:00Z', 12)]).bpm).toBe(30);
  });
});

describe('today’s line', () => {
  // Built from local dates, so the day is the device's whatever its zone.
  const at = (day: number, hour: number) => new Date(2026, 11, day, hour).toISOString();
  const free = (started_at: string, duration_seconds: number) => ({
    kind: 'free' as const,
    started_at,
    duration_seconds,
    bpm: 120,
    beats_per_bar: 4,
    beat_unit: 4,
  });
  const now = new Date(2026, 11, 6, 18);

  it('adds up the free practice of the local day, and nothing else', () => {
    const sessions = [
      free(at(5, 23), 900),
      free(at(6, 0), 300),
      free(at(6, 17), 420),
      { started_at: at(6, 12), duration_seconds: 5000 },
      { kind: 'song' as const, started_at: at(6, 13), duration_seconds: 7000 },
    ];
    expect(freeSecondsToday(sessions, now)).toBe(720);
    expect(freeSecondsToday(undefined, now)).toBe(0);
    expect(freeSecondsToday([free(at(5, 23), 900)], now)).toBe(0);
  });

  it('counts time on a drill (Unit 26), which is free practice too', () => {
    const drill = { ...free(at(6, 17), 420), drill: 'flam-tap' };
    expect(freeSecondsToday([free(at(6, 0), 300), drill], now)).toBe(720);
  });

  it('never counts practice added by hand today (Unit 22): it was not played to this click', () => {
    const outside = {
      kind: 'outside' as const,
      practised_on: '2026-12-06',
      duration_seconds: 3600,
    };
    expect(freeSecondsToday([outside, free(at(6, 17), 420)], now)).toBe(420);
    expect(freeSecondsToday([outside], now)).toBe(0);
  });

  it.each([
    [720, 'Today: 12 min of free practice'],
    [45, 'Today: <1 min of free practice'],
    [3900, 'Today: 1 h 5 min of free practice'],
  ])('%i seconds reads "%s"', (seconds, line) => {
    expect(todayLine(seconds)).toBe(line);
  });

  it('says nothing before any is logged today', () => {
    expect(todayLine(0)).toBeNull();
  });
});
