/**
 * Bar numbers and MIDI ticks. alphaTab's tick cache lists master bars in play
 * order (a repeated bar appears once per playthrough), with 0-based indexes.
 */

/** alphaTab's ticks to a quarter note. */
export const TICKS_PER_QUARTER = 960;

/** A tempo that takes effect at a tick, in the file's BPM (quarter notes a minute). */
export interface TempoChange {
  tick: number;
  tempo: number;
}

/** Tick span of one played master bar, as alphaTab's tick cache reports it. */
export interface BarTicks {
  /** 0-based master bar index */
  barIndex: number;
  start: number;
  end: number;
  /**
   * The tempos in force during this playthrough: the one it starts at (at its
   * first tick) and any change inside it, as alphaTab's tick cache lists
   * them. What turns its ticks into time exactly (videoSync.ts, Unit 19).
   * Left out by tests that only need bars.
   */
  tempoChanges?: readonly TempoChange[];
}

export interface TickRange {
  startTick: number;
  endTick: number;
}

/**
 * Tick range covering 1-based bars `startBarNumber..endBarNumber` inclusive.
 * Uses the first playthrough of the start bar, so repeats don't stretch the range.
 * Returns null when either bar doesn't exist or the range is reversed.
 */
export function barRangeToTicks(
  bars: readonly BarTicks[],
  startBarNumber: number,
  endBarNumber: number,
): TickRange | null {
  if (startBarNumber < 1 || endBarNumber < startBarNumber) return null;
  const startPos = bars.findIndex((bar) => bar.barIndex === startBarNumber - 1);
  if (startPos === -1) return null;
  const endBar = bars.slice(startPos).find((bar) => bar.barIndex === endBarNumber - 1);
  const startBar = bars[startPos];
  if (!endBar || !startBar) return null;
  return { startTick: startBar.start, endTick: endBar.end };
}

/** The played bar `tick` falls in (the right playthrough of a repeated bar), or null outside the song. */
export function barAtTick(bars: readonly BarTicks[], tick: number): BarTicks | null {
  return bars.find((bar) => tick >= bar.start && tick < bar.end) ?? null;
}

/** 0-based bar index playing at `tick`, or null outside the song. */
export function barIndexAtTick(bars: readonly BarTicks[], tick: number): number | null {
  return barAtTick(bars, tick)?.barIndex ?? null;
}

/** Tick where 1-based `barNumber` first starts, or null when the bar doesn't exist. */
export function startTickOfBar(bars: readonly BarTicks[], barNumber: number): number | null {
  return bars.find((bar) => bar.barIndex === barNumber - 1)?.start ?? null;
}

/**
 * Tick where 1-based `barNumber` starts inside a tick range: its first
 * playthrough there, which for a repeated bar may not be its first in the
 * song. Null when the bar doesn't play inside the range.
 */
export function startTickOfBarWithin(
  bars: readonly BarTicks[],
  barNumber: number,
  { startTick, endTick }: TickRange,
): number | null {
  const played = bars.find(
    (bar) => bar.barIndex === barNumber - 1 && bar.start >= startTick && bar.start < endTick,
  );
  return played?.start ?? null;
}
