# Release checklist

How Drum Practice Pal goes from `main` to the hosted Supabase project and the production Cloudflare Worker. Everything here needs Shane's Supabase and Cloudflare accounts; no agent runs it. Work top to bottom, and tick each box in the release PR or a copy of this file.

`supabase/config.toml` configures only the local stack. None of its auth settings reach the hosted project, so section 3 sets each one again by hand.

## 1. Before anything is pushed

- [ ] `main` is green in CI: `check`, `e2e` (the first-run journey in `tests/e2e/journey.spec.ts` at phone, tablet and desktop) and `db` (RLS tests, generated types match the migrations, seed runs).
- [ ] Locally: `npm run check`, `npm run e2e`, `npm run test:db` against a fresh `npm run db:reset`.
- [ ] The Open human checks in `docs/plan.md` that block a release are done (at least First sound on iOS and Offline).

## Where things are (Nov 2026)

- Supabase project `pdvrzgeoijerdzioxtse` ("stschmaltz's Project", us-west-2, Free plan), linked with `npx supabase link --project-ref pdvrzgeoijerdzioxtse`. Migrations up to `20261123010000_session_sanity.sql` were pushed by hand; from `20261128000000_metronome_sounds.sql` on, CI pushes them (section 2).
- Production: `https://practicepal.app`, the Worker's custom domain (`routes` in `wrangler.jsonc`). The zone `practicepal.app` is on Shane's Cloudflare account; it used to serve an older Firebase app, now replaced. The Worker still answers at `https://drum-practice-pal.stschmaltz.workers.dev` (`workers_dev`), and previews stay on `workers.dev`. An app installed from the old address stays tied to it: reinstall from the new one.
- Auth settings were pushed with `supabase config push` from a copy of `supabase/` whose `config.toml` holds the production column of section 3 (site URL, redirect URLs, confirm email on, minimum password 12, `max_frequency` 60 s, hosted email rate limit), then "Allow new users" off once Shane's account existed (`enable_signup = false`: an unknown address gets `signup_disabled`, which the app shows as "New accounts are closed."). To add an account later, turn it on, sign in, and turn it off again.
- Sign-in email (2026-11-29): sent through Resend from `signin@practicepal.app`, sender name "Drum Practice Pal". Resend account on Shane's Google login; `practicepal.app` is verified there by four DNS-only records in Cloudflare (`resend._domainkey` TXT, `send` and `rsend` CNAMEs to `forge.rmta.net`, `_dmarc` TXT `p=none`). Resend's Supabase integration (Resend, Settings, Integrations) wrote the SMTP settings and holds the API key ("Supabase Integration"); nobody typed it. With a custom sender the Free plan takes template changes, so the Magic link and Confirm sign up templates now carry the subject and body of `supabase/templates/sign_in.html` (the link and the 6-digit code), set in the dashboard (Authentication, Emails), not with `supabase config push`: a push from a config with no `[auth.email.smtp]` section could turn the sender off. A change to the template file is pasted into both templates again by hand. Not checked: a real email arriving, and the hosted email rate limit now that the sender is custom (Authentication, Rate Limits).

## 2. Hosted database

Migrations live in `supabase/migrations/`. CI applies them: the `migrate` job in `.github/workflows/ci.yml` runs `supabase db push` on every push to `main`, then checks the hosted schema against `src/lib/database.types.ts`. It needs two repository secrets (GitHub, Settings, Secrets and variables, Actions), set once:

- [ ] `SUPABASE_ACCESS_TOKEN`: a personal access token from Supabase (Account, Access Tokens).
- [ ] `SUPABASE_DB_PASSWORD`: the hosted project's database password (Project Settings, Database).

Workers Builds deploys the same push at the same time, and the job doesn't wait for the tests (they passed on the PR), so the schema normally lands first. A migration must still be additive: a new column with a default, a new table, a new enum. One that renames or drops something the live build reads goes out in two releases: first a build that no longer reads it, then the migration.

A migration that adds a check existing rows can fail is refused whole (it runs in a transaction), and the job goes red with the row's error. Write its SQL check in the list below, and run it in the hosted SQL editor before merging.

