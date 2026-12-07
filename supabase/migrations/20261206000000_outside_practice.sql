-- Unit 22: practice outside the app. Time practised somewhere else (a Drumeo
-- lesson, a pad, a band rehearsal), added by hand on the Stats page, so the
-- streak and every time-based number count it (docs/plan.md, Data model).
-- One row per entry, written by the client with its own id (a save pressed
-- again can't add it twice), never updated, and the one kind of practice a
-- client may delete: a mistake is put right by deleting and adding again.
--
-- Additive: a new table, nothing the build before this one reads or writes
-- changes. The build that ships with it reads the table on the Songs list (the
-- streak), the overview's summary and Stats, so this is pushed before that
-- build is live (docs/release.md).

create table public.outside_practice (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  -- A local calendar day as the user picked it, not an instant: a change of
  -- time zone can't move it to another day.
  practised_on date not null,
  -- A day at most. Mirrored by OUTSIDE_MINUTES_MAX in src/lib/schema.ts.
  minutes integer not null
    constraint outside_practice_minutes_range check (minutes >= 1 and minutes <= 1440),
  -- Optional and short; an empty note is sent as null. OUTSIDE_NOTE_MAX_LENGTH.
  note text
    constraint outside_practice_note_length check (char_length(note) between 1 and 80),
  created_at timestamptz not null default now()
);

create index outside_practice_user_day_idx on public.outside_practice (user_id, practised_on);

-- The day: a trigger, since the bound moves with the date. The server's today
-- plus a day, so a device a day ahead of UTC (UTC+14 at its evening) can still
-- add today; the client refuses any day after the device's own today. The
-- past is left open.
create function public.outside_practice_before_insert()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if new.practised_on > current_date + 1 then
    raise exception 'practised_on % is after today', new.practised_on
      using errcode = 'check_violation', constraint = 'outside_practice_practised_on_not_future';
  end if;
  -- Never taken from the caller.
  new.created_at = now();
  return new;
end;
$$;

revoke execute on function public.outside_practice_before_insert() from public, anon, authenticated;

create trigger outside_practice_before_insert
before insert on public.outside_practice
for each row execute function public.outside_practice_before_insert();

-- RLS and grants (AGENTS.md, Supabase) -------------------------------------------

alter table public.outside_practice enable row level security;

revoke all on public.outside_practice from anon, authenticated;
grant select, delete on public.outside_practice to authenticated;
-- Only the columns the app sends: created_at is the server's. No update: delete and add again.
grant insert (id, user_id, practised_on, minutes, note) on public.outside_practice to authenticated;

create policy outside_practice_select_own on public.outside_practice
  for select to authenticated using (user_id = (select auth.uid()));
create policy outside_practice_insert_own on public.outside_practice
  for insert to authenticated with check (user_id = (select auth.uid()));
create policy outside_practice_delete_own on public.outside_practice
  for delete to authenticated using (user_id = (select auth.uid()));
