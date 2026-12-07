// The Free practice page's small pure modules (Unit 23): the click score's
// layout, the beat of the bar, the idle stop, where the page opens and how it
// sets its player up. freeTempo.ts and tapTempo.ts have files of their own.
import { describe, expect, it } from 'vitest';
import { DEFAULT_PLAYER_OPTIONS } from '@/features/player/playerOptions';
import type { BarTicks } from '@/features/player/barTicks';
import { beatAtTick } from './clickBeat';
import {
  CLICK_SCORE_BPM,
  clickScoreBarCount,
  clickSectionOf,
  clickSections,
  DEFAULT_FREE_METER,
  FREE_METERS,
  isSameMeter,
  meterLabel,
  offeredMeter,
} from './clickScore';
import { clickScoreBytes, decodeDataUrl } from './clickScoreFile';
import {
  CLICK_SCORE_DRAWN_BARS,
  clickRangeOf,
  FREE_PLAYER_ERROR_MESSAGES,
  freePlayerOptions,
} from './freePlayer';
import { DEFAULT_FREE_SETTING, freeSecondsToday, lastFreeSetting, todayLine } from './freeSetting';
import {
  FREE_PRACTICE_IDLE_MINUTES,
  FREE_PRACTICE_IDLE_MS,
  freePracticeIdleMs,
  idleDeadline,
  IDLE_PAUSED_COPY,
  isIdleAt,
} from './idleStop';

describe('the click score’s layout', () => {
  it('offers 2/4, 3/4, 4/4, 5/4, 6/8 and 7/8, and starts in 4/4', () => {
    expect(FREE_METERS.map(meterLabel)).toEqual(['2/4', '3/4', '4/4', '5/4', '6/8', '7/8']);
    expect(meterLabel(DEFAULT_FREE_METER)).toBe('4/4');
  });

  it('gives each meter its own bars, one section after another', () => {
    expect(
      clickSections().map(({ meter, startBar, endBar }) => [meterLabel(meter), startBar, endBar]),
    ).toEqual([
      ['2/4', 1, 240],
      ['3/4', 241, 400],
      ['4/4', 401, 520],
      ['5/4', 521, 616],
      ['6/8', 617, 696],
      ['7/8', 697, 765],
    ]);
    expect(clickScoreBarCount()).toBe(765);
  });

  it('writes every section so its click is 120 a minute: the x/8 sections at half the quarter tempo', () => {
    expect(CLICK_SCORE_BPM).toBe(120);
    expect(clickSections().map((section) => section.quarterTempo)).toEqual([
      120, 120, 120, 120, 60, 60,
    ]);
  });

  it('finds a meter’s section, and none for a meter it lacks', () => {
    expect(clickSectionOf({ beatsPerBar: 6, beatUnit: 8 })).toMatchObject({
      startBar: 617,
      endBar: 696,
    });
    expect(clickSectionOf({ beatsPerBar: 9, beatUnit: 8 })).toBeNull();
    expect(clickSectionOf({ beatsPerBar: 4, beatUnit: 8 })).toBeNull();
  });

  it('tells meters apart by both numbers', () => {
    expect(isSameMeter({ beatsPerBar: 3, beatUnit: 4 }, { beatsPerBar: 3, beatUnit: 4 })).toBe(
      true,
    );
    expect(isSameMeter({ beatsPerBar: 3, beatUnit: 4 }, { beatsPerBar: 3, beatUnit: 8 })).toBe(
      false,
    );
    expect(offeredMeter({ beatsPerBar: 7, beatUnit: 8 })).toEqual({ beatsPerBar: 7, beatUnit: 8 });
    expect(offeredMeter({ beatsPerBar: 12, beatUnit: 8 })).toBeNull();
  });
});

describe('the click score’s bytes', () => {
  it('are the committed Guitar Pro file, decoded once', () => {
    const bytes = clickScoreBytes();
    // A zip, as every .gp (GP7) file is.
    expect(Array.from(bytes.slice(0, 2))).toEqual([0x50, 0x4b]);
    expect(bytes.length).toBeGreaterThan(1000);
    expect(clickScoreBytes()).toBe(bytes);
  });

  it('decodes a base64 data URL to its bytes', () => {
    expect(Array.from(decodeDataUrl('data:application/octet-stream;base64,AAEC/w=='))).toEqual([
      0, 1, 2, 255,
    ]);
  });
});