To push by hand instead (CI down, a fix outside `main`), link once:

```bash
npx supabase login
npx supabase link --project-ref <project-ref>
```

### Checks to run first

Two migrations add checks that existing rows can fail, and one failing row stops the whole push. Run these in the hosted SQL editor; each must return no rows. Fix (or delete) any row they find before pushing. Both are applied already; they stay as examples.

- [ ] Before `20261123000000_loops_grants.sql` (blank names are refused from here on):

  ```sql
  select id from songs where title !~ '\S';
  select id from loops where name !~ '\S';
  ```

- [ ] `20261130000000_song_links.sql` (Unit 14) needs no check: it creates `song_links` and adds the nullable `songs.last_played_at`, and its checks are on the new table only. It is additive, so the build before it keeps working: that build names its columns in every select, sends no `last_played_at`, and the new trigger on `songs` leaves its inserts and its title and artist edits as they were (checked in 14 Review).
- [ ] Push that migration before the Unit 14 build goes live (by hand, before merging, with `npx supabase db push`; the `migrate` job then finds nothing to do). The other order is the one that breaks: the Unit 14 build's Songs list selects `last_played_at` and its song screens read `song_links`, so a Worker deployed before the migration has landed can't load the Songs list on a cold start (a list already on the device stays, with its refresh failing) until the `migrate` job finishes. Any migration whose build reads what it adds on a first screen is pushed first, the same way.
- [ ] `20261201000000_song_link_bar_one.sql` (Unit 19) needs no check either: it adds the nullable `song_links.bar_one_seconds` with a range check no existing row can fail (every row starts null), one column to each of the table's two column grants, and one rule to `song_links_before_write` (a link pointed at another address loses its line-up). It is additive: the build before it names its columns in every select and never sends this one, and its recordings form's update (`provider`, `url`) passes through the new rule unchanged.
- [ ] Push that migration before the Unit 19 build goes live (by hand, before merging, with `npx supabase db push`; the `migrate` job then finds nothing to do). The Unit 19 build's select of a song's links names `bar_one_seconds`, on the song's overview and its play screen: deployed before the migration has landed, those reads fail whole, so a song opened cold shows no Play along buttons and no recording (the tab itself still plays; links already on the device stay, with their refresh failing) until the `migrate` job finishes. Push it just before merging, with nothing else merged to `main` in between: until this build's types are on `main`, the `migrate` job's last step (the hosted schema against the committed types) fails on any other merge, though its push has already run (19 Review; the same held for Unit 14's).
- [ ] `20261205000000_song_sessions.sql` (Unit 21) needs no check: it creates the enum `song_session_source` and the table `song_sessions` (its checks on the new table only), with an insert trigger that moves `songs.last_played_at` forward through the same `songs_keep_last_played` rule Unit 14's write goes through. It is additive: the build before it never reads or writes the new table, and nothing it reads changes.
- [ ] Push that migration before the Unit 21 build goes live (by hand, before merging, with `npx supabase db push`; the `migrate` job then finds nothing to do). The Unit 21 build reads `song_sessions` with every session of the user, in one read with `practice_sessions`: deployed before the migration has landed, that read fails whole, so the Songs list's streak is missing, Stats says it couldn't load and the song overview's summary has no streak line, until the `migrate` job finishes (a list already on the device stays, with its refresh failing); and a whole-song session logged meanwhile is refused (the table isn't there, PGRST205) and dropped like any refusal, so that practice is lost. Push it just before merging, with nothing else merged to `main` in between (as for Units 14 and 19).
- [ ] `20261206000000_outside_practice.sql` (Unit 22) needs no check: it creates the table `outside_practice` (its checks, its before-insert trigger and its grants on the new table only). It is additive: the build before it never reads or writes the new table, and nothing it reads changes.
- [ ] Push that migration before the Unit 22 build goes live (by hand, before merging, with `npx supabase db push`; the `migrate` job then finds nothing to do). The Unit 22 build reads `outside_practice` with every session of the user, in one read with `practice_sessions` and `song_sessions`: deployed before the migration has landed, that read fails whole, so the Songs list's streak is missing, Stats says it couldn't load and the song overview's summary has no streak line, until the `migrate` job finishes. "Add practice" is online only and not queued, so nothing is lost: a save meanwhile says it couldn't add the practice. Push it just before merging, with nothing else merged to `main` in between (as for Unit 21).
- [ ] `20261206010000_free_sessions.sql` (Unit 23) needs no check: it creates the table `free_sessions` (its checks on the new table only) and its insert trigger, and touches nothing else. It is additive: the build before it never reads or writes the new table, and nothing it reads changes.
- [ ] Push that migration before the Unit 23 build goes live (by hand, before merging, with `npx supabase db push`; the `migrate` job then finds nothing to do). The Unit 23 build reads `free_sessions` with every session of the user, in one read with `practice_sessions`, `song_sessions` and Unit 22's `outside_practice`: deployed before the migration has landed, that read fails whole, so the Songs list's streak is missing, Stats says it couldn't load, the song overview's summary has no streak line and the Free practice page opens at 120 in 4/4 whatever was last played, until the `migrate` job finishes (a list already on the device stays, with its refresh failing); and a free session logged meanwhile is refused (the table isn't there, PGRST205) and dropped like any refusal, so that practice is lost. Push it just before merging, with nothing else merged to `main` in between (as for Units 14, 19, 21 and 22).
- [ ] `20270101210000_song_lists.sql` (song lists) needs no check: it creates the tables `song_lists` and `song_list_items` with their checks, indexes, grants and policies. It is additive: the build before it reads and writes neither.
- [ ] Push that migration before the build that has song lists goes live (by hand, before merging, with `npx supabase db push`; the `migrate` job then finds nothing to do). Deployed first, the Songs list still shows every song, with "Couldn't load your lists" over it, and a list can't be saved (it says so, and the form keeps what was ticked) until the `migrate` job finishes.
- [ ] Migrations reach the hosted project in the order of their version numbers, and `supabase db push` refuses one older than the newest already applied. Units 22 and 23 were built side by side. Unit 22 merged first, and its migration (`20261206000000_outside_practice.sql`) has the earlier version; Unit 23's (`20261206010000_free_sessions.sql`) is the later one, so the order is right as it stands and neither needs a new version. Unit 22's must be on the hosted project before Unit 23's is pushed (it is, if Unit 22's own row above was done).

