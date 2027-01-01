import { expect, it, vi, beforeEach } from 'vitest';
import { opArgs, queryResult, resetFakeSupabase } from '@/test/fakeSupabase';
import {
  practiceRows,
  recallSetting,
  dayEndings,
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

describe('where a day ended, beside its most-played BPM', () => {
  const at = (hour: number, over = {}) => ({
    ...session,
    id: String(hour),
    started_at: new Date(2026, 11, 28, hour).toISOString(),
    last_click_beats_per_bar: 4,
    last_click_beat_unit: 4,
    ...over,
  });
  const ending = (...rows: ReturnType<typeof at>[]) => [...dayEndings(rows).values()];
  it('is the last session of the day, not the longest or the first listed', () => {
    const long = at(9, { last_click_bpm: 130 });
    const last = at(18, { duration_seconds: 40, last_click_bpm: 95 });
    expect(ending(long, last)).toEqual(['95 BPM']);
    expect(ending(last, long)).toEqual(['95 BPM']);
  });
  it('says nothing when it is the day’s working click, also when that is another session’s', () => {
    expect(ending(at(9, { last_click_bpm: 100 }))).toEqual([]);
    const settled = at(18, { bpm: 120, duration_seconds: 60, last_click_bpm: 100 });
    expect(ending(at(9), settled)).toEqual([]);
  });
  it('says nothing when the last session kept no ending, never an earlier one’s', () => {
    const none = {
      last_click_bpm: null,
      last_click_beats_per_bar: null,
      last_click_beat_unit: null,
    };
    expect(ending(at(9), at(18, none))).toEqual([]);
  });
  it('says nothing when the last session was mostly to a backing: its click is an earlier stretch', () => {
    expect(ending(at(9), at(18, { groove: 'funk', last_click_bpm: 95 }))).toEqual([]);
  });
  it('names the meter when most of the day was in another, even at the same BPM', () => {
    const sixEight = { last_click_beats_per_bar: 6, last_click_beat_unit: 8 };
    expect(ending(at(9, { last_click_bpm: 100, ...sixEight }))).toEqual(['100 BPM in 6/8']);
    expect(ending(at(9, { last_click_bpm: 90, ...sixEight }))).toEqual(['90 BPM in 6/8']);
  });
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
it('a save whose lost answer hid that it landed takes the name as corrected since', async () => {
  const landed = { ...row, id: 'form', name: 'Doubls' };
  queryResult
    .mockResolvedValueOnce({ error: { code: '23505', message: 'taken id' }, data: null })
    .mockResolvedValueOnce({ data: [landed], error: null })
    .mockResolvedValueOnce({ data: { ...landed, name: 'Doubles' }, error: null });
  await expect(createPractice('me', 'form', 'Doubles')).resolves.toMatchObject({
    id: 'form',
    name: 'Doubles',
  });
  const rename = queryResult.mock.calls[2]![0];
  expect(opArgs(rename, 'update')).toEqual([{ name: 'Doubles' }]);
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
