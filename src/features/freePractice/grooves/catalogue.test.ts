// @vitest-environment node
import * as alphaTab from '@coderline/alphatab';
import { describe, expect, it } from 'vitest';
import { GROOVE_KEY_MAX_LENGTH } from '@/lib/schema';
import { barStartTempos } from '@/features/player/tempo';
import { clickScoreBarCount } from '../clickScore';
import { combinedScoreTex, GROOVES, type Groove } from './catalogue';

function parse(source: string) {
  const importer = new alphaTab.importer.AlphaTexImporter();
  importer.initFromString(source, new alphaTab.Settings());
  try {
    return importer.readScore();
  } finally {
    const { Warning } = alphaTab.importer.alphaTex.AlphaTexDiagnosticsSeverity;
    const diagnostics = [
      ...importer.lexerDiagnostics,
      ...importer.parserDiagnostics,
      ...importer.semanticDiagnostics,
    ];
    expect(diagnostics.filter((d) => d.severity >= Warning).map((d) => d.message)).toEqual([]);
  }
}

function verifySection(score: alphaTab.model.Score, groove: Groove, startIndex: number) {
  const { beatsPerBar, beatUnit } = groove.meter;
  const end = startIndex + groove.bars;
  const tempos = barStartTempos(score);
  const expectedTicks = (960 * 4 * beatsPerBar) / beatUnit;
  for (const bar of score.masterBars.slice(startIndex, end)) {
    expect([bar.timeSignatureNumerator, bar.timeSignatureDenominator]).toEqual([
      beatsPerBar,
      beatUnit,
    ]);
    expect((tempos[bar.index]! * beatUnit) / 4).toBe(groove.bpm);
  }
  for (const track of score.tracks) {
    const bars = track.staves[0]!.bars.slice(startIndex, end);
    expect(bars).toHaveLength(groove.bars);
    for (const bar of bars) {
      const beats = bar.voices[0]!.beats;
      expect(beats.flatMap((b) => b.notes).length).toBeGreaterThan(0);
      expect(
        beats.reduce((ticks, b) => ticks + b.playbackDuration, 0),
        track.name + ' bar ' + (bar.index + 1),
      ).toBe(expectedTicks);
    }
    const notes = bars.map((bar) =>
      bar.voices[0]!.beats.map((b) => [b.playbackDuration, b.notes.map((n) => n.realValue)]),
    );
    expect(notes.at(-1)).not.toEqual(notes[0]);
  }
}

describe('the built-in band', () => {
  it('has a stable, distinct storage key per feel', () => {
    const keys = GROOVES.map((g) => g.key);
    for (const key of keys) {
      expect(key).not.toBe('');
      expect([...key].length).toBeLessThanOrEqual(GROOVE_KEY_MAX_LENGTH);
    }
    expect(new Set(keys).size).toBe(keys.length);
    expect(keys).toEqual(
      expect.arrayContaining([
        'rock',
        'funk',
        'shuffle',
        'blues',
        'pop',
        'reggae',
        'bossa',
        'swing',
      ]),
    );
  });

  it.each(GROOVES)(
    '$name has full bars, a turnaround, a guide and two backing instruments',
    (groove) => {
      const score = parse(groove.alphaTex);
      expect(score.title).toBe(groove.name);
      expect(score.masterBars).toHaveLength(groove.bars);
      expect(groove.bars).toBeGreaterThanOrEqual(8);
      expect(groove.bars).toBeLessThanOrEqual(16);
      expect(score.tracks.map((t) => t.staves[0]!.isPercussion)).toEqual([true, false, false]);
      expect(score.tracks.slice(1).map((t) => t.playbackInfo.program)).toEqual([33, 4]);
      verifySection(score, groove, 0);
    },
  );

  it.each(GROOVES)('$name opens at a pulse a drummer would count it at', ({ bpm, meter }) => {
    // The BPM counts the meter's clicks. A 12/8 is felt in dotted quarters, three clicks each.
    const pulse = meter.beatUnit === 8 ? bpm / 3 : bpm;
    expect(pulse).toBeGreaterThanOrEqual(50);
    expect(pulse).toBeLessThanOrEqual(160);
  });

  it('places the same scores after silent click bars without a spacer or tail', () => {
    const score = parse(combinedScoreTex());
    let start = clickScoreBarCount();
    for (const t of score.tracks) {
      expect(
        t.staves[0]!.bars.slice(0, start).every((b) =>
          b.voices[0]!.beats.every((beat) => beat.isRest),
        ),
      ).toBe(true);
    }
    for (const groove of GROOVES) {
      verifySection(score, groove, start);
      start += groove.bars;
    }
    expect(score.masterBars).toHaveLength(start);
  });
});