- [ ] `20270101230000_free_session_drill.sql` (Unit 33) needs no check: it adds the nullable column `free_sessions.drill` with its own check, which every existing row passes (it is null there), and a column grant for the insert. It is additive: the build before it never names the column, and a session it logs has none.
- [ ] That migration sorts after the practice stack's (`20270101032212_saved_routines.sql`), so the stack's three reach the hosted project first. Either order of the Unit 33 build and its own migration is safe: while the column is missing (42703 or PGRST204, and nothing else counts as that) every session is read without it, free sessions off the drills are written without it, and a drill's session waits in the device's outbox and is sent once the column is there. Until then a drill opens at its starting BPM, or where its last sent session left it. Pushing first is still the better order.

- [ ] `20261206005000_week_starts_on.sql` needs no check: it adds `user_settings.week_starts_on` (smallint, default 1, between 0 and 6), so every existing row gets Monday. It is additive: the build before it never names the column. It ships a release ahead of the build that reads it (the Settings read names its columns, and settings are read before a song's player opens): merge the migration's PR, see the `migrate` job green on `main`, and only then merge the build that selects `week_starts_on`.
- [ ] `20261231212225_free_practices.sql` (Unit 24) needs no check: it creates `free_practices` and adds four nullable columns to `free_sessions`, with checks and a foreign key that no existing row can fail (every row starts null). It is additive: the build before it names its columns in every select and insert, and its sessions leave the new ones null.
- [ ] `20261231223338_free_session_groove.sql` (Unit 25) needs no check: it adds the nullable `free_sessions.groove` and its insert grant. Additive in the same way.
- [ ] `20270101032212_saved_routines.sql` (Unit 29) needs no check: it creates `routines`, `routine_steps` and the function `save_routine`, and a unique index on `song_links (id, user_id)`, which can't fail since `id` is already the primary key. It is additive: the build before it never reads or writes the new tables.
- [ ] `20270101220000_save_routine_conflict.sql` needs no check: it replaces the body of `save_routine`, so a save from an old copy answers 409 instead of an error that some PostgREST versions retry without end. The app reads both answers, so either order works.
- [ ] `20270102000000_routine_step_drill.sql` (Unit 37c) needs no check: it adds the nullable `routine_steps.drill`, widens two checks that every existing row passes, and replaces the body of `save_routine` (two sends of one new routine at once are now both answered). Either order with its build works: until it lands every routine is read and saved as before, and a drill step plays and says it can't be saved yet. **After it, reload the app on every device** ("Reload to update"): a copy from before this build can't read the routines list once a drill step is saved, and says it couldn't load it.
- [ ] `20270102100000_routine_days.sql` (Unit 37b) needs no check: it creates the table `routine_days` with its key, trigger, grants and policies, and touches nothing else. It is additive: the build before it never reads or writes the table. Either order with its build works: until it lands the routines are listed as before with no counts, every session is saved, and a day practised meanwhile isn't counted. Check after: play a routine for 30 seconds and read "Played on 1 day · today" on a second device. **After it, reload the app in every open tab** ("Reload to update"): a tab still on the older build, open beside one on this build that has a day waiting to be sent, can fail on Settings or while signing out until it is reloaded.
- [ ] Those three go in that order and can land with their builds through the `migrate` job, one PR at a time or together. A build that arrives first still works: practices, backings and saving routines wait (a missing table or column is read as "not there yet", never as a failed Stats or Songs list), and a free session refused for a missing column stays queued on the device. Check after: name a practice, choose a backing, save a routine and read it on a second device.
- [ ] A migration's timestamp sorts after every migration already on the hosted project, or `supabase db push` refuses it ("to be inserted before the last migration on remote database": `20261127000000_drop_target_ratio.sql` had to be renamed `20261129000000`). Two branches can each carry a new migration (Unit 23's `20261206010000_free_sessions.sql` was unmerged when `week_starts_on` was written, which is why that one is dated before it): before merging, list `supabase/migrations/` on `origin/main`, and rename yours (and the places that name the file) if a later one has landed.