describe('beatAtTick', () => {
  // Two bars of 4/4 from tick 0, then one of 7/8 (an eighth is 480 ticks).
  const bars: BarTicks[] = [
    { barIndex: 0, start: 0, end: 3840 },
    { barIndex: 1, start: 3840, end: 7680 },
    { barIndex: 2, start: 7680, end: 11040 },
  ];

  it.each([
    [0, 1],
    [959, 1],
    [960, 2],
    [1920, 3],
    [2880, 4],
    [3839, 4],
    [3840, 1],
    [5000, 2],
  ])('tick %i of a 4/4 bar is beat %i', (tick, beat) => {
    expect(beatAtTick(bars, tick, 4)).toBe(beat);
  });

  it.each([
    [7680, 1],
    [8159, 1],
    [8160, 2],
    [10560, 7],
    [11039, 7],
  ])('tick %i of the 7/8 bar is beat %i', (tick, beat) => {
    expect(beatAtTick(bars, tick, 7)).toBe(beat);
  });

  it('is nothing outside every bar, before the ticks are in, or with no beats to a bar', () => {
    expect(beatAtTick(bars, 11040, 4)).toBeNull();
    expect(beatAtTick(bars, -1, 4)).toBeNull();
    expect(beatAtTick([], 0, 4)).toBeNull();
    expect(beatAtTick(bars, 0, 0)).toBeNull();
    expect(beatAtTick([{ barIndex: 0, start: 10, end: 10 }], 10, 4)).toBeNull();
  });
});

describe('the idle stop', () => {
  const HOUR = 60 * 60 * 1000;

  it('is an hour, and says so', () => {
    expect(FREE_PRACTICE_IDLE_MINUTES).toBe(60);
    expect(FREE_PRACTICE_IDLE_MS).toBe(HOUR);
    expect(IDLE_PAUSED_COPY).toBe('Paused after an hour. Press Play to carry on.');
  });

  it('has no deadline before the click has ever sounded', () => {
    expect(idleDeadline({ soundingSince: null, lastInputAt: null }, HOUR)).toBeNull();
    expect(idleDeadline({ soundingSince: null, lastInputAt: 5000 }, HOUR)).toBeNull();
    expect(isIdleAt(Number.MAX_SAFE_INTEGER, null)).toBe(false);
  });

  it('comes an hour after the click started, when nothing is pressed', () => {
    const deadline = idleDeadline({ soundingSince: 1000, lastInputAt: null }, HOUR);
    expect(deadline).toBe(1000 + HOUR);
    expect(isIdleAt(1000 + HOUR - 1, deadline)).toBe(false);
    expect(isIdleAt(1000 + HOUR, deadline)).toBe(true);
    expect(isIdleAt(1000 + 9 * HOUR, deadline)).toBe(true);
  });

  it('starts again from any press while it plays', () => {
    expect(idleDeadline({ soundingSince: 1000, lastInputAt: 1000 + 40 * 60_000 }, HOUR)).toBe(
      1000 + 40 * 60_000 + HOUR,
    );
  });

  it('counts from the start, not from a press made long before it', () => {
    // The page sat open for hours, then Play was started by something that is no press.
    expect(idleDeadline({ soundingSince: 9 * HOUR, lastInputAt: 1000 }, HOUR)).toBe(10 * HOUR);
  });

  it('a clock set back only makes the wait longer', () => {
    const deadline = idleDeadline({ soundingSince: 5 * HOUR, lastInputAt: null }, HOUR);
    expect(isIdleAt(HOUR, deadline)).toBe(false);
  });

  describe('its length', () => {
    afterEach(() => {
      delete window.__drumPalFreeIdleMs;
    });

    it('is the hour unless a test or QA run has set a shorter one', () => {
      expect(freePracticeIdleMs()).toBe(HOUR);
      window.__drumPalFreeIdleMs = 4000;
      expect(freePracticeIdleMs()).toBe(4000);
    });

    it.each([0, -1, Number.NaN])('ignores an override of %s', (override) => {
      window.__drumPalFreeIdleMs = override;
      expect(freePracticeIdleMs()).toBe(HOUR);
    });
  });
});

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
