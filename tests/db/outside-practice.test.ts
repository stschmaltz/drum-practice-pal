// Unit 22's migration (20261206000000_outside_practice.sql) from the app's side:
// who can read, add and delete practice added by hand, which columns a client may
// send, the checks (minutes, note, a day after today), and the delete that puts
// a mistake right.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { TablesInsert } from '../../src/lib/database.types.ts';
import { OUTSIDE_MINUTES_MAX, OUTSIDE_NOTE_MAX_LENGTH } from '../../src/lib/schema.ts';
import { admin, anonClient, createTestUser, deleteTestUser, PG, type TestUser } from './helpers';

// The app's select (src/features/outside/outsideForm.ts), written out: that module imports
// through the `@/` alias, which the database test config doesn't have.
const OUTSIDE_SELECT = 'id, practised_on, minutes, note, created_at';

type OutsideInsert = TablesInsert<'outside_practice'> & { id: string };

/** A day as Postgres writes a date, `days` from the server's today (UTC). */
function dayFromToday(days: number): string {
  const now = new Date();
  const day = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() + days));
  return day.toISOString().slice(0, 10);
}

/** A valid half hour yesterday, as the form sends it. */
function outsideRow(userId: string, overrides: Record<string, unknown> = {}): OutsideInsert {
  return {
    id: crypto.randomUUID(),
    user_id: userId,
    practised_on: dayFromToday(-1),
    minutes: 30,
    note: 'Drumeo: paradiddles',
    ...overrides,
  };
}

let a: TestUser;
let b: TestUser;

beforeAll(async () => {
  a = await createTestUser('outside-a');
  b = await createTestUser('outside-b');
});

afterAll(async () => {
  await deleteTestUser(a);
  await deleteTestUser(b);
});

async function rowAsAdmin(id: string) {
  const { data, error } = await admin.from('outside_practice').select('*').eq('id', id);
  if (error) throw error;
  return data;
}

/** Setup: an entry that must go in, as the user. A refusal fails the test here. */
async function insertOutside(user: TestUser, row: OutsideInsert): Promise<void> {
  const { error } = await user.client.from('outside_practice').insert(row);
  if (error) throw error;
}

describe('adding', () => {
  it('takes the app’s insert and answers the row, with created_at from the server', async () => {
    const row = outsideRow(a.id);
    const before = Date.now();
    const { data, error } = await a.client
      .from('outside_practice')
      .insert(row)
      .select(OUTSIDE_SELECT)
      .single();
    expect(error).toBeNull();
    expect(data).toMatchObject({
      id: row.id,
      practised_on: row.practised_on,
      minutes: 30,
      note: 'Drumeo: paradiddles',
    });
    expect(Date.parse(data!.created_at)).toBeGreaterThanOrEqual(before - 60_000);
  });

  it('refuses the same id twice (23505), which the app reads as already saved', async () => {
    const row = outsideRow(a.id);
    await insertOutside(a, row);
    const again = await a.client.from('outside_practice').insert(row);
    expect(again.error?.code).toBe(PG.UNIQUE_VIOLATION);
    expect(await rowAsAdmin(row.id)).toHaveLength(1);
  });

  it('refuses created_at from the client (no grant)', async () => {
    const { error } = await a.client
      .from('outside_practice')
      .insert({ ...outsideRow(a.id), created_at: '2020-01-01T00:00:00Z' });
    expect(error?.code).toBe(PG.INSUFFICIENT_PRIVILEGE);
  });

  it('sets created_at itself, whatever the service role sends', async () => {
    const row = { ...outsideRow(a.id), created_at: '2020-01-01T00:00:00Z' };
    const { error } = await admin.from('outside_practice').insert(row);
    expect(error).toBeNull();
    const [stored] = await rowAsAdmin(row.id);
    expect(Date.parse(stored!.created_at)).toBeGreaterThan(Date.parse('2026-01-01'));
  });
});

