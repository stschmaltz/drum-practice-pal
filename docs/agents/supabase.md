# Database and scripts

## Migrations

- A schema change is a new file (`npx supabase migration new <name>`), never an edit to an applied one. Its timestamp must sort after every migration on `origin/main` when it merges, or `supabase db push` refuses it: list `supabase/migrations/` on `origin/main` just before merging.
- **On a local stack nobody else is using:** `npm run db:reset`, `npm run db:types`, commit the types. **On a shared one** (worktrees share it): never `db:reset`. Apply your file alone with `docker exec -i supabase_db_drum-practice-pal psql -U postgres -v ON_ERROR_STOP=1 < supabase/migrations/<file>`, then `notify pgrst, 'reload schema'`, and commit only your migration's lines of the regenerated types. CI's `db` job fails if the types differ.
- Migrations reach the hosted project when they land on `main`, at about the moment the build deploys, in no fixed order. So they are additive: the old build must work on the new schema, and a rename or drop takes two releases. A new build that selects a new column fails whole on the old schema, so push the migration by hand first when a first screen reads it. `docs/release.md` has the steps, and gets a SQL check for any constraint existing rows could fail.
- Every table has `user_id` and owner-only RLS (`user_id = (select auth.uid())`). Children reference a parent by `(id, user_id)`.
- Supabase grants `anon` and `authenticated` everything on new public tables and functions. In the same file: enable RLS, `revoke all ... from anon, authenticated`, grant only what is needed (by column for insert and update), and `revoke execute on function ... from public, anon, authenticated` (Postgres gives `PUBLIC` execute by default). `anon` gets nothing.
- A trigger that writes a column the user can't is `security definer` and matches `user_id` itself.
- `src/lib/schema.ts` mirrors the DB's limits for validation; its test fails if they drift.

## Keys and files

- The browser gets `VITE_SUPABASE_URL` and `VITE_SUPABASE_PUBLISHABLE_KEY` only. `SUPABASE_SECRET_KEY` bypasses RLS, is for node scripts and tests, and never takes a `VITE_` prefix. Scripts and `tests/db` fall back to `supabase status` locally.
- Private bucket `gp-files`, objects at `{user_id}/{song_id}.gp`. Build paths with `songFilePath()`.

## Scripts that touch data

- Node clients and admin helpers are in `scripts/supabase-admin.ts`. A script that can delete from a hosted project copies `scripts/sweep-orphan-files.ts`: a dry run by default, the local stack unless variables of its own name another target, the target printed and typed out to delete there, keys never printed, unknown arguments refused, each batch checked again just before it goes.
- On a shared stack, `db:sweep -- --delete` always takes `--user`, and neither `db:seed` nor `tests/db/seed.test.ts` is run: both replace the seed users.
- Seed data is `scripts/seed-data.ts`, with no client, so unit tests can check it.

## Tests

- `tests/db` signs in with the real magic-link flow (`createTestUser`), builds rows with the helpers in `tests/db/helpers.ts`, asserts codes with `PG.*`, and cleans up. No setup write goes unchecked. A write that should change nothing asserts how it was stopped: `error` null and no rows for RLS, `PG.INSUFFICIENT_PRIVILEGE` for a missing grant.
- A test that spawns a Supabase script builds its environment from `envWithoutSupabase()`, never `process.env`. `tests/unit/fakeSupabaseServer.ts` stands in for the stack.
- Local emails land in Mailpit, http://127.0.0.1:54324. Seed users: `demo@drumpal.test`, `other@drumpal.test`.
