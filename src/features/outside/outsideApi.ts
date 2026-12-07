/**
 * Supabase calls for practice added by hand (Unit 22). Plain async functions;
 * the hooks in useOutsidePractice.ts and the read of every session
 * (`fetchAllSessions`) are the only callers.
 */
import { fetchAllPages, uniqueById } from '@/lib/fetchAllPages';
import { PG } from '@/lib/postgresCodes';
import { supabase } from '@/lib/supabase';
import { throwIfError, unwrap } from '@/lib/supabaseResult';
import {
  outsideSessionOf,
  OUTSIDE_SELECT,
  type NewOutsidePractice,
  type OutsidePracticeRow,
  type OutsideSession,
} from './outsideForm';

/** Every entry of the user, read to the end, one copy of each (`uniqueById`). */
export async function fetchAllOutsidePractice(userId: string): Promise<OutsideSession[]> {
  const rows = await fetchAllPages(async (from, to) =>
    unwrap(
      await supabase
        .from('outside_practice')
        .select(OUTSIDE_SELECT)
        .eq('user_id', userId)
        // A total order, so pages don't overlap or skip rows.
        .order('practised_on')
        .order('id')
        .range(from, to),
      'practice outside the app',
    ),
  );
  return uniqueById(rows).map(outsideSessionOf);
}

/**
 * Adds an entry under the id the form made. A save pressed again after a lost
 * answer finds that id taken (23505): it was saved, and the row is read back,
 * as `createLoop` does.
 */
export async function addOutsidePractice(
  userId: string,
  entry: NewOutsidePractice,
): Promise<OutsidePracticeRow> {
  const inserted = await supabase
    .from('outside_practice')
    .insert({ ...entry, user_id: userId })
    .select(OUTSIDE_SELECT)
    .single();
  if (inserted.error?.code === PG.UNIQUE_VIOLATION) {
    const saved = await supabase
      .from('outside_practice')
      .select(OUTSIDE_SELECT)
      .eq('id', entry.id)
      .eq('user_id', userId)
      .maybeSingle();
    throwIfError(saved);
    if (saved.data) return saved.data;
  }
  return unwrap(inserted, 'practice outside the app');
}

/** Deleting an entry already gone (another device, a press before the answer) is a success. */
export async function deleteOutsidePractice(userId: string, entryId: string): Promise<void> {
  throwIfError(
    await supabase.from('outside_practice').delete().eq('id', entryId).eq('user_id', userId),
  );
}
