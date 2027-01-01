import { expect, it, vi, beforeEach } from 'vitest';
import { queryResult, resetFakeSupabase } from '@/test/fakeSupabase';
import {
  practiceRows,
  recallSetting,
  practiceName,
  matchingPractice,
  PRACTICE_FIELDS,
  PRACTICE_SELECT,
  recentPractices,
} from './freePractices';
import { createPractice, fetchPractices } from './freePracticesApi';
vi.mock('@/lib/supabase', async () => (await import('@/test/fakeSupabase')).fakeSupabaseModule);
beforeEach(resetFakeSupabase);
it('selects the declared columns', () =>
  expect(PRACTICE_SELECT.split(', ')).toEqual(PRACTICE_FIELDS));
const row = { id: 'winner', name: 'Doubles', created_at: '2026-12-31', last_practiced_at: null };
const session = {
  kind: 'free' as const,
  practice_id: 'winner',
  id: 's',
  bpm: 100,
  beats_per_bar: 4,
  beat_unit: 4,
  last_click_bpm: 130,
  last_click_beats_per_bar: 6,
  last_click_beat_unit: 8,
  started_at: '2026-12-31',
  duration_seconds: 540,
};
it('recalls the last sounding setting and falls back to working BPM for a legacy row', () => {
  expect(recallSetting(session)).toEqual({ bpm: 130, meter: { beatsPerBar: 6, beatUnit: 8 } });
  expect(recallSetting({ ...session, last_click_bpm: null })).toEqual({
    bpm: 100,
    meter: { beatsPerBar: 4, beatUnit: 4 },
  });
});
it('does not double count a session in transit or let an older replay displace the last click', () => {
  const old = { ...session, id: 'other', started_at: '2026-12-29' };
  const rows = practiceRows([session], [old, session]);
  expect(rows).toEqual([session, old]);
  expect(recentPractices([{ ...row, id: 'second' }, row], rows)[0]).toEqual(row);
});
it('leaves drills (Unit 33) out, read back or still queued: no name, opening or history here is theirs', () => {
  const alone = { ...session, id: 'alone', drill: null };
  const drill = { ...session, practice_id: null, drill: 'flam-tap', started_at: '2027-01-01' };
  const rows = practiceRows(
    [session, alone, { ...drill, id: 'read' }],
    [{ ...drill, id: 'queued' }],
  );
  expect(rows.map((kept) => kept.id).sort()).toEqual(['alone', 's']);
});
it('matches trimmed names, rejects a blank and a 61-character name', () => {
  expect(matchingPractice([row], ' dOUBLES ')).toEqual(row);
  expect(practiceName('  ')).toBeNull();
  expect(practiceName('a'.repeat(61))).toBeNull();
  expect(practiceName('a'.repeat(60))).toHaveLength(60);
});
it('resolves the owning row on a race, never invents one', async () => {
  const conflict = { error: { code: '23505', message: 'conflict' }, data: null };
  queryResult.mockResolvedValueOnce(conflict).mockResolvedValueOnce({ data: [row], error: null });
  await expect(createPractice('me', 'loser', 'doubles')).resolves.toEqual(row);
  queryResult.mockResolvedValueOnce(conflict).mockResolvedValueOnce({ data: [], error: null });
  await expect(createPractice('me', 'loser', 'doubles')).rejects.toBeDefined();
});
it('disables the UI for a missing table, leaves permission failures visible', async () => {
  queryResult.mockResolvedValueOnce({
    data: null,
    error: { message: 'missing', code: 'PGRST205' },
  });
  await expect(fetchPractices('user')).resolves.toBeNull();
  queryResult.mockResolvedValueOnce({ data: null, error: { message: 'denied', code: '42501' } });
  await expect(fetchPractices('user')).rejects.toMatchObject({ code: '42501' });
});
