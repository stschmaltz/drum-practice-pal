// Song lists (20270101210000_song_lists.sql) from the app's side: who can read and
// write them, what a client may send, the name's rules, and what deleting a list, a
// song or a user takes with it.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { SONG_LIST_NAME_MAX_LENGTH } from '../../src/lib/schema.ts';
import {
  admin,
  anonClient,
  createTestUser,
  deleteTestUser,
  insertSong,
  PG,
  type TestUser,
} from './helpers';

let a: TestUser;
let b: TestUser;

beforeAll(async () => {
  a = await createTestUser('lists-a');
  b = await createTestUser('lists-b');
});

afterAll(async () => {
  await deleteTestUser(a);
  await deleteTestUser(b);
});

/** Setup: a list that must go in, as the user. */
async function insertList(user: TestUser, name: string = crypto.randomUUID()): Promise<string> {
  const id = crypto.randomUUID();
  const { error } = await user.client.from('song_lists').insert({ id, name, user_id: user.id });
  if (error) throw error;
  return id;
}

/** As the app sends it: what is there already is left alone. */
const putIn = (user: TestUser, rows: { list_id: string; song_id: string; user_id?: string }[]) =>
  user.client.from('song_list_items').upsert(
    rows.map((row) => ({ user_id: user.id, ...row })),
    { onConflict: 'list_id,song_id', ignoreDuplicates: true },
  );

async function songsIn(listId: string): Promise<string[]> {
  const { data, error } = await admin
    .from('song_list_items')
    .select('song_id')
    .eq('list_id', listId);
  if (error) throw error;
  return data.map((row) => row.song_id).sort();
}

async function listExists(id: string): Promise<boolean> {
  const { data, error } = await admin.from('song_lists').select('id').eq('id', id);
  if (error) throw error;
  return data.length > 0;
}

describe('a list', () => {
  it('is made, read, renamed and deleted by its user', async () => {
    const id = await insertList(a, 'Band set');
    const renamed = await a.client
      .from('song_lists')
      .update({ name: 'Wedding set' })
      .eq('id', id)
      .select('id')
      .maybeSingle();
    expect(renamed).toMatchObject({ error: null, data: { id } });
    const read = await a.client.from('song_lists').select('id, name').eq('id', id);
    expect(read.data).toEqual([{ id, name: 'Wedding set' }]);
    expect((await a.client.from('song_lists').delete().eq('id', id)).error).toBeNull();
    expect(await listExists(id)).toBe(false);
  });

  it.each([
    ['empty', ''],
    ['only spaces', '   '],
    ['not trimmed', ' Funk'],
    ['too long', 'x'.repeat(SONG_LIST_NAME_MAX_LENGTH + 1)],
  ])('refuses a name that is %s (23514)', async (_why, name) => {
    const { error } = await a.client
      .from('song_lists')
      .insert({ id: crypto.randomUUID(), name, user_id: a.id });
    expect(error?.code).toBe(PG.CHECK_VIOLATION);
  });

  it('takes a name at the limit, counted in characters', async () => {
    const id = await insertList(a, '🥁'.repeat(SONG_LIST_NAME_MAX_LENGTH));
    expect(await listExists(id)).toBe(true);
  });

  it('refuses a second list of the same name in any case, by insert and by rename; another user may have it', async () => {
    await insertList(a, 'Funk');
    const other = await insertList(a, 'Jazz');
    const again = await a.client
      .from('song_lists')
      .insert({ id: crypto.randomUUID(), name: 'fUNK', user_id: a.id });
    expect(again.error?.code).toBe(PG.UNIQUE_VIOLATION);
    const renamed = await a.client.from('song_lists').update({ name: 'FUNK' }).eq('id', other);
    expect(renamed.error?.code).toBe(PG.UNIQUE_VIOLATION);
    await insertList(b, 'Funk');
  });

  it('takes no id, owner or date from an update, and no date from an insert (no grant)', async () => {
    const id = await insertList(a);
    for (const change of [
      { user_id: b.id },
      { id: crypto.randomUUID() },
      { created_at: '2020-01-01T00:00:00Z' },
    ]) {
      const { error } = await a.client.from('song_lists').update(change).eq('id', id);
      expect(error?.code).toBe(PG.INSUFFICIENT_PRIVILEGE);
    }
    const { error } = await a.client.from('song_lists').insert({
      id: crypto.randomUUID(),
      name: 'Dated',
      user_id: a.id,
      created_at: '2020-01-01T00:00:00Z',
    });
    expect(error?.code).toBe(PG.INSUFFICIENT_PRIVILEGE);
  });
});

