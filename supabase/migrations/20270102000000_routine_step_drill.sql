-- Unit 37c: a routine's step can be one of the app's drills, by its key in the app's
-- catalogue (src/features/drills/catalogue.ts). Like free_sessions.drill, a key and no
-- foreign key: the catalogue is code, so a drill taken out leaves a labelled step behind.
--
-- Additive: a nullable column, two checks made wider and one added, which every row
-- already there passes, and a save that carries the column. The build before this one
-- never names it, and what it saves has none. That build can't read a drill step, though
-- (docs/units/37c-drill-steps.md).

alter table public.routine_steps
  add column drill text
    -- DRILL_KEY_MAX_LENGTH and DRILL_KEY_PATTERN in src/lib/schema.ts.
    constraint routine_steps_drill_key check (char_length(drill) <= 64 and drill ~ '^[a-z0-9-]+$'),
  add constraint routine_steps_drill check ((kind = 'drill') = (drill is not null)),
  drop constraint routine_steps_kind_check,
  add constraint routine_steps_kind_check
    check (kind in ('click', 'groove', 'tab', 'first', 'loop', 'recording', 'drill')),
  -- The click's own settings, unnamed in 20270101032212_saved_routines.sql. A drill has its
  -- meter and may have a tempo suggested, for when it has no history.
  drop constraint routine_steps_check3,
  add constraint routine_steps_click check (case
    when kind = 'click' then
      beats_per_bar is not null and beat_unit is not null and
      (beats_per_bar, beat_unit) in ((2,4), (3,4), (4,4), (5,4), (6,8), (7,8))
    when kind = 'drill' then num_nonnulls(beats_per_bar, beat_unit, captured_bpm) = 0
    else num_nonnulls(beats_per_bar, beat_unit, suggested_bpm, captured_bpm) = 0
  end);

-- The function in 20270101220000_save_routine_conflict.sql with the drill beside the rest, and
-- one fix: see the first insert. `create or replace` keeps its grants.
create or replace function public.save_routine(
  p_user_id uuid, p_id uuid, p_name text, p_revision integer, p_write_id uuid, p_steps jsonb
) returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  owner_id uuid := auth.uid();
  current_plan public.routines%rowtype;
  created boolean := false;
begin
  if owner_id is null or p_user_id is distinct from owner_id then
    raise insufficient_privilege using message = 'Wrong routine owner';
  end if;
  if p_revision is null or p_revision < 0 or jsonb_typeof(p_steps) is distinct from 'array'
      or jsonb_array_length(p_steps) not between 1 and 100 then
    raise check_violation using message = 'Invalid routine revision or steps';
  end if;

  if p_revision = 0 then
    -- Any conflict, not only on `id`: of two sends of one new routine at the same moment, the
    -- second can meet the unique (id, user_id) first, and was refused instead of answered.
    insert into public.routines (id, user_id, name, write_id)
      values (p_id, owner_id, p_name, p_write_id)
      on conflict do nothing;
    created := found;
  end if;
  if not created then
    select * into current_plan from public.routines
      where id = p_id and user_id = owner_id for update;
    if found and current_plan.write_id = p_write_id
        and current_plan.revision - 1 = p_revision and current_plan.name = p_name then
      return current_plan.revision;
    end if;
    if not found or current_plan.revision <> p_revision or current_plan.write_id = p_write_id then
      -- PostgREST answers 409. Never raise 40001 here: PostgREST before 16 takes
      -- it as transient and retries the transaction without end.
      raise sqlstate 'PT409' using message = 'Routine changed';
    end if;
    update public.routines set name = p_name, revision = revision + 1,
      write_id = p_write_id, updated_at = clock_timestamp()
      where id = p_id and user_id = owner_id;
    delete from public.routine_steps where routine_id = p_id and user_id = owner_id;
  end if;

  insert into public.routine_steps (
    routine_id, user_id, position, id, kind, label, cue, minutes, practice_id, practice_required,
    groove_key, beats_per_bar, beat_unit, suggested_bpm, captured_bpm,
    song_id, loop_id, link_id, video_id, recording_kind, drill
  )
  select p_id, owner_id, item.ordinality - 1, s.id, s.kind, s.label, coalesce(s.cue, ''),
    s.minutes, s.practice_id, coalesce(s.practice_required, s.practice_id is not null),
    s.groove_key, s.beats_per_bar, s.beat_unit, s.suggested_bpm, s.captured_bpm,
    s.song_id, s.loop_id, s.link_id, s.video_id, s.recording_kind, s.drill
  from jsonb_array_elements(p_steps) with ordinality item
  cross join lateral jsonb_populate_record(null::public.routine_steps, item.value) s;

  -- Owner-qualified keys protect each reference. Check the combination on
  -- save too. A song deletion can later clear these keys in either order.
  if exists (
    select 1 from public.routine_steps s
    where s.routine_id = p_id and s.user_id = owner_id and (
      (s.loop_id is not null and not exists (
        select 1 from public.loops l
        where l.id = s.loop_id and l.user_id = owner_id and l.song_id = s.song_id
      )) or (s.link_id is not null and not exists (
        select 1 from public.song_links l
        where l.id = s.link_id and l.user_id = owner_id and l.song_id = s.song_id
          and l.kind::text = s.recording_kind and l.provider = 'youtube'
      ))
    )
  ) then
    raise foreign_key_violation using message = 'Routine target does not match song';
  end if;

  return p_revision + 1;
end;
$$;