- [ ] Before `20261123010000_session_sanity.sql` (a session longer than a day is refused):

  ```sql
  select id from practice_sessions where duration_seconds > 86400;
  ```

### Push

CI does the first three on every push to `main` (the `migrate` job); by hand they are:

- [ ] `npx supabase db push --dry-run` lists only the migrations you expect.
- [ ] `npx supabase db push`.
- [ ] The types the app was built with match the hosted schema: `npx supabase gen types typescript --project-id <project-ref> --schema public | npx prettier --stdin-filepath x.ts | diff - src/lib/database.types.ts` prints nothing.
- [ ] Storage: the private bucket `gp-files` exists with a 20 MB file size limit (made by `20261122000100_storage.sql`). The project-wide upload limit (Storage settings) is at least 20 MB.
- [ ] Data API: the exposed schemas are `public` and `graphql_public`, and "Max rows" is at least 500 (`fetchAllPages` reads pages of 500; the local stack has 1000).
- [ ] Spot check RLS: in the SQL editor, `select tablename, rowsecurity from pg_tables where schemaname = 'public';` shows `true` for `songs`, `loops`, `practice_sessions`, `user_settings`, `song_links`.

## 3. Hosted auth, against `supabase/config.toml`

Authentication settings in the Supabase dashboard. The middle column is what the local stack uses, so e2e and dev behave this way; the right column is what production should be.

