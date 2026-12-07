/**
 * The click score behind Free practice (Unit 23): what the metronome plays
 * over. alphaTab writes a metronome only into a score's MIDI, so the page
 * loads a score of rests and never shows it. Pure, and with relative imports
 * only: `npm run click-score` (scripts/generate-click-score.ts) builds the
 * committed file from this module, and the page reads the same layout back.
 *
 * One score holds every meter, a section of bars each, and the page loops the
 * section of the meter chosen (`player.setRange`). So a change of meter is a
 * change of range, live like the speed, and never a new load: nothing stops,
 * and nothing has to be started again.
 *
 * A "beat" here is the meter's own beat, the click: a quarter note in 4/4, an
 * eighth in 6/8. Every section is written so that the click runs at
 * `CLICK_SCORE_BPM` clicks a minute at speed 1 (alphaTab counts tempo in
 * quarter notes, so the x/8 sections are written at half of it). The BPM the
 * page shows is therefore clicks a minute in every meter, and one speed ratio
 * gives one BPM whichever meter is on.
 */

/** A meter the page offers: `beatsPerBar` clicks to a bar, each a `beatUnit`th note. */
export interface FreeMeter {
  beatsPerBar: number;
  beatUnit: number;
}

/** The meters on offer, in the order the page lists them. */
export const FREE_METERS = [
  { beatsPerBar: 2, beatUnit: 4 },
  { beatsPerBar: 3, beatUnit: 4 },
  { beatsPerBar: 4, beatUnit: 4 },
  { beatsPerBar: 5, beatUnit: 4 },
  { beatsPerBar: 6, beatUnit: 8 },
  { beatsPerBar: 7, beatUnit: 8 },
] as const satisfies readonly FreeMeter[];

/** The page's first meter, before any session says otherwise. */
export const DEFAULT_FREE_METER: FreeMeter = { beatsPerBar: 4, beatUnit: 4 };

/** "4/4": how a meter is written, and its value in the page's choice. */
export function meterLabel(meter: FreeMeter): string {
  return `${meter.beatsPerBar}/${meter.beatUnit}`;
}

export function isSameMeter(a: FreeMeter, b: FreeMeter): boolean {
  return a.beatsPerBar === b.beatsPerBar && a.beatUnit === b.beatUnit;
}

/** The offered meter equal to `meter`, or null: a session's meter is only taken up when the page has it. */
export function offeredMeter(meter: FreeMeter): FreeMeter | null {
  return FREE_METERS.find((offered) => isSameMeter(offered, meter)) ?? null;
}

/** Clicks a minute at speed 1, in every section. */
export const CLICK_SCORE_BPM = 120;

/**
 * About how many clicks a section holds before alphaTab loops back to its
 * start. The loop's seam is the one place the click could be heard to
 * hesitate, so sections are long: at 120 BPM this is four minutes between
 * seams, at 240 BPM two.
 */
export const CLICK_SECTION_BEATS = 480;

/** One meter's bars in the click score, 1-based and inclusive, as `player.setRange` takes them. */
export interface ClickSection {
  meter: FreeMeter;
  startBar: number;
  endBar: number;
  /** The tempo the section is written at, in quarter notes a minute. */
  quarterTempo: number;
}

/** The score's sections in order: each meter's bars follow the last meter's. */
export function clickSections(): ClickSection[] {
  const sections: ClickSection[] = [];
  let nextBar = 1;
  for (const meter of FREE_METERS) {
    const bars = Math.ceil(CLICK_SECTION_BEATS / meter.beatsPerBar);
    sections.push({
      meter,
      startBar: nextBar,
      endBar: nextBar + bars - 1,
      // A click is a `beatUnit`th note; alphaTab's tempo counts quarters.
      quarterTempo: (CLICK_SCORE_BPM * 4) / meter.beatUnit,
    });
    nextBar += bars;
  }
  return sections;
}

/** The section of a meter; null for one the score doesn't hold. */
export function clickSectionOf(meter: FreeMeter): ClickSection | null {
  return clickSections().find((section) => isSameMeter(section.meter, meter)) ?? null;
}

/** How many bars the whole score has. */
export function clickScoreBarCount(): number {
  return clickSections().at(-1)?.endBar ?? 0;
}

/**
 * The score as alphaTex, for the generator: one silent percussion track, each
 * section opening with its meter and tempo, every bar a row of rests one
 * click long. Metadata arguments are wrapped in parentheses (AGENTS.md).
 */
export function clickScoreTex(): string {
  const lines = [
    '\\title "Free practice click"',
    '\\track "Click" \\instrument percussion \\clef neutral',
  ];
  for (const { meter, startBar, endBar, quarterTempo } of clickSections()) {
    const rests = Array.from({ length: meter.beatsPerBar }, () => `r.${meter.beatUnit}`).join(' ');
    const bars = Array.from({ length: endBar - startBar + 1 }, () => `${rests} |`);
    lines.push(`\\ts (${meter.beatsPerBar} ${meter.beatUnit}) \\tempo ${quarterTempo}`);
    lines.push(bars.join(' '));
  }
  return lines.join('\n');
}
