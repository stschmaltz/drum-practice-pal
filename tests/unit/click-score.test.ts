// @vitest-environment node
// Unit 23: the click score Free practice plays its metronome over. The file is
// committed (src/features/freePractice/click.gp, built by `npm run click-score`)
// and the page reads its layout from clickScore.ts, so this is what keeps the
// two in step: every section's bars, meter and tempo as alphaTab reads them back.
import { fileURLToPath } from 'node:url';
import * as alphaTab from '@coderline/alphatab';
import {
  CLICK_SCORE_BPM,
  CLICK_SECTION_BEATS,
  clickScoreBarCount,
  clickScoreTex,
  clickSections,
  FREE_METERS,
} from '../../src/features/freePractice/clickScore.ts';
import { barMeters } from '../../src/features/player/countIn.ts';
import { barRangeToTicks } from '../../src/features/player/barTicks.ts';
import { barStartTempos } from '../../src/features/player/tempo.ts';
import { drumTrackIndex, loadScoreFile, playedBars } from './score-helpers.ts';

const file = fileURLToPath(new URL('../../src/features/freePractice/click.gp', import.meta.url));
const score = loadScoreFile(file);
const sections = clickSections();
/** alphaTab's ticks to a quarter note. */
const QUARTER_TICKS = 960;

describe('the click score file', () => {
  it('has every section the page loops, end to end, and nothing else', () => {
    expect(sections.map((section) => section.meter)).toEqual([...FREE_METERS]);
    expect(sections[0]!.startBar).toBe(1);
    for (const [index, section] of sections.entries()) {
      const next = sections[index + 1];
      if (next) expect(next.startBar).toBe(section.endBar + 1);
    }
    expect(score.masterBars).toHaveLength(clickScoreBarCount());
    expect(score.masterBars).toHaveLength(sections.at(-1)!.endBar);
  });

  it.each(sections)(
    'bars $startBar to $endBar are in $meter.beatsPerBar/$meter.beatUnit',
    ({ meter, startBar, endBar }) => {
      const meters = barMeters(score).slice(startBar - 1, endBar);
      expect(meters).toHaveLength(endBar - startBar + 1);
      expect(
        meters.every(
          (each) => each.beats === meter.beatsPerBar && each.beatValue === meter.beatUnit,
        ),
      ).toBe(true);
    },
  );

  it.each(sections)(
    'bars $startBar to $endBar click at 120 a minute at speed 1 (quarter tempo $quarterTempo)',
    ({ meter, startBar, endBar, quarterTempo }) => {
      const tempos = barStartTempos(score).slice(startBar - 1, endBar);
      expect(new Set(tempos)).toEqual(new Set([quarterTempo]));
      // A click is one beat of the meter; alphaTab's tempo counts quarter notes.
      expect((quarterTempo * meter.beatUnit) / 4).toBe(CLICK_SCORE_BPM);
    },
  );

  it.each(sections)(
    'the section in $meter.beatsPerBar/$meter.beatUnit holds about the beats it should, in whole bars',
    ({ meter, startBar, endBar }) => {
      const beats = (endBar - startBar + 1) * meter.beatsPerBar;
      expect(beats).toBeGreaterThanOrEqual(CLICK_SECTION_BEATS);
      expect(beats).toBeLessThan(CLICK_SECTION_BEATS + meter.beatsPerBar);
    },
  );

  it('plays each bar once, each as long as its beats, so a section is one unbroken range', () => {
    const bars = playedBars(score);
    // No repeats: play order is bar order.
    expect(bars.map((bar) => bar.barIndex)).toEqual(score.masterBars.map((_, index) => index));
    for (const { meter, startBar, endBar } of sections) {
      const beatTicks = (QUARTER_TICKS * 4) / meter.beatUnit;
      const range = barRangeToTicks(bars, startBar, endBar);
      expect(range).not.toBeNull();
      expect(range!.endTick - range!.startTick).toBe(
        (endBar - startBar + 1) * meter.beatsPerBar * beatTicks,
      );
      for (const bar of bars.slice(startBar - 1, endBar)) {
        expect(bar.end - bar.start).toBe(meter.beatsPerBar * beatTicks);
      }
    }
  });

  it('is rests and nothing else: one track, no note in any bar', () => {
    expect(score.tracks).toHaveLength(1);
    const beats = score.tracks[0]!.staves[0]!.bars.flatMap((bar) =>
      bar.voices.flatMap((voice) => voice.beats),
    );
    expect(beats.length).toBeGreaterThan(0);
    expect(beats.every((beat) => beat.isRest && beat.notes.length === 0)).toBe(true);
    // A percussion track, as its alphaTex asks: the page passes no drum track all the same.
    expect(drumTrackIndex(score)).toBe(0);
  });

  it('is what `npm run click-score` would write from clickScore.ts today', () => {
    const settings = new alphaTab.Settings();
    const importer = new alphaTab.importer.AlphaTexImporter();
    importer.initFromString(clickScoreTex(), settings);
    const fresh = importer.readScore();
    const { Warning } = alphaTab.importer.alphaTex.AlphaTexDiagnosticsSeverity;
    const warnings = [
      ...importer.lexerDiagnostics,
      ...importer.parserDiagnostics,
      ...importer.semanticDiagnostics,
    ].filter((diagnostic) => diagnostic.severity >= Warning);
    expect(warnings).toEqual([]);

    expect(barMeters(fresh)).toEqual(barMeters(score));
    expect(barStartTempos(fresh)).toEqual(barStartTempos(score));
  });
});
