-- Unit 33: drills and rudiments. A free practice session played on one of the
-- app's drills says which, by the drill's key in the app's catalogue
-- (src/features/drills/catalogue.ts). Null for practice on the metronome's
-- page, and for every session from before this column.
--
-- Not an enum and no foreign key: the catalogue is code, so a new drill needs
-- no migration, and a key the app no longer has is still a true record (the
-- app says "A drill no longer in the app").
--
-- Additive: a nullable column with no default. The build before this one
-- names its columns in every read and insert, so it never meets it. The build
-- that ships with it reads on without the column and keeps a drill's session on
-- the device until it is here (docs/release.md).

alter table public.free_sessions
  add column drill text
    -- DRILL_KEY_MAX_LENGTH and DRILL_KEY_PATTERN in src/lib/schema.ts.
    constraint free_sessions_drill_key check (char_length(drill) <= 64 and drill ~ '^[a-z0-9-]+$');

-- Sent with the session like the rest of it, and never changed after: no update.
grant insert (drill) on public.free_sessions to authenticated;
