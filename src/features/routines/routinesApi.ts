import { fetchAllPages, uniqueById } from '@/lib/fetchAllPages';
import { isMissingColumn, PG } from '@/lib/postgresCodes';
import { supabase } from '@/lib/supabase';
import { unwrap } from '@/lib/supabaseResult';
import type { RoutineStep } from './routine';
import {
  stepFromRow,
  stepToRow,
  validatePlan,
  type RoutineIdentity,
  type RoutineWrite,
  type SavedRoutine,
} from './savedRoutine';

const STEP_FIELDS =
  'id,position,kind,label,minutes,cue,practice_id,practice_required,groove_key,beats_per_bar,beat_unit,suggested_bpm,captured_bpm,song_id,loop_id,link_id,recording_kind,video_id';
export const ROUTINES_SELECT = `id,name,revision,routine_steps(${STEP_FIELDS},drill)` as const;
/** For a schema from before steps could be drills: everything else is still read. */
const DRILLLESS_SELECT = `id,name,revision,routine_steps(${STEP_FIELDS})`;

export async function fetchRoutines(userId: string): Promise<SavedRoutine[] | null> {
  try {
    // Parent and (at most 100) children come from one database snapshot.
    let select: string = ROUTINES_SELECT;
    const rows = await fetchAllPages(async (from, to) => {
      const read = () =>
        supabase
          .from('routines')
          .select(select as typeof ROUTINES_SELECT)
          .eq('user_id', userId)
          .order('created_at')
          .order('id')
          .range(from, to);
      let page = await read();
      if (select === ROUTINES_SELECT && isMissingColumn(page.error)) {
        select = DRILLLESS_SELECT;
        page = await read();
      }
      return unwrap(page, 'routines');
    });
    return uniqueById(rows).map(({ id, name, revision, routine_steps }) => ({
      id,
      name,
      revision,
      steps: routine_steps.sort((a, b) => a.position - b.position).map(stepFromRow),
    }));
  } catch (error) {
    if (
      error &&
      typeof error === 'object' &&
      'code' in error &&
      (error.code === '42P01' || error.code === 'PGRST205' || error.code === 'PGRST200')
    )
      return null;
    throw error;
  }
}

function codeOf(error: unknown) {
  return error && typeof error === 'object' && 'code' in error ? error.code : null;
}

/** What `save_routine` raises when the plan is no longer at the revision that was edited. */
const STALE_REVISION = 'PT409';

/** 40001 is what a local database migrated before PT409 still raises. */
export function isConflict(error: unknown) {
  const code = codeOf(error);
  return code === STALE_REVISION || code === '40001';
}

/**
 * A plan is checked against the schema's limits before it is sent, so a step the database
 * refuses in a routine with a drill is the drill: its migration hasn't landed yet.
 */
export function isDrillRefused(error: unknown, steps: readonly RoutineStep[]) {
  return codeOf(error) === PG.CHECK_VIOLATION && steps.some((step) => step.drillKey);
}

/** The save named a song, loop, recording or practice that has since gone or changed. */
export function isTargetGone(error: unknown) {
  return codeOf(error) === PG.FOREIGN_KEY_VIOLATION;
}

export async function saveRoutine(userId: string, write: RoutineWrite): Promise<SavedRoutine> {
  const { id, name, steps } = write;
  const invalid = validatePlan(name, steps);
  if (invalid) throw new Error(invalid);
  const revision = unwrap(
    await supabase.rpc('save_routine', {
      p_user_id: userId,
      p_id: id,
      p_name: name.trim(),
      p_revision: write.revision,
      p_write_id: write.writeId,
      p_steps: steps.map(stepToRow),
    }),
    'routine revision',
  );
  return { id, name: name.trim(), revision, steps };
}

export async function deleteRoutine(userId: string, plan: RoutineIdentity) {
  const removed = unwrap(
    await supabase
      .from('routines')
      .delete()
      .eq('user_id', userId)
      .eq('id', plan.id)
      .eq('revision', plan.revision)
      .select('id'),
    'deleted routine',
  );
  if (!removed.length) throw Object.assign(new Error('Routine changed'), { code: STALE_REVISION });
}