| Setting (dashboard)                       | Local (`config.toml`)                         | Production                                                                                                                                                                                                                                                          |
| ----------------------------------------- | --------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| URL Configuration: Site URL               | `http://localhost:5173`                       | `https://practicepal.app`                                                                                                                                                                                                                                           |
| URL Configuration: Redirect URLs          | localhost on 5173 and 4173, the LAN on 5173   | `https://practicepal.app/**` (keep `https://drum-practice-pal.stschmaltz.workers.dev/**` while anything is installed from it), and the preview URLs (`https://*-drum-practice-pal.<account>.workers.dev/**`) if previews share this project. No `localhost` entries |
| Providers: Email enabled                  | on                                            | on (the magic link and the 6-digit code)                                                                                                                                                                                                                            |
| Sign In / Providers: Allow new users      | `enable_signup = true`                        | On until Shane's account exists, then off. With it off, `signInWithOtp` (`shouldCreateUser: true`) refuses an unknown address with a fixed "New accounts are closed." in the app                                                                                    |
| Confirm email                             | `enable_confirmations = false`                | On, so the password sign-up the API still accepts can't make a confirmed account without the email                                                                                                                                                                  |
| Anonymous sign-ins                        | off                                           | off                                                                                                                                                                                                                                                                 |
| Email OTP length                          | `otp_length = 6`                              | 6 (the login page's code field takes six digits)                                                                                                                                                                                                                    |
| Email OTP expiry                          | `otp_expiry = 3600`                           | 3600 s                                                                                                                                                                                                                                                              |
| Email rate limit / minimum interval       | 100 an hour, `max_frequency = "1s"`           | The hosted defaults are fine once a custom SMTP sender is set (the built-in sender allows a few emails an hour and is for testing only)                                                                                                                             |
| SMTP                                      | Mailpit (local only)                          | A real sender (Resend, Postmark, SES...), from an address on a domain with SPF and DKIM                                                                                                                                                                             |
| Email templates: Magic link               | subject "Your Drum Practice Pal sign-in code" | Same subject; body pasted from `supabase/templates/sign_in.html`, which carries both `{{ .ConfirmationURL }}` and `{{ .Token }}`                                                                                                                                    |
| Email templates: Confirm signup           | the same subject and template                 | The same, so a first sign-in also gets the code                                                                                                                                                                                                                     |
| JWT expiry                                | `jwt_expiry = 3600`                           | 3600 s                                                                                                                                                                                                                                                              |
| Refresh token rotation / reuse interval   | on, 10 s                                      | on, 10 s. Not 0: a refresh asked again after a lost answer would count as reuse and end the session (a forced sign-out)                                                                                                                                             |
| Sessions (time-box, inactivity, single)   | not set (`[auth.sessions]` commented out)     | off. Each ends sessions on the server: the device signs itself out mid-practice, unsent practice kept for the next sign-in                                                                                                                                          |
| Secure email change                       | `double_confirm_changes = true`               | on                                                                                                                                                                                                                                                                  |
| Minimum password length                   | 6                                             | Not used by the app (no password sign-in). Raise it (12 or more) so a password account made through the API is at least strong                                                                                                                                      |
| MFA, phone, SMS, external providers, web3 | all off                                       | all off                                                                                                                                                                                                                                                             |

- [ ] Each row above checked in the dashboard.
- [ ] CORS: the keepalive session log (`keepaliveInsert`) is a cross-origin `fetch` with an `Authorization` header from the Worker's origin; hosted PostgREST answers its preflight for any origin, so nothing to set. If a custom API domain or a proxy is ever put in front, it must answer `OPTIONS` too.

## 4. Cloudflare Workers

Workers Builds runs `npm run build`, then `npx wrangler deploy` on `main` (`wrangler.jsonc`); other branches get preview URLs.

- [x] `VITE_SUPABASE_URL` and `VITE_SUPABASE_PUBLISHABLE_KEY` come from the committed `.env.production` (Vite inlines both; the publishable key is public, never the secret key), so Workers Builds needs no build variables. A build variable of the same name would override it.
- [x] Previews use the same project (they sign in against production data); the redirect list allows `https://*-drum-practice-pal.stschmaltz.workers.dev/**`.
- [ ] Node version for the build is 22 (`.nvmrc`).
- [ ] The `practicepal.app` zone is active on the Cloudflare account before a `main` with its `routes` entry is deployed (a deploy to a zone the account lacks fails).
- [ ] The Worker works on `https://drum-practice-pal.stschmaltz.workers.dev`, and the zone has no A, AAAA or CNAME record left for `practicepal.app` itself (the old Firebase ones, imported with the zone): a custom domain can't attach over an existing record. Leave other records (mail, verification TXT) alone.
- [ ] After the deploy: `https://practicepal.app` opens, `/library` deep-links (SPA fallback from `not_found_handling`), and `/sw.js` and `/manifest.webmanifest` are served.

## 5. Verify the release

- [ ] On an iPhone: open the production URL, sign in with the emailed 6-digit code, upload a `.gp` file, play it (sound on the first tap, ringer switch on silent), save a loop, practise it for a minute and see "Practice logged".
- [ ] Add to Home Screen, open from the icon, sign in again with the code, airplane mode: a song opened before plays offline and its session reaches the server after reconnecting, once.
- [ ] On the laptop: the same loop is there with its speed and history.
- [ ] A second deploy while the installed app is open shows "Reload to update" and reloads only when pressed.
- [ ] Sign out on one device leaves the other signed in.

## 6. If something goes wrong

- A bad deploy: Workers, Deployments, roll back to the previous version. The service worker of the bad build stays until the next build is offered; users see "Reload to update" once the rollback is live.
- A bad migration: migrations are not reversible by the CLI. Write a new migration that undoes it, check it locally with `npm run db:reset` and `npm run test:db`, then push that.
- Storage files with no songs row (failed rollbacks, deleted users) are harmless; section 7 lists and removes them. Never clean them by hand.

## 7. Orphan files in Storage (`npm run db:sweep`)

Not a release step: run it now and then, or when Storage use looks high. A file in `gp-files` with no songs row is left by a rollback that failed, by a deleted user (Storage objects aren't tied to `auth.users`), and by an upload whose insert answer was lost (the app keeps that file on purpose, since the insert may still commit). They block nothing and no one can reach them.

The sweep reads every folder of the bucket and every `songs.file_path`, and prints each file that no row points at, plus anything whose path isn't `{user_id}/{song_id}.gp`. It is a dry run unless `--delete` is given, and it points at the local stack unless both `SWEEP_SUPABASE_URL` and `SWEEP_SUPABASE_SECRET_KEY` are set (its own two names: the variables the other scripts read can't aim it at a hosted project). Its first line says where it points (the project's name and the URL's origin). It never prints the key; set the key for the one command and don't leave it in the shell. The URL is the project's bare address: one with a username or password in it is refused.

- [ ] Dry run first, and read the list:

  ```bash
  SWEEP_SUPABASE_URL=https://<project-ref>.supabase.co SWEEP_SUPABASE_SECRET_KEY=<secret key> npm run db:sweep
  ```

  Each line is a path, why it is listed ("no songs row" or "not a song file path"), when it was last written, and "(kept: not older than 24 h)" for one `--delete` would leave. The last line says "Dry run: nothing was removed" and how many `--delete` would remove. `--user <uuid>` (repeatable, or comma-separated) limits it to those users' folders.

- [ ] Only then, and only Shane: the same command with the options after a `--` of their own:

  ```bash
  SWEEP_SUPABASE_URL=https://<project-ref>.supabase.co SWEEP_SUPABASE_SECRET_KEY=<secret key> npm run db:sweep -- --delete --yes-delete-on <project-ref>
  ```

  - The `--` matters. `npm run db:sweep --delete` gives the flag to npm, the script sees none, and it is a dry run: its second line says "Mode: dry run" and its last "nothing was removed". A run that deletes says "Mode: DELETE".

  - It lists again and removes only what that run listed, so a file uploaded after the dry run is judged afresh.
  - It removes only files last written more than a day ago (`--older-than <hours>` can raise that; away from the local stack it can't go under 24).
  - Just before each batch goes it reads `songs` once more, and keeps any file a row has appeared for.
  - It prints `removed <path>` for each file as it goes and stops at the first step that fails; what it printed before then is gone, the rest is untouched, and running it again carries on.
  - Without `--yes-delete-on` naming the project it prints the target and stops. There is no undo: Storage has no trash.

On the local stack `npm run db:sweep` needs nothing set, and `--delete` needs no `--yes-delete-on`. A local stack shared between worktrees gets `--user` with `--delete`, or it removes the orphans another session's tests have just made.
