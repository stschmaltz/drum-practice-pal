-- Unit 37b: the days a saved routine was practised on. One row per routine and day,
-- however many sessions, runs or devices that day had. The day belongs to the routine's
-- id, so renaming or changing its steps keeps it, and deleting the routine takes it.
--
-- Additive: a new table. The build before it never reads or writes it, and the build that
-- ships with it shows no counts while it is missing (docs/release.md).

create table public.routine_days (
  user_id uuid not null references auth.users (id) on delete cascade,
  routine_id uuid not null,
  -- The local day of the session that was logged, not an instant: a change of time zone
  -- can't move it.
  day date not null,
  -- Tells two routines practised on one day apart: the later one comes first.
  created_at timestamptz not null default now(),
  primary key (user_id, routine_id, day),
  constraint routine_days_routine_fkey
    foreign key (routine_id, user_id) references public.routines (id, user_id) on delete cascade
);

-- The bound moves with the date, so it is a trigger. The server's today plus a day, as for
-- outside_practice: a device ahead of UTC is fine, and a broken clock can't hold a routine
-- at the top for years.
create function public.routine_days_before_insert()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if new.day > current_date + 1 then
    raise exception 'day % is after today', new.day
      using errcode = 'check_violation', constraint = 'routine_days_day_not_future';
  end if;
  return new;
end;
$$;

revoke execute on function public.routine_days_before_insert() from public, anon, authenticated;

create trigger routine_days_before_insert
before insert on public.routine_days
for each row execute function public.routine_days_before_insert();

alter table public.routine_days enable row level security;

revoke all on public.routine_days from anon, authenticated;
-- No update and no delete: a day was practised or it wasn't.
grant select on public.routine_days to authenticated;
grant insert (user_id, routine_id, day) on public.routine_days to authenticated;

create policy routine_days_select_own on public.routine_days
  for select to authenticated using (user_id = (select auth.uid()));
create policy routine_days_insert_own on public.routine_days
  for insert to authenticated with check (user_id = (select auth.uid()));