describe('checks', () => {
  it.each([
    ['a minute', { minutes: 1 }],
    [`a day (${OUTSIDE_MINUTES_MAX} min)`, { minutes: OUTSIDE_MINUTES_MAX }],
    ['no note', { note: null }],
    [
      `a note of ${OUTSIDE_NOTE_MAX_LENGTH} characters`,
      { note: 'x'.repeat(OUTSIDE_NOTE_MAX_LENGTH) },
    ],
    ['today', { practised_on: dayFromToday(0) }],
    [
      'tomorrow by the server’s clock (a device a day ahead of UTC)',
      { practised_on: dayFromToday(1) },
    ],
    ['long ago', { practised_on: '2001-02-03' }],
  ])('takes %s', async (_name, overrides) => {
    const row = outsideRow(a.id, overrides);
    const { error } = await a.client.from('outside_practice').insert(row);
    expect(error).toBeNull();
    expect(await rowAsAdmin(row.id)).toHaveLength(1);
  });

  it.each([
    ['no time', { minutes: 0 }],
    ['negative time', { minutes: -5 }],
    ['more than a day', { minutes: OUTSIDE_MINUTES_MAX + 1 }],
    ['an empty note', { note: '' }],
    ['a note too long', { note: 'x'.repeat(OUTSIDE_NOTE_MAX_LENGTH + 1) }],
    ['a day more than a day after the server’s today', { practised_on: dayFromToday(2) }],
  ])('refuses %s (23514)', async (_name, overrides) => {
    const row = outsideRow(a.id, overrides);
    const { error } = await a.client.from('outside_practice').insert(row);
    expect(error?.code).toBe(PG.CHECK_VIOLATION);
    expect(await rowAsAdmin(row.id)).toHaveLength(0);
  });

  it('refuses a day after the server’s today plus one for the service role too', async () => {
    const { error } = await admin
      .from('outside_practice')
      .insert(outsideRow(a.id, { practised_on: dayFromToday(2) }));
    expect(error?.code).toBe(PG.CHECK_VIOLATION);
  });
});

describe('owner only', () => {
  it('another user reads nothing of it', async () => {
    const row = outsideRow(a.id);
    await insertOutside(a, row);
    const { data, error } = await b.client.from('outside_practice').select('id').eq('id', row.id);
    expect(error).toBeNull();
    expect(data).toEqual([]);
  });

  it('nobody adds an entry as another user', async () => {
    const row = outsideRow(a.id);
    const { error } = await b.client.from('outside_practice').insert(row);
    expect(error?.code).toBe(PG.INSUFFICIENT_PRIVILEGE);
    expect(await rowAsAdmin(row.id)).toHaveLength(0);
  });

  it('another user’s delete matches nothing (RLS), and the entry stays', async () => {
    const row = outsideRow(a.id);
    await insertOutside(a, row);
    const { data, error } = await b.client
      .from('outside_practice')
      .delete()
      .eq('id', row.id)
      .select('id');
    expect(error).toBeNull();
    expect(data).toEqual([]);
    expect(await rowAsAdmin(row.id)).toHaveLength(1);
  });

  it('anon gets nothing at all', async () => {
    const row = outsideRow(a.id);
    await insertOutside(a, row);
    const anon = anonClient();
    const read = await anon.from('outside_practice').select('id').eq('id', row.id);
    const write = await anon.from('outside_practice').insert(outsideRow(a.id));
    const remove = await anon.from('outside_practice').delete().eq('id', row.id);
    expect(read.error?.code).toBe(PG.INSUFFICIENT_PRIVILEGE);
    expect(write.error?.code).toBe(PG.INSUFFICIENT_PRIVILEGE);
    expect(remove.error?.code).toBe(PG.INSUFFICIENT_PRIVILEGE);
    expect(await rowAsAdmin(row.id)).toHaveLength(1);
  });
});

describe('putting a mistake right', () => {
  it('lets the owner delete an entry, as the app does', async () => {
    const row = outsideRow(a.id);
    await insertOutside(a, row);
    const { data, error } = await a.client
      .from('outside_practice')
      .delete()
      .eq('id', row.id)
      .eq('user_id', a.id)
      .select('id');
    expect(error).toBeNull();
    expect(data).toEqual([{ id: row.id }]);
    expect(await rowAsAdmin(row.id)).toHaveLength(0);
  });

  it('has no update: an entry can’t be changed, only deleted and added again', async () => {
    const row = outsideRow(a.id);
    await insertOutside(a, row);
    const { error } = await a.client
      .from('outside_practice')
      .update({ minutes: 45 })
      .eq('id', row.id);
    expect(error?.code).toBe(PG.INSUFFICIENT_PRIVILEGE);
    expect((await rowAsAdmin(row.id))[0]?.minutes).toBe(30);
  });

  it('goes with its user', async () => {
    const user = await createTestUser('outside-gone');
    const row = outsideRow(user.id);
    await insertOutside(user, row);
    await deleteTestUser(user);
    expect(await rowAsAdmin(row.id)).toHaveLength(0);
  });
});
