import { describe, expect, it } from 'vitest';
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
