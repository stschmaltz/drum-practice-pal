// @vitest-environment node
// What the seed would write for practice added by hand (Unit 22), checked without the
// local stack, as src/features/recordings/seedData.test.ts does for links.
import { seedOutsideRows, seedUsers } from '../../../scripts/seed-data';
import { OUTSIDE_MINUTES_MAX, OUTSIDE_MINUTES_MIN, OUTSIDE_NOTE_MAX_LENGTH } from '@/lib/schema';

const demo = seedUsers.find((user) => user.email === 'demo@drumpal.test');

describe('seed data, practice outside the app', () => {
  it('gives the demo user some', () => {
    expect(demo!.outside?.length ?? 0).toBeGreaterThan(0);
  });

  it('writes each day as a local date, counted back on the calendar', () => {
    const rows = seedOutsideRows(
      'user-1',
      [{ daysAgo: 1, minutes: 10, note: null }],
      new Date(2027, 0, 1, 0, 30),
    );
    expect(rows).toEqual([
      { user_id: 'user-1', practised_on: '2026-12-31', minutes: 10, note: null },
    ]);
  });

  it('keeps every entry inside the table’s checks, and shorter than the seed’s longest session', () => {
    for (const entry of demo!.outside ?? []) {
      expect(entry.minutes).toBeGreaterThanOrEqual(OUTSIDE_MINUTES_MIN);
      expect(entry.minutes).toBeLessThanOrEqual(Math.min(OUTSIDE_MINUTES_MAX, 13));
      expect(entry.daysAgo).toBeGreaterThanOrEqual(0);
      expect((entry.note ?? 'x').length).toBeLessThanOrEqual(OUTSIDE_NOTE_MAX_LENGTH);
    }
  });
});
