-- Keep retired keys readable. Existing rows and click-only inserts need no backing.
alter table public.free_sessions
  add column groove text check (char_length(groove) between 1 and 64);

grant insert (groove) on public.free_sessions to authenticated;
