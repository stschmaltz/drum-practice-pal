-- The routine records a plan only. Playback owns all practice history.
create table public.routines (
  id uuid primary key,
  user_id uuid not null references auth.users (id) on delete cascade,
  name text not null check (char_length(name) between 1 and 120 and name !~ '^\s|\s$'),
  revision integer not null default 1 check (revision > 0),
  write_id uuid not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (id, user_id)
);
create index routines_owner_updated on public.routines (user_id, updated_at desc, id);

-- Adding a key over the existing primary key cannot reject existing rows.
create unique index song_links_id_owner on public.song_links (id, user_id);

create table public.routine_steps (
  id uuid not null,
  routine_id uuid not null,
  user_id uuid not null,
  position integer not null check (position between 0 and 99),
  kind text not null check (kind in ('click', 'groove', 'tab', 'first', 'loop', 'recording')),
  label text not null check (char_length(label) between 1 and 1024 and label ~ '\S'),
  cue text not null default '' check (char_length(cue) <= 500),
  minutes integer check (minutes between 1 and 180),
  practice_id uuid,
  -- A deleted practice must not turn into an ordinary unnamed click.
  practice_required boolean not null default false,
  groove_key text check (char_length(groove_key) between 1 and 64 and groove_key ~ '\S'),
  beats_per_bar integer,
  beat_unit integer,
  suggested_bpm integer check (suggested_bpm between 30 and 240),
  captured_bpm integer check (captured_bpm between 30 and 240),
  song_id uuid,
  loop_id uuid,
  link_id uuid,
  video_id text check (video_id ~ '^[A-Za-z0-9_-]{11}$'),
  recording_kind text check (recording_kind in ('original', 'drumless')),
  primary key (routine_id, id),
  unique (routine_id, position),
  foreign key (routine_id, user_id) references public.routines (id, user_id) on delete cascade,
  foreign key (practice_id, user_id) references public.free_practices (id, user_id)
    on delete set null (practice_id),
  foreign key (song_id, user_id) references public.songs (id, user_id)
    on delete set null (song_id),
  foreign key (loop_id, user_id) references public.loops (id, user_id)
    on delete set null (loop_id),
  foreign key (link_id, user_id) references public.song_links (id, user_id)
    on delete set null (link_id),
  check (practice_id is null or practice_required),
  check (kind in ('click', 'groove') or not practice_required),
  check ((kind = 'groove') = (groove_key is not null)),
  check (case when kind = 'click' then
    beats_per_bar is not null and beat_unit is not null and
    (beats_per_bar, beat_unit) in ((2,4), (3,4), (4,4), (5,4), (6,8), (7,8))
  else num_nonnulls(beats_per_bar, beat_unit, suggested_bpm, captured_bpm) = 0 end),
  check (song_id is null or kind in ('tab', 'first', 'loop', 'recording')),
  check (loop_id is null or kind = 'loop'),
  check (kind = 'recording' or num_nonnulls(link_id, video_id, recording_kind) = 0),
  check (link_id is null or (video_id is not null and recording_kind is not null))
);

create index routine_steps_practice on public.routine_steps (practice_id) where practice_id is not null;
create index routine_steps_song on public.routine_steps (song_id) where song_id is not null;
create index routine_steps_loop on public.routine_steps (loop_id) where loop_id is not null;
create index routine_steps_link on public.routine_steps (link_id) where link_id is not null;

alter table public.routines enable row level security;
alter table public.routine_steps enable row level security;
revoke all on public.routines, public.routine_steps from anon, authenticated;
grant select, delete on public.routines to authenticated;
grant select on public.routine_steps to authenticated;
create policy routines_read on public.routines for select to authenticated
  using (user_id = (select auth.uid()));
create policy routines_remove on public.routines for delete to authenticated
  using (user_id = (select auth.uid()));
create policy routine_steps_read on public.routine_steps for select to authenticated
  using (user_id = (select auth.uid()));

-- No direct insert or update. Serialize on the parent and replace the ordered
-- steps in this transaction. Replaying a lost acknowledgement cannot reapply
-- the write or resurrect a target since deleted on another device.
create function public.save_routine(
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
    insert into public.routines (id, user_id, name, write_id)
      values (p_id, owner_id, p_name, p_write_id)
      on conflict (id) do nothing;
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
    song_id, loop_id, link_id, video_id, recording_kind
  )
  select p_id, owner_id, item.ordinality - 1, s.id, s.kind, s.label, coalesce(s.cue, ''),
    s.minutes, s.practice_id, coalesce(s.practice_required, s.practice_id is not null),
    s.groove_key, s.beats_per_bar, s.beat_unit, s.suggested_bpm, s.captured_bpm,
    s.song_id, s.loop_id, s.link_id, s.video_id, s.recording_kind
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

revoke execute on function public.save_routine(uuid, uuid, text, integer, uuid, jsonb)
  from public, anon, authenticated;
grant execute on function public.save_routine(uuid, uuid, text, integer, uuid, jsonb)
  to authenticated;
