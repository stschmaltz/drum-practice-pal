// The days a routine was practised on (20270102100000_routine_days.sql) from the app's
// side: who can read and write them, what is refused, and what a repeat, a save of the
// routine and a delete do to them.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { admin, anonClient, createTestUser, deleteTestUser, PG, type TestUser } from './helpers';

let a: TestUser;
let b: TestUser;

beforeAll(async () => {
  a = await createTestUser('routine-days-a');
  b = await createTestUser('routine-days-b');
});

afterAll(async () => {
  await deleteTestUser(a);
  await deleteTestUser(b);
});

const save = (user: TestUser, id: string, revision: number, name = 'Morning') =>
  user.client.rpc('save_routine', {
    p_user_id: user.id,
    p_id: id,
    p_name: name,
    p_revision: revision,
    p_write_id: crypto.randomUUID(),
    p_steps: [
      { id: crypto.randomUUID(), kind: 'click', label: name, beats_per_bar: 4, beat_unit: 4 },
    ],
  });

/** Setup: a routine that must go in, as the user. */
async function makeRoutine(user: TestUser): Promise<string> {
  const id = crypto.randomUUID();
  const { error } = await save(user, id, 0);
  if (error) throw error;
  return id;
}

/** As the app sends it: a day that is there already is left alone. */
const practised = (client: TestUser['client'], user_id: string, routine_id: string, day: string) =>
  client
    .from('routine_days')
    .upsert(
      { user_id, routine_id, day },
      { onConflict: 'user_id,routine_id,day', ignoreDuplicates: true },
    );

async function daysOf(routineId: string) {
  const { data, error } = await admin
    .from('routine_days')
    .select('day, created_at')
    .eq('routine_id', routineId)
    .order('day');
  if (error) throw error;
  return data;
}

describe('routine_days', () => {
  it('keeps one row for a routine and a day, and the first is the one kept', async () => {
    const id = await makeRoutine(a);
    expect((await practised(a.client, a.id, id, '2026-12-02')).error).toBeNull();
    const [first] = await daysOf(id);
    for (const day of ['2026-12-02', '2026-12-01', '2026-12-02'])
      expect((await practised(a.client, a.id, id, day)).error).toBeNull();
    const rows = await daysOf(id);
    expect(rows.map((row) => row.day)).toEqual(['2026-12-01', '2026-12-02']);
    expect(rows[1]).toEqual(first);
  });

  it("is read by its own user only, and takes no row for another user or another's routine", async () => {
    const id = await makeRoutine(a);
    expect((await practised(a.client, a.id, id, '2026-12-02')).error).toBeNull();
    const theirs = await b.client.from('routine_days').select('day').eq('routine_id', id);
    expect(theirs).toMatchObject({ error: null, data: [] });
    const own = await a.client.from('routine_days').select('day').eq('routine_id', id);
    expect(own).toMatchObject({ error: null, data: [{ day: '2026-12-02' }] });

    const asThem = await practised(b.client, a.id, id, '2026-12-03');
    expect(asThem.error?.code).toBe(PG.INSUFFICIENT_PRIVILEGE);
    const theirRoutine = await practised(b.client, b.id, id, '2026-12-03');
    expect(theirRoutine.error?.code).toBe(PG.FOREIGN_KEY_VIOLATION);
    const noRoutine = await practised(a.client, a.id, crypto.randomUUID(), '2026-12-03');
    expect(noRoutine.error?.code).toBe(PG.FOREIGN_KEY_VIOLATION);
    expect(await daysOf(id)).toHaveLength(1);
  });

  it('gives a stranger nothing, and its user no update, delete or time of their own', async () => {
    const id = await makeRoutine(a);
    expect((await practised(a.client, a.id, id, '2026-12-02')).error).toBeNull();
    const stranger = anonClient();
    const refused = [
      await stranger.from('routine_days').select('day'),
      await practised(stranger, a.id, id, '2026-12-03'),
      await a.client.from('routine_days').update({ day: '2026-01-01' }).eq('routine_id', id),
      await a.client.from('routine_days').delete().eq('routine_id', id),
      await a.client.from('routine_days').insert({
        user_id: a.id,
        routine_id: id,
        day: '2026-12-03',
        created_at: '2020-01-01T00:00:00Z',
      }),
    ];
    for (const { error } of refused) expect(error?.code).toBe(PG.INSUFFICIENT_PRIVILEGE);
    expect(await daysOf(id)).toHaveLength(1);
  });

  it('takes the day after the server’s, for a device ahead of it, and refuses the one after that', async () => {
    const id = await makeRoutine(a);
    const ahead = (days: number) =>
      new Date(Date.now() + days * 86_400_000).toISOString().slice(0, 10);
    expect((await practised(a.client, a.id, id, ahead(1))).error).toBeNull();
    // Three, so that a midnight passing during the test changes nothing.
    expect((await practised(a.client, a.id, id, ahead(3))).error?.code).toBe(PG.CHECK_VIOLATION);
  });

  it('stays through a save of the routine and goes with the routine, or its user', async () => {
    const [kept, deleted] = [await makeRoutine(a), await makeRoutine(a)];
    for (const id of [kept, deleted])
      expect((await practised(a.client, a.id, id, '2026-12-02')).error).toBeNull();
    expect((await save(a, kept, 1, 'Evening')).error).toBeNull();
    expect((await a.client.from('routines').delete().eq('id', deleted)).error).toBeNull();
    expect(await daysOf(kept)).toHaveLength(1);
    expect(await daysOf(deleted)).toEqual([]);

    const leaving = await createTestUser('routine-days-gone');
    const id = await makeRoutine(leaving);
    const sent = await practised(leaving.client, leaving.id, id, '2026-12-02');
    await deleteTestUser(leaving);
    expect(sent.error).toBeNull();
    expect(await daysOf(id)).toEqual([]);
  });
});
