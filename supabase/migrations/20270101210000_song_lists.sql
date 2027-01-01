-- Song lists: songs grouped under a name the drummer chooses ("Band set", "Want
-- to learn"; docs/plan.md, After 23). A list is a name; a song is in any number
-- of lists, or none. Nothing else in the app reads them.
--
-- Additive: two new tables. The build before this one reads and writes neither,
-- and the one that ships with it reads them apart from the songs, so the Songs
-- list still shows if that read fails (docs/release.md).

create table public.song_lists (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  -- Sent trimmed. SONG_LIST_NAME_MAX_LENGTH in src/lib/schema.ts.
  name text not null
    constraint song_lists_name_length check (char_length(name) between 1 and 60)
    constraint song_lists_name_trimmed check (name = btrim(name)),
  created_at timestamptz not null default now(),
  -- What song_list_items points at, so an item can't be put in another user's list.
  constraint song_lists_id_user_key unique (id, user_id)
);

-- "Funk" and "funk" are one list.
create unique index song_lists_user_name_key on public.song_lists (user_id, lower(name));

create table public.song_list_items (
  list_id uuid not null,
  song_id uuid not null,
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (list_id, song_id),
  -- Deleting the list keeps its songs; deleting a song takes it out of its lists.
  constraint song_list_items_list_fkey
    foreign key (list_id, user_id) references public.song_lists (id, user_id) on delete cascade,
  constraint song_list_items_song_fkey
    foreign key (song_id, user_id) references public.songs (id, user_id) on delete cascade
);

create index song_list_items_song_idx on public.song_list_items (song_id);
create index song_list_items_user_idx on public.song_list_items (user_id, list_id, song_id);

-- RLS and grants (AGENTS.md, Supabase) -------------------------------------------

alter table public.song_lists enable row level security;
alter table public.song_list_items enable row level security;

revoke all on public.song_lists from anon, authenticated;
grant select, delete on public.song_lists to authenticated;
grant insert (id, user_id, name) on public.song_lists to authenticated;
grant update (name) on public.song_lists to authenticated;

revoke all on public.song_list_items from anon, authenticated;
-- No update: a song is in a list or it isn't.
grant select, delete on public.song_list_items to authenticated;
grant insert (list_id, song_id, user_id) on public.song_list_items to authenticated;

create policy song_lists_select_own on public.song_lists
  for select to authenticated using (user_id = (select auth.uid()));
create policy song_lists_insert_own on public.song_lists
  for insert to authenticated with check (user_id = (select auth.uid()));
create policy song_lists_update_own on public.song_lists
  for update to authenticated
  using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));
create policy song_lists_delete_own on public.song_lists
  for delete to authenticated using (user_id = (select auth.uid()));

create policy song_list_items_select_own on public.song_list_items
  for select to authenticated using (user_id = (select auth.uid()));
create policy song_list_items_insert_own on public.song_list_items
  for insert to authenticated with check (user_id = (select auth.uid()));
create policy song_list_items_delete_own on public.song_list_items
  for delete to authenticated using (user_id = (select auth.uid()));
