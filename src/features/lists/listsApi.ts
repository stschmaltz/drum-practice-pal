/** Supabase calls for song lists. Plain async functions that throw on error; useLists.ts calls them. */
import { UserFacingError } from '@/lib/errorCopy';
import { fetchAllPages } from '@/lib/fetchAllPages';
import { PG } from '@/lib/postgresCodes';
import { supabase } from '@/lib/supabase';
import { throwIfError, unwrap } from '@/lib/supabaseResult';
import {
  joinLists,
  LIST_ITEM_SELECT,
  LIST_SELECT,
  NAME_TAKEN_COPY,
  type ListSave,
  type NamedList,
  type SongListsSave,
} from './listForm';

/**
 * Every list with its songs. Two flat reads, each to the end, rather than the
 * songs embedded in the lists: an embedded list is cut off at the server's row
 * limit without a word.
 */
export async function fetchLists(userId: string): Promise<NamedList[]> {
  const [lists, items] = await Promise.all([
    fetchAllPages(async (from, to) =>
      unwrap(
        await supabase
          .from('song_lists')
          .select(LIST_SELECT)
          .eq('user_id', userId)
          .order('id')
          .range(from, to),
        'song lists',
      ),
    ),
    fetchAllPages(async (from, to) =>
      unwrap(
        await supabase
          .from('song_list_items')
          .select(LIST_ITEM_SELECT)
          .eq('user_id', userId)
          .order('list_id')
          .order('song_id')
          .range(from, to),
        'songs in lists',
      ),
    ),
  ]);
  return joinLists(lists, items);
}

/**
 * Carries out one press of Save: the list's own row, then songs out, then songs
 * in, stopping at the first step refused. Not one transaction, but each step is
 * safe to send again, so pressing Save once more finishes what was left.
 */
export async function saveList(userId: string, save: ListSave): Promise<void> {
  if (save.isNew) await insertList(userId, save.id, save.name ?? '');
  else if (save.name !== null) await renameList(userId, save.id, save.name);
  await removeItems(userId, { list: save.id }, save.remove);
  await addItems(
    save.add.map((songId) => ({ list_id: save.id, song_id: songId, user_id: userId })),
  );
}

export async function saveSongLists(
  userId: string,
  { songId, add, remove }: SongListsSave,
): Promise<void> {
  await removeItems(userId, { song: songId }, remove);
  await addItems(add.map((listId) => ({ list_id: listId, song_id: songId, user_id: userId })));
}

/**
 * The id is the form's, the same at every press. Taken (23505) means either an
 * earlier press whose answer was lost, and the list takes the name it has now,
 * or the other unique rule: another list has the name.
 */
async function insertList(userId: string, id: string, name: string): Promise<void> {
  const inserted = await supabase.from('song_lists').insert({ id, name, user_id: userId });
  if (inserted.error?.code !== PG.UNIQUE_VIOLATION) return throwIfError(inserted);
  const own = await supabase
    .from('song_lists')
    .select(LIST_SELECT)
    .eq('id', id)
    .eq('user_id', userId)
    .maybeSingle();
  throwIfError(own);
  if (!own.data) throw new UserFacingError(NAME_TAKEN_COPY);
  if (own.data.name !== name) await renameList(userId, id, name);
}

async function renameList(userId: string, id: string, name: string): Promise<void> {
  const updated = await supabase
    .from('song_lists')
    .update({ name })
    .eq('id', id)
    .eq('user_id', userId)
    .select('id')
    .maybeSingle();
  if (updated.error?.code === PG.UNIQUE_VIOLATION) throw new UserFacingError(NAME_TAKEN_COPY);
  throwIfError(updated);
  // An update that matched nothing is a success to PostgREST: the list went on another device.
  if (!updated.data) throw Object.assign(new Error('No such list'), { code: PG.NO_ROWS });
}

/** Ids go in the address, so a few at a time: a library's worth would overflow it. */
const REMOVED_AT_ONCE = 100;

async function removeItems(
  userId: string,
  of: { list: string } | { song: string },
  ids: readonly string[],
): Promise<void> {
  for (let from = 0; from < ids.length; from += REMOVED_AT_ONCE) {
    const some = ids.slice(from, from + REMOVED_AT_ONCE);
    const removal = supabase.from('song_list_items').delete().eq('user_id', userId);
    throwIfError(
      await ('list' in of
        ? removal.eq('list_id', of.list).in('song_id', some)
        : removal.eq('song_id', of.song).in('list_id', some)),
    );
  }
}

/** A song already in the list is left as it is. */
async function addItems(
  rows: { list_id: string; song_id: string; user_id: string }[],
): Promise<void> {
  if (rows.length === 0) return;
  throwIfError(
    await supabase
      .from('song_list_items')
      .upsert(rows, { onConflict: 'list_id,song_id', ignoreDuplicates: true }),
  );
}

/** Its songs stay. A list already gone is a success. */
export async function deleteList(userId: string, listId: string): Promise<void> {
  throwIfError(await supabase.from('song_lists').delete().eq('id', listId).eq('user_id', userId));
}