describe('its songs', () => {
  it('a song goes in any number of lists, and in each once however often it is sent', async () => {
    const song = await insertSong(a);
    const [one, two] = [await insertList(a), await insertList(a)];
    const rows = [one, two].map((list_id) => ({ list_id, song_id: song }));
    expect((await putIn(a, rows)).error).toBeNull();
    expect((await putIn(a, rows)).error).toBeNull();
    expect(await songsIn(one)).toEqual([song]);
    expect(await songsIn(two)).toEqual([song]);
  });

  it('deleting a list keeps its songs; deleting a song takes it out of its lists', async () => {
    const [kept, gone] = [await insertSong(a), await insertSong(a)];
    const [list, other] = [await insertList(a), await insertList(a)];
    const sent = await putIn(a, [
      { list_id: list, song_id: kept },
      { list_id: list, song_id: gone },
      { list_id: other, song_id: kept },
    ]);
    expect(sent.error).toBeNull();
    expect((await a.client.from('songs').delete().eq('id', gone)).error).toBeNull();
    expect(await songsIn(list)).toEqual([kept]);
    expect((await a.client.from('song_lists').delete().eq('id', list)).error).toBeNull();
    expect(await songsIn(list)).toEqual([]);
    expect(await songsIn(other)).toEqual([kept]);
    const song = await admin.from('songs').select('id').eq('id', kept);
    expect(song.data).toHaveLength(1);
  });

  it('a song or list that is gone is refused (23503), which the app says as deleted', async () => {
    const song = await insertSong(a);
    const list = await insertList(a);
    for (const row of [
      { list_id: crypto.randomUUID(), song_id: song },
      { list_id: list, song_id: crypto.randomUUID() },
    ]) {
      expect((await putIn(a, [row])).error?.code).toBe(PG.FOREIGN_KEY_VIOLATION);
    }
  });

  it('has no update', async () => {
    const song = await insertSong(a);
    const list = await insertList(a);
    expect((await putIn(a, [{ list_id: list, song_id: song }])).error).toBeNull();
    const { error } = await a.client
      .from('song_list_items')
      .update({ song_id: song })
      .eq('list_id', list);
    expect(error?.code).toBe(PG.INSUFFICIENT_PRIVILEGE);
  });
});

describe('another user', () => {
  it('sees, renames, fills, empties and deletes nothing of it', async () => {
    const [mine, theirs] = [await insertSong(a), await insertSong(b)];
    const list = await insertList(a, 'Private');
    const theirList = await insertList(b);
    expect((await putIn(a, [{ list_id: list, song_id: mine }])).error).toBeNull();

    for (const read of [
      await b.client.from('song_lists').select('id').eq('id', list),
      await b.client.from('song_list_items').select('song_id').eq('list_id', list),
    ]) {
      expect(read).toMatchObject({ error: null, data: [] });
    }
    // Stopped by RLS: no error, and nothing matched.
    for (const write of [
      await b.client.from('song_lists').update({ name: 'Mine now' }).eq('id', list).select('id'),
      await b.client.from('song_lists').delete().eq('id', list).select('id'),
      await b.client.from('song_list_items').delete().eq('list_id', list).select('song_id'),
    ]) {
      expect(write).toMatchObject({ error: null, data: [] });
    }
    // Their song in this list, this user's song in theirs: no such parent of their own.
    for (const row of [
      { list_id: list, song_id: theirs },
      { list_id: theirList, song_id: mine },
    ]) {
      expect((await putIn(b, [row])).error?.code).toBe(PG.FOREIGN_KEY_VIOLATION);
    }
    // In this user's name.
    const forged = await putIn(b, [{ list_id: list, song_id: mine, user_id: a.id }]);
    expect(forged.error?.code).toBe(PG.INSUFFICIENT_PRIVILEGE);
    const list2 = await b.client
      .from('song_lists')
      .insert({ id: crypto.randomUUID(), name: 'Forged', user_id: a.id });
    expect(list2.error?.code).toBe(PG.INSUFFICIENT_PRIVILEGE);

    expect(await songsIn(list)).toEqual([mine]);
    expect(await listExists(list)).toBe(true);
  });

  it('signed out, there is no way in', async () => {
    for (const table of ['song_lists', 'song_list_items'] as const) {
      const { error } = await anonClient().from(table).select('user_id');
      expect(error?.code).toBe(PG.INSUFFICIENT_PRIVILEGE);
    }
  });
});

it('a deleted account takes its lists with it', async () => {
  const user = await createTestUser('lists-gone');
  const song = await insertSong(user);
  const list = await insertList(user);
  expect((await putIn(user, [{ list_id: list, song_id: song }])).error).toBeNull();
  await deleteTestUser(user);
  expect(await listExists(list)).toBe(false);
  expect(await songsIn(list)).toEqual([]);
});
