-- Unit 24. A practice names the work. Sessions keep both the most-played
-- setting for history and the last sounding click for the next warm-up.
create table public.free_practices (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  name text not null
    constraint free_practices_name_length check (char_length(name) between 1 and 60)
    constraint free_practices_name_trimmed check (name !~ '^\s|\s$'),
  last_practiced_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (id, user_id)
);

create unique index free_practices_owner_name on public.free_practices (user_id, lower(name));

create trigger free_practices_set_updated_at
before update on public.free_practices
for each row execute function public.set_updated_at();

alter table public.free_practices enable row level security;
revoke all on public.free_practices from anon, authenticated;
grant select, delete on public.free_practices to authenticated;
grant insert (id, user_id, name) on public.free_practices to authenticated;
grant update (name) on public.free_practices to authenticated;

create policy free_practices_own on public.free_practices
  for all to authenticated
  using (user_id = (select auth.uid()))
  with check (user_id = (select auth.uid()));

-- Old clients and unsent sessions can omit all four new columns.
alter table public.free_sessions
  add column practice_id uuid,
  add column last_click_bpm integer check (last_click_bpm between 30 and 240),
  add column last_click_beats_per_bar integer check (last_click_beats_per_bar between 1 and 32),
  add column last_click_beat_unit integer check (last_click_beat_unit in (1, 2, 4, 8, 16, 32)),
  add constraint free_sessions_ending_complete check (
    num_nonnulls(last_click_bpm, last_click_beats_per_bar, last_click_beat_unit) in (0, 3)
  ),
  add constraint free_sessions_practice_fkey foreign key (practice_id, user_id)
    references public.free_practices (id, user_id) on delete set null (practice_id);

create index free_sessions_practice_started_idx
  on public.free_sessions (practice_id, started_at desc) where practice_id is not null;

grant insert (practice_id, last_click_bpm, last_click_beats_per_bar, last_click_beat_unit)
  on public.free_sessions to authenticated;

-- Only the trigger may update recency. Scope both keys explicitly because
-- this runs as owner. An older offline session must never move it back.
create function public.free_sessions_after_insert()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  update public.free_practices p
  set last_practiced_at = new.started_at
  where p.id = new.practice_id and p.user_id = new.user_id
    and (p.last_practiced_at is null or p.last_practiced_at < new.started_at);
  return null;
end;
$$;

revoke execute on function public.free_sessions_after_insert() from public, anon, authenticated;

create trigger free_sessions_after_insert
after insert on public.free_sessions
for each row when (new.practice_id is not null)
execute function public.free_sessions_after_insert();
