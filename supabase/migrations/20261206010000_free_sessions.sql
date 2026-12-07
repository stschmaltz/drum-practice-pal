-- Unit 23: free practice. Time practised with no song, to the app's
-- metronome, is logged as loop and whole-song practice are (docs/plan.md, Data
-- model): one row per session, written by the client with its own id, sent
-- again safely ("on conflict do nothing"), never updated or deleted by it.
--
-- Additive: a new table, nothing the build before this one reads or writes
-- changes. The build that ships with it reads the table with every session of
-- the user (the Songs list's streak, the overview's summary, Stats and the
-- Free practice page), so this is pushed before that build is live
-- (docs/release.md).

create table public.free_sessions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  started_at timestamptz not null,
  -- Sounding time only. No sitting lasts a day, as for practice_sessions.
  -- Mirrored by SESSION_MAX_DURATION_SECONDS in src/lib/schema.ts.
  duration_seconds integer not null
    constraint free_sessions_duration_range check (duration_seconds >= 0 and duration_seconds <= 86400),
  -- The one place a BPM is stored: there is no song whose tempo it could be
  -- derived from. Clicks a minute, a click being one beat of the meter (a
  -- quarter note in 4/4, an eighth in 6/8), as the page shows it: the BPM most
  -- of the session was played at. FREE_BPM_MIN and _MAX in src/lib/schema.ts.
  bpm integer not null
    constraint free_sessions_bpm_range check (bpm between 30 and 240),
  -- The meter most of it was played in. Wider than the meters the page offers
  -- today, so a later one needs no migration. FREE_BEATS_PER_BAR_MAX and
  -- FREE_BEAT_UNITS in src/lib/schema.ts.
  beats_per_bar integer not null
    constraint free_sessions_beats_per_bar_range check (beats_per_bar between 1 and 32),
  beat_unit integer not null
    constraint free_sessions_beat_unit_valid check (beat_unit in (1, 2, 4, 8, 16, 32)),
  created_at timestamptz not null default now()
);

create index free_sessions_user_started_idx on public.free_sessions (user_id, started_at);

-- Start time, as practice_sessions_before_insert: a trigger, since the bound
-- moves with now(). A day of slack for a clock that is merely off; the past is
-- left open, since the outbox may replay an old session.
create function public.free_sessions_before_insert()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if new.started_at > now() + interval '1 day' then
    raise exception 'started_at % is more than a day ahead', new.started_at
      using errcode = 'check_violation', constraint = 'free_sessions_started_at_not_future';
  end if;
  -- Never taken from the caller.
  new.created_at = now();
  return new;
end;
$$;

revoke execute on function public.free_sessions_before_insert() from public, anon, authenticated;

create trigger free_sessions_before_insert
before insert on public.free_sessions
for each row execute function public.free_sessions_before_insert();

-- RLS and grants (AGENTS.md, Supabase) -------------------------------------------

alter table public.free_sessions enable row level security;

revoke all on public.free_sessions from anon, authenticated;
grant select on public.free_sessions to authenticated;
-- Only the columns the app sends: created_at is the server's.
grant insert (id, user_id, started_at, duration_seconds, bpm, beats_per_bar, beat_unit)
  on public.free_sessions to authenticated;

create policy free_sessions_select_own on public.free_sessions
  for select to authenticated using (user_id = (select auth.uid()));
create policy free_sessions_insert_own on public.free_sessions
  for insert to authenticated with check (user_id = (select auth.uid()));
