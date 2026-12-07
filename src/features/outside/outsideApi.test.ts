import {
  opArgs,
  queryResult,
  resetFakeSupabase,
  type FakeResult,
  type QueryCall,
} from '@/test/fakeSupabase';
import { addOutsidePractice, deleteOutsidePractice } from './outsideApi';
import { OUTSIDE_SELECT } from './outsideForm';

vi.mock('@/lib/supabase', async () => (await import('@/test/fakeSupabase')).fakeSupabaseModule);

const USER = 'user-1';
const ok = (data: unknown): FakeResult => ({ data, error: null });
const fail = (message: string, code?: string): FakeResult => ({
  data: null,
  error: { message, code },
});
const calls = () => queryResult.mock.calls.map(([call]) => call);
const eqs = (call: QueryCall) =>
  call.ops.filter((op) => op.method === 'eq').map((op) => op.args as [string, unknown]);

const entry = { id: 'entry-1', practised_on: '2026-11-26', minutes: 30, note: 'Drumeo' };
const row = { ...entry, created_at: '2026-11-26T21:00:00.000Z' };

beforeEach(() => resetFakeSupabase());

describe('addOutsidePractice', () => {
  it('inserts the entry as the user, under the form’s id, and returns the row', async () => {
    queryResult.mockResolvedValueOnce(ok(row));
    expect(await addOutsidePractice(USER, entry)).toEqual(row);
    const [call] = calls();
    expect(call!.table).toBe('outside_practice');
    expect(opArgs(call!, 'insert')).toEqual([{ ...entry, user_id: USER }]);
    expect(opArgs(call!, 'select')).toEqual([OUTSIDE_SELECT]);
  });

  it('sent again after a lost answer, takes the entry already saved under its id', async () => {
    queryResult
      .mockResolvedValueOnce(fail('duplicate key', '23505'))
      .mockResolvedValueOnce(ok(row));
    expect(await addOutsidePractice(USER, entry)).toEqual(row);
    expect(eqs(calls()[1]!)).toEqual([
      ['id', 'entry-1'],
      ['user_id', USER],
    ]);
  });

  it('a 23505 with no entry of its id for this user is still an error', async () => {
    queryResult
      .mockResolvedValueOnce(fail('duplicate key', '23505'))
      .mockResolvedValueOnce(ok(null));
    await expect(addOutsidePractice(USER, entry)).rejects.toMatchObject({ code: '23505' });
  });

  it('throws when the look-up fails, and on any other refusal', async () => {
    queryResult
      .mockResolvedValueOnce(fail('duplicate key', '23505'))
      .mockResolvedValueOnce(fail('TypeError: Failed to fetch', ''));
    await expect(addOutsidePractice(USER, entry)).rejects.toThrow('Failed to fetch');
    queryResult.mockResolvedValueOnce(fail('after today', '23514'));
    await expect(addOutsidePractice(USER, entry)).rejects.toMatchObject({ code: '23514' });
  });
});

describe('deleteOutsidePractice', () => {
  it('deletes the one entry, scoped to the user', async () => {
    queryResult.mockResolvedValueOnce(ok(null));
    await deleteOutsidePractice(USER, 'entry-1');
    const [call] = calls();
    expect(call!.table).toBe('outside_practice');
    expect(call!.ops.some((op) => op.method === 'delete')).toBe(true);
    expect(eqs(call!)).toEqual([
      ['id', 'entry-1'],
      ['user_id', USER],
    ]);
  });

  it('throws the database error', async () => {
    queryResult.mockResolvedValueOnce(fail('permission denied', '42501'));
    await expect(deleteOutsidePractice(USER, 'entry-1')).rejects.toMatchObject({ code: '42501' });
  });
});
