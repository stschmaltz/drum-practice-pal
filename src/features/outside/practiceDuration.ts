/**
 * A typed length of practice, for the "Add practice" form (Unit 22). Pure.
 * Takes whole minutes ("90"), hours and minutes ("1h 30", "1h30m", "1 h 30 min",
 * "2h"), minutes with their unit ("45m", "45 min") and a clock ("1:30").
 * Refused, never clamped, when it is no time at all, under a minute, or more
 * than a day (outside_practice.minutes is 1 to 1440).
 */
import { OUTSIDE_MINUTES_MAX, OUTSIDE_MINUTES_MIN } from '@/lib/schema';

export type DurationRefusal = 'empty' | 'notATime' | 'tooShort' | 'tooLong';

export type ParsedDuration = { ok: true; minutes: number } | { ok: false; reason: DurationRefusal };

/** What each refusal says, in the form under the field. */
export const DURATION_COPY: Record<DurationRefusal, string> = {
  empty: 'Choose how long, or type a time.',
  notATime: 'Type a time like 90, 1h 30 or 1:30.',
  tooShort: 'Add a minute or more.',
  tooLong: 'Add a day or less (24 h at most).',
};

const HOURS_AND_MINUTES =
  /^(?:(\d+)\s*(?:h|hr|hrs|hour|hours))?\s*(?:(\d+)\s*(?:m|min|mins|minute|minutes)?)?$/;
const MINUTES_ONLY = /^(\d+)\s*(?:m|min|mins|minute|minutes)?$/;
const CLOCK = /^(\d+):([0-5]\d)$/;

export function parsePracticeDuration(text: string): ParsedDuration {
  const typed = text.trim().toLowerCase();
  if (typed === '') return { ok: false, reason: 'empty' };
  const minutes = minutesOf(typed);
  if (minutes === null) return { ok: false, reason: 'notATime' };
  if (minutes < OUTSIDE_MINUTES_MIN) return { ok: false, reason: 'tooShort' };
  if (minutes > OUTSIDE_MINUTES_MAX) return { ok: false, reason: 'tooLong' };
  return { ok: true, minutes };
}

function minutesOf(typed: string): number | null {
  const clock = CLOCK.exec(typed);
  if (clock) return Number(clock[1]) * 60 + Number(clock[2]);
  const plain = MINUTES_ONLY.exec(typed);
  if (plain) return Number(plain[1]);
  const parts = HOURS_AND_MINUTES.exec(typed);
  // The hours are what tells this shape from MINUTES_ONLY; without them it is no time.
  if (!parts || parts[1] === undefined) return null;
  const minutes = parts[2] === undefined ? 0 : Number(parts[2]);
  // "1h 90" would be read as 2 h 30 by some and refused by others: minutes after hours stay under an hour.
  if (minutes >= 60) return null;
  return Number(parts[1]) * 60 + minutes;
}
