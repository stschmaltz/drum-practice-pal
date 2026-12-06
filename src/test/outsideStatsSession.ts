import type { OutsideStatsSession } from '@/features/stats/totals';

let next = 0;

/**
 * Practice added by hand (Unit 22) as the Stats page holds it: a day as
 * Postgres writes a date ("2026-11-04"), never an instant, and its minutes.
 */
export function outsideStatsSession(
  practisedOn: string,
  minutes: number,
  overrides: Partial<OutsideStatsSession> = {},
): OutsideStatsSession {
  next += 1;
  return {
    kind: 'outside',
    id: `outside-${next}`,
    practised_on: practisedOn,
    duration_seconds: minutes * 60,
    note: null,
    created_at: `${practisedOn}T20:00:00.000Z`,
    ...overrides,
  };
}
