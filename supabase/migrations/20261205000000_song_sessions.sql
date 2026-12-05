-- Unit 21: practice time for the whole song. Playing a song through, on the
-- tab with no loop set or along to its YouTube Original or Drumless in the
-- app, is logged as loop practice is (docs/plan.md, Data model): one row per
-- session, written by the client with its own id, sent again safely ("on
-- conflict do nothing"), never updated or deleted by it.
--
-- Additive: a new table and an enum, nothing the build before this one reads
-- or writes changes. The build that ships with it reads the table on the
-- Songs list (the streak), the overview's summary and Stats, so this is
-- pushed before that build is live (docs/release.md).

create type public.song_session_source as enum ('tab', 'original', 'drumless');

create table public.song_sessions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  song_id uuid not null,
  source public.song_session_source not null,
  started_at timestamptz not null,
  -- No sitting lasts a day, as for practice_sessions. Mirrored by
  -- SESSION_MAX_DURATION_SECONDS in src/lib/schema.ts.
  duration_seconds integer not null
    constraint song_sessions_duration_range check (duration_seconds >= 0 and duration_seconds <= 86400),
  -- The tab's speed, or the video's rate (YouTube's 0.25 to 2). SPEED_RATIO_MIN and _MAX.
  speed_ratio numeric not null
    constraint song_sessions_speed_range check (speed_ratio between 0.25 and 2.0),
  created_at timestamptz not null default now(),
  constraint song_sessions_song_fkey foreign key (song_id, user_id)
    references public.songs (id, user_id) on delete cascade
);

create index song_sessions_user_started_idx on public.song_sessions (user_id, started_at);
create index song_sessions_song_idx on public.song_sessions (song_id);

-- Start time, as practice_sessions_before_insert: a trigger, since the bound
-- moves with now(). A day of slack for a clock that is merely off; the past is
-- left open, since the outbox may replay an old session.
create function public.song_sessions_before_insert()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if new.started_at > now() + interval '1 day' then
    raise exception 'started_at % is more than a day ahead', new.started_at
      using errcode = 'check_violation', constraint = 'song_sessions_started_at_not_future';
  end if;
  -- Never taken from the caller.
  new.created_at = now();
  return new;
end;
$$;

revoke execute on function public.song_sessions_before_insert() from public, anon, authenticated;

create trigger song_sessions_before_insert
before insert on public.song_sessions
for each row execute function public.song_sessions_before_insert();

-- Playing a song through moves it up "recently practised": its last_played_at
-- goes to the session's start when that is later. Security definer, so it
-- needs no grant of its own, and so it matches user_id itself.
-- songs_keep_last_played (Unit 14) still caps the time at now() and never lets
-- it move back.
create function public.song_sessions_after_insert()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  update public.songs s
  set last_played_at = new.started_at
  where s.id = new.song_id
    and s.user_id = new.user_id
    and (s.last_played_at is null or s.last_played_at < new.started_at);
  return null;
end;
$$;

revoke execute on function public.song_sessions_after_insert() from public, anon, authenticated;

create trigger song_sessions_after_insert
after insert on public.song_sessions
for each row execute function public.song_sessions_after_insert();

-- RLS and grants (AGENTS.md, Supabase) -------------------------------------------

alter table public.song_sessions enable row level security;

revoke all on public.song_sessions from anon, authenticated;
grant select on public.song_sessions to authenticated;
-- Only the columns the app sends: created_at is the server's.
grant insert (id, user_id, song_id, source, started_at, duration_seconds, speed_ratio)
  on public.song_sessions to authenticated;

create policy song_sessions_select_own on public.song_sessions
  for select to authenticated using (user_id = (select auth.uid()));
create policy song_sessions_insert_own on public.song_sessions
  for insert to authenticated with check (user_id = (select auth.uid()));
