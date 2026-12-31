/**
 * What a drill is (Unit 33). Pure types, shared by the catalogue (the
 * content), the generator that writes each drill's Guitar Pro file, and the
 * screens. Relative imports only: the generator runs these modules under node.
 */

/** The groups of the list, in the order it draws them. */
export const DRILL_GROUPS = [
  { key: 'hands', name: 'Hand builders' },
  { key: 'bursts', name: 'Singles and bursts' },
  { key: 'doubles', name: 'Doubles and diddle grids' },
  { key: 'accents', name: 'Accents and taps' },
  { key: 'timing', name: 'Timing' },
  { key: 'kit', name: 'Around the kit' },
  { key: 'rolls', name: 'Roll rudiments' },
  { key: 'diddles', name: 'Diddle rudiments' },
  { key: 'flams', name: 'Flam rudiments' },
  { key: 'drags', name: 'Drag rudiments' },
] as const;

export type DrillGroupKey = (typeof DRILL_GROUPS)[number]['key'];

export interface Drill {
  /**
   * Its id for good: stored on sessions (`free_sessions.drill`) and in the
   * address. Lower case, digits and hyphens, at most 64 characters. Never
   * renamed or reused once shipped.
   */
  key: string;
  name: string;
  group: DrillGroupKey;
  /** What it trains, in a line: the list's second line. */
  trains: string;
  /** How to play it, in one to three short sentences: on the drill's screen. */
  how: string;
  /** Quarter notes a minute to begin at, before there is a last time. 30 to 240. */
  startBpm: number;
  /** Beats in a bar; every drill is over 4, so a click is a quarter note. */
  beatsPerBar: 2 | 3 | 4 | 5;
  /**
   * Its bars as alphaTex, one string a bar with no closing bar line. Played
   * and drawn in this order, then round again.
   */
  bars: readonly string[];
}

/** The tempo every drill's file is written at; the BPM set is a ratio over it (`ratioOfBpm`). */
export const DRILL_SCORE_BPM = 120;
