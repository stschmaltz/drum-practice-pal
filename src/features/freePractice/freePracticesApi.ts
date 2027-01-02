import { fetchAllPages, uniqueById } from '@/lib/fetchAllPages';
import { PG } from '@/lib/postgresCodes';
import { supabase } from '@/lib/supabase';
import { throwIfError, unwrap } from '@/lib/supabaseResult';
import { matchingPractice, PRACTICE_SELECT, practiceName } from './freePractices';

export async function fetchPractices(userId: string) {
  try {
    const rows = await fetchAllPages(async (from, to) =>
      unwrap(
        await supabase
          .from('free_practices')
          .select(PRACTICE_SELECT)
          .eq('user_id', userId)
          .order('created_at')
          .order('id')
          .range(from, to),
        'practices',
      ),
    );
    return uniqueById(rows);
  } catch (error) {
    // The Worker can arrive before its additive migration.
    if (
      error &&
      typeof error === 'object' &&
      'code' in error &&
      (error.code === 'PGRST205' || error.code === '42P01')
    )
      return null;
    throw error;
  }
}
function validated(raw: string) {
  const name = practiceName(raw);
  if (!name) throw new Error('Invalid practice name');
  return name;
}

export async function createPractice(userId: string, id: string, raw: string) {
  const name = validated(raw);
  const result = await supabase
    .from('free_practices')
    .insert({ user_id: userId, id, name })
    .select(PRACTICE_SELECT)
    .single();
  if (result.error?.code === PG.UNIQUE_VIOLATION) {
    // Another device won the name, or the first reply was lost.
    const list = await fetchPractices(userId);
    const found = matchingPractice(list ?? [], name);
    if (found) return found;
    // The id is taken, not the name: an earlier press of this form landed with its answer
    // lost, and the name was changed since. The row takes the name asked for now.
    return renamePractice(userId, id, name);
  }
  return unwrap(result, 'new practice');
}

export async function renamePractice(userId: string, id: string, raw: string) {
  return unwrap(
    await supabase
      .from('free_practices')
      .update({ name: validated(raw) })
      .eq('user_id', userId)
      .eq('id', id)
      .select(PRACTICE_SELECT)
      .single(),
    'practice',
  );
}

export async function deletePractice(userId: string, id: string) {
  throwIfError(await supabase.from('free_practices').delete().eq('user_id', userId).eq('id', id));
}
