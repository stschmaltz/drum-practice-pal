# Drum Practice App: Project Plan

Source doc: https://claude.ai/artifact/SAx3ua9hELu16AjJQcbPbo (Nov 22, 2026). This file is the in-repo copy agents read.

[Practice roadmap and dispatch order for Units 24–32](#running-the-practice-roadmap)

## Vision and MVP scope

A tab-first drum practice tool: upload a Songsterr Guitar Pro export once, then jump straight into saved loops at your saved speed, on phone, tablet or laptop. No original audio; playback is the file's synth tracks plus a metronome.

**In the MVP**

- Accounts and sync across phone, tablet and laptop
- Upload .gp files into a song library
- Jam mode: whole song, follow cursor, read-along while jamming
- Loop practice: saved bar ranges with a name and current speed; the target is always full speed (100%)
- Speed shown as both % and BPM, editable either way
- Session log per loop, so progress has a history
- Loop states: active and finished, reopenable, history kept either way
- Playback controls in both modes: metronome with volume, song volume (everything the tab plays but the metronome), mute drums, drums only (mute every other track), count-in (off / 1 bar / 2 bars, at start only or before every repeat)
- Keyboard shortcuts, which also gives Bluetooth page-turner pedal support
- Installable PWA with offline playback of cached songs

**Out of the MVP**

- Original audio or audio sync
- Auto speed trainer
- Stats charts and streaks
- Setlists
- Editing tabs

## Key decisions

| Area          | Decision                                                                                                                             | Why                                                                     |
| ------------- | ------------------------------------------------------------------------------------------------------------------------------------ | ----------------------------------------------------------------------- |
| Frontend      | Vite + React + TypeScript SPA, React Router, Tailwind                                                                                | No SSR needed; React has the deepest agent and library support          |
| Tab engine    | alphaTab (`@coderline/alphatab`) with its Vite plugin                                                                                | Parses .gp, renders drum notation, plays, loops, speed, mute, metronome |
| Server state  | TanStack Query                                                                                                                       | Caching, optimistic updates, retry for flaky Wi-Fi                      |
| Backend       | Supabase: Postgres, magic-link auth, Storage, RLS                                                                                    | Relational data fits; files and auth in one place; local CLI for tests  |
| Offline       | vite-plugin-pwa (Workbox) + Dexie over IndexedDB                                                                                     | Cached .gp files, offline playback, queued session writes               |
| Tests         | Vitest + Testing Library; Playwright with phone, tablet, desktop profiles                                                            | Unit, component and e2e across all three device sizes                   |
| Hosting       | Cloudflare Workers (static assets)                                                                                                   | Free, fast, static SPA                                                  |
| Speed model   | Store `speed_ratio`; derive BPM from the tempo at the loop's first bar                                                               | Songs can change tempo mid-song, so one BPM per song is wrong           |
| Loop states   | `active` or `finished`, reopenable, history always kept                                                                              | Shows what's on the go and what you've done                             |
| Layout        | alphaTab page layout at 768 px and up; horizontal scroll below. The score takes the page's whole width; loops are a sheet over it    | A full page of drum notation doesn't fit a portrait phone               |
| Count-in      | Custom scheduler on top of alphaTab playback events                                                                                  | Built-in count-in doesn't cover "before every repeat"                   |
| Test fixtures | Synthetic files generated from alphaTex and exported to GP7 by alphaTab, committed; real Songsterr exports kept local and gitignored | Deterministic tests without committing copyrighted tabs                 |
| Input formats | Guitar Pro (.gp, .gpx, .gp3-5). Not MIDI                                                                                             | alphaTab imports GP, MusicXML and alphaTex; it only exports MIDI        |

## Data model

The following tables are owned by `user_id` with row-level security (`song_sessions` from Unit 21, `outside_practice` from Unit 22, `free_sessions` from Unit 23, `free_practices` from Unit 24; `song_links` from Unit 14 is described in its unit). Files live in Storage at `gp-files/{user_id}/{song_id}.gp`.

**songs**

| Field                  | Type          | Notes                             |
| ---------------------- | ------------- | --------------------------------- |
| id                     | uuid          | PK                                |
| user_id                | uuid          | FK auth.users                     |
| title, artist          | text          | Read from the file, editable      |
| file_path              | text          | Storage path                      |
| file_hash              | text          | SHA-256, blocks duplicate uploads |
| original_tempo         | numeric       | BPM at bar 1                      |
| bar_count              | int           | From the score                    |
| drum_track_index       | int, nullable | The drum kit (`drumTrackIndexOf`) |
| created_at, updated_at | timestamptz   |                                   |

**loops**

| Field                  | Type                       | Notes                                         |
| ---------------------- | -------------------------- | --------------------------------------------- |
| id                     | uuid                       | PK                                            |
| user_id, song_id       | uuid                       | FKs; delete song cascades                     |
| name                   | text                       | "Chorus fill"                                 |
| start_bar, end_bar     | int                        | 1-based, inclusive, start <= end <= bar_count |
| speed_ratio            | numeric                    | Current speed, 0.25 to 2.0, default 1.0       |
| status                 | enum `active` / `finished` |                                               |
| finished_at            | timestamptz, nullable      | Set on finish, cleared on reopen              |
| last_practiced_at      | timestamptz, nullable      | Denormalized for the "on the go" list         |
| created_at, updated_at | timestamptz                |                                               |

**practice_sessions**

| Field            | Type        | Notes                                                            |
| ---------------- | ----------- | ---------------------------------------------------------------- |
| id               | uuid        | PK, generated client-side so offline writes are idempotent       |
| user_id, loop_id | uuid        | FKs; delete loop cascades                                        |
| started_at       | timestamptz |                                                                  |
| duration_seconds | int         | Playback time only                                               |
| speed_ratio      | numeric     | The speed most of the session was played at (the later on a tie) |
| repeats          | int         | Loop passes completed                                            |

**song_sessions** (Unit 21: practice of the whole song, not a loop)

| Field            | Type                                 | Notes                                                                     |
| ---------------- | ------------------------------------ | ------------------------------------------------------------------------- |
| id               | uuid                                 | PK, generated client-side so offline writes are idempotent                |
| user_id, song_id | uuid                                 | FKs; delete song cascades                                                 |
| source           | enum `tab` / `original` / `drumless` | What was sounding: the tab's synth, or a YouTube recording                |
| started_at       | timestamptz                          |                                                                           |
| duration_seconds | int                                  | Playback time only                                                        |
| speed_ratio      | numeric                              | The tab's speed or the video's rate, most of the session (later on a tie) |

**outside_practice** (Unit 22: practice done away from the app, added by hand)

| Field        | Type        | Notes                                                                   |
| ------------ | ----------- | ----------------------------------------------------------------------- |
| id           | uuid        | PK, generated client-side so a save pressed again can't add it twice    |
| user_id      | uuid        | FK auth.users                                                           |
| practised_on | date        | A local calendar day, not an instant, so a change of zone can't move it |
| minutes      | int         | 1 to 1440                                                               |
| note         | text, null  | Optional, short ("Drumeo: paradiddles")                                 |
| created_at   | timestamptz |                                                                         |

**free_sessions** (Unit 23: free practice time, with no song)

| Field                                                          | Type          | Notes                                                                                                                                                               |
| -------------------------------------------------------------- | ------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| id                                                             | uuid          | PK, generated client-side so offline writes are idempotent                                                                                                          |
| user_id                                                        | uuid          | FK auth.users                                                                                                                                                       |
| started_at                                                     | timestamptz   |                                                                                                                                                                     |
| duration_seconds                                               | int           | Sounding time only                                                                                                                                                  |
| bpm                                                            | int           | Most-played BPM and meter pair, later on ties. From 25 choose within the most-played backing, including click alone.                                                |
| beats_per_bar, beat_unit                                       | int           | The meter of that same setting                                                                                                                                      |
| last_click_bpm, last_click_beats_per_bar, last_click_beat_unit | int, nullable | Unit 24. Last sounding click-only setting for named practice recall. All absent or all present with the same bounds as the session setting.                         |
| practice_id                                                    | uuid, null    | Unit 24: FK; null for "Just practising", and set to null when the practice is deleted                                                                               |
| groove                                                         | text, null    | Unit 25: the groove most of it was played to; null for the click alone                                                                                              |
| drill                                                          | text, null    | Unit 33: the drill it was played on (its key in the app's catalogue); null for practice on the metronome's page. A drill's session has no practice_id and no groove |

**free_practices** (Unit 24: something worked on in free practice)

| Field                  | Type                  | Notes                                                                                                |
| ---------------------- | --------------------- | ---------------------------------------------------------------------------------------------------- |
| id                     | uuid                  | PK, generated client-side so a save pressed again can't add it twice                                 |
| user_id                | uuid                  | FK auth.users                                                                                        |
| name                   | text                  | "Doubles (Jon Wooten)"; unique per user, case ignored. Recall comes from sessions, never from a plan |
| last_practiced_at      | timestamptz, nullable | Set by a trigger from its sessions                                                                   |
| created_at, updated_at | timestamptz           |                                                                                                      |

**Planned routine data (29)**

- `routines` holds the owner, client-generated ID, display name, revision and timestamps. `routine_steps` holds an ordered list with stable step IDs, one position per routine, target kind, optional minute budget, cue, label and optional suggested settings. A starting BPM is a suggestion for a click only. A repeated target is a separate step.
- Use owner-qualified foreign keys to the routine and any saved target. Validate that a loop or recording belongs to the selected song. Removing a routine may cascade only to its steps. Removing a reference leaves a repairable step. No cascade into practice history. Enforce ownership, least-privilege grants, constrained kinds and bounds on the server as well as the client.
- The active position lives on the device. A routine describes intent. It has no duration in Stats, completion record or session table. Portable plans in 30 contain no private IDs.

**user_settings**

| Field                          | Type                          | Notes                                                               |
| ------------------------------ | ----------------------------- | ------------------------------------------------------------------- |
| user_id                        | uuid                          | PK                                                                  |
| metronome_on, metronome_volume | bool, numeric                 |                                                                     |
| count_in_bars                  | int                           | 0, 1 or 2                                                           |
| count_in_mode                  | enum `start` / `every_repeat` |                                                                     |
| drums_muted_default            | bool                          |                                                                     |
| week_starts_on                 | smallint                      | 0 (Sunday) to 6, default 1 (Monday); see "After 21: weekly streaks" |

**Rules**

- Displayed BPM = `speed_ratio` x tempo at `start_bar` (jam mode uses the current bar). Editing BPM writes back a ratio.
- A session is logged when loop playback stops after at least 30 seconds of play time (tunable constant), at the speed most of it was played at (the later on a tie), not the speed it ended on.
- The same rules log a whole-song session (Unit 21) for the tab played with no loop set, or a YouTube recording playing in the app; a recording's time counts while the page is hidden if the video plays on (a loop's and the tab's do not). Spotify and other links open outside the app and are never timed.
- Reaching 100% prompts "Mark finished?"; it never finishes a loop automatically. A loop's speed is saved as it is played (no "Save speed").
- A song is "in progress" when any of its loops is active; this is derived, not stored.

## Agent workflow

A unit runs through the stages its size needs, each agent starting cold and picking up from files in the repo, not chat history. The sizes (Small, Standard, Full), what each stage is for and how a cycle is kept short are in AGENTS.md, Stage workflow; the steps are `.claude/commands/unit.md`, and each stage's prompt is its agent in `.claude/agents/`.

1. **Build**: implements the unit to its acceptance criteria, with the tests that prove each one.
2. **Test** (Full only: a migration, something newly recorded, or shared machinery): attacks the risky pieces.
3. **QA** (Standard and Full): runs the app at phone, tablet and desktop sizes and tries to break it.
4. **Review** (Standard and Full; by hand at Small): reviews the full branch diff at PR-reviewer level (ignored errors, pagination, partial failures, test teardown), fixes what it confirms and tidies as it goes. Only the January stack has a separate Readability stage between QA and Review.

If QA finds a blocker or a major, a Build agent fixes it from QA's notes and QA checks those issues again before Review. For Units 24–32 and any follow-up stacked on them, leave the reviewed PR open with checks green until Shane says to merge the stack. The usual merge step applies elsewhere.

**Repo conventions**

- `AGENTS.md` at the root: stack, commands, folder structure, naming and patterns. Later units update it when a pattern is set.
- `docs/units/NN-name.md`: one handoff note per unit. Each agent appends its own section, about a page: what it did, decisions, open issues, how to verify.
- Use a single branch and PR for each unit. Keep one commit per stage.
- Every stage ends green: `npm run check`, and the e2e specs for what it changed. CI runs the whole e2e suite on the PR.
- An open issue that a stage hands to a later unit gets a line in that unit's **Carried forward** list below, with the note it came from, so a later agent doesn't have to find the issue by rereading the notes. The unit that picks an item up deletes its line.
- Carried forward lists are kept short (AGENTS.md, Stage workflow): a question for Shane is asked in the unit's report with a recommendation, never parked as a line; nothing is carried a third time (the next Review fixes it, moves it to the Accepted section with its reason, moves it to Open human checks, or deletes it); a unit that changes a screen rewrites the lines about that screen.
- Every unit's section says what it does for a drummer and what it can't, and lists what the agent decided without asking (`docs/product.md`: What the app is for; What a unit's section says).
- **Human check** items are for Shane on a real device (mostly iOS audio). Agents can't hear playback.

## Units of work

Units run in order. Each is sized for one Build agent session. Unit 01 proves the audio stack on real devices before anything is built on it.

Handoff notes written before the Visual design unit was added call the release unit "Unit 12". It is Unit 13 now.

| #   | Unit                                        | Depends on |
| --- | ------------------------------------------- | ---------- |
| 00  | Scaffold, conventions, CI, preview deploys  |            |
| 01  | Spike: alphaTab on real devices             | 00         |
| 02  | Supabase schema, auth, storage              | 00         |
| 03  | App shell and auth UI                       | 02         |
| 04  | Song library and upload                     | 03         |
| 05  | Player core                                 | 01, 04     |
| 06  | Jam mode                                    | 05         |
| —   | Hosted setup (configuration, not a unit)    | 05         |
| 07  | Count-in                                    | 05, hosted |
| 08  | Loops                                       | 06, 07     |
| 09  | Practice sessions and progress              | 08         |
| 10  | Keyboard shortcuts and pedals               | 09         |
| 11  | PWA and offline                             | 09         |
| 12  | Visual design                               | 11         |
| 13  | Polish and release                          | all        |
| 14  | Songs with recordings                       | 13         |
| 15  | Play-along player, markers, recording loops | 14         |
| 18  | Songs from a link alone                     | 14         |
| 19  | The tab follows the video                   | 14         |
| 16  | Songs first and practice progress           | 13         |
| 17  | Stats that say something                    | 16         |
| 20  | Loose ends                                  | 14, 17     |
| 21  | Practice time for the whole song            | 17, 19     |
| 22  | Practice outside the app                    | 21         |
| 23  | Free practice                               | 21         |
| 24  | Named practices                             | 23         |
| 25  | Backing grooves                             | 24         |
| 26  | First listen in Jam                         | 06, 21     |
| 27  | Timed routines in Free practice             | 24, 25     |
| 28  | Bring songs and loops into routines         | 26, 27     |
| 29  | Save a routine and resume it                | 28         |
| 30  | Bring in a coaching plan                    | 29         |
| 31  | One riff, three feels                       | 25, 29     |
| 32  | Private practice review                     | 17, 21–25  |
| 33  | Drills and rudiments                        | 23         |

### 00 Scaffold, conventions, CI, preview deploys

**Goal:** an empty app that builds, tests and deploys, with conventions every later agent follows.

- Vite + React + TS (strict), React Router, Tailwind, TanStack Query, ESLint, Prettier
- Vitest + Testing Library, Playwright with phone (390x844), tablet (820x1180) and desktop (1440x900) projects
- Folder structure per `AGENTS.md`
- Fixture script: alphaTex sources exported to GP7 via alphaTab: a 16-bar 4/4 groove at 120 BPM; a tempo change (120 to 90 at bar 9); multi-track (drums, bass, guitar); a 3/4 song
- `AGENTS.md`, `docs/plan.md`, `docs/units/`
- GitHub Actions: typecheck, lint, unit tests, e2e on PRs. Cloudflare Workers Builds preview deploy per PR (was Pages; see docs/units/00-scaffold.md)

**Acceptance:** fresh clone runs with `npm i && npm run dev`; all scripts pass; a PR gets a preview URL; fixtures regenerate with one command.

**Test focus:** a smoke test per tool. **QA focus:** preview URL loads at all three sizes.

### 01 Spike: alphaTab on real devices

**Goal:** prove the audio stack before building on it. Output is a findings note plus player code worth keeping.

- A `/spike` route: load a fixture, render drum notation, play, loop bars 5 to 8, speed 25% to 200%, mute the drum track, metronome on/off
- Try the default soundfont and at least one alternative with better drums; pick one
- Test page layout vs horizontal layout at each size
- Record: iOS audio unlock behavior, start latency, loop seam quality, memory with the multi-track fixture

**Acceptance:** findings note answers: which soundfont, which layout per breakpoint, iOS workarounds needed, whether count-in can hook playback events cleanly. Go/no-go on alphaTab.

**Test focus:** light. **QA focus:** all controls at all three sizes. **Human check:** play it on phone, tablet and laptop; listen to the loop seam and drum sound. Skip Readability; Unit 05 cleans up kept code.

### 02 Supabase schema, auth, storage

**Goal:** the backend from the Data model section, versioned and testable locally.

- Migrations for `songs`, `loops`, `practice_sessions`, `user_settings`, enums, cascades, check constraints (bar range, ratio bounds, count-in values)
- RLS: every table scoped to `auth.uid()`; Storage bucket `gp-files` with per-user path policies
- Magic-link auth; `user_settings` row created on signup (trigger)
- Generated TypeScript types committed; seed script with a demo user, songs and loops

**Acceptance:** `supabase start` + migrations + seed run clean; user A can't read or write user B's rows or files.

**Test focus:** RLS and constraint tests against local Supabase. **QA focus:** reset and reseed from scratch; inspect policies.

### 03 App shell and auth UI

**Goal:** a signed-in shell to hang features on.

- Routes: `/login`, `/` (On the go), `/library`, `/songs/:id`, `/settings`; SPA fallback already handled by `not_found_handling` in `wrangler.jsonc`
- Magic-link login, sign-out, auth guard, session refresh
- Responsive nav: bottom tabs on phone, sidebar on tablet and desktop
- Typed Supabase client and a query-hook pattern in `src/lib` that later units copy; documented in `AGENTS.md`
- Settings page reading and writing `user_settings`

**Acceptance:** change a setting on one device, see it on another after refresh; signed-out users land on `/login`.

**Test focus:** auth guard, settings round trip, hook pattern. **QA focus:** nav at all sizes, expired sessions.

### 04 Song library and upload

**Goal:** get files in and find them again.

- Upload .gp, .gp5, .gpx (and .gp3/.gp4) by picker and drag-and-drop; reject MIDI with a message pointing to Songsterr's Guitar Pro export
- Parse in-browser with alphaTab: title, artist, tempo at bar 1, bar count, percussion track index
- SHA-256 hash; duplicate upload warns and offers to open the existing song
- Upload to Storage, insert row; roll back the file if the insert fails
- Library: search title or artist, sort by recently practiced or added; edit title and artist; delete with confirm (removes file, loops, sessions)

**Acceptance:** a Songsterr GP export uploads with correct metadata; a non-GP or corrupt file shows a clear error and creates nothing; a file with no drum track uploads with `drum_track_index` null and a note in the UI.

**Test focus:** metadata per fixture, dedupe, rollback, delete cascade. **QA focus:** big files, slow network, cancel mid-upload, phone file picker.

### 05 Player core

**Goal:** one player module every screen uses.

- `PlayerService` wrapping alphaTab: load, render, play, pause, stop, seek to bar, set range, loop on/off, speed, metronome volume, track mute; typed events (position, bar changed, loop wrapped, finished)
- `usePlayer` hook; shared controls bar: play/pause, speed, metronome toggle and volume, drums mute
- Layout per breakpoint and the soundfont from Unit 01; iOS audio unlock on first tap
- Screen Wake Lock while playing
- Defaults from `user_settings`

**Acceptance:** speed, mute and metronome change live without restarting playback; the service disposes cleanly on route change.

**Test focus:** service state machine with alphaTab mocked; controls bar tests. **QA focus:** rapid toggling, switching songs mid-play, rotation. **Human check:** sound and responsiveness on each device.

### 06 Jam mode

**Goal:** read along with the whole song.

- Song page opens in jam mode: full score, follow cursor, auto-scroll
- Tap or click a bar to seek
- Header: song, current % and BPM (ratio x tempo at the current bar)
- Speed resets to 100% on open

**Acceptance:** cursor stays in view at every size and through tempo changes; seeking lands on the tapped bar.

**Test focus:** BPM-at-bar helper against the tempo-change fixture; seek. **QA focus:** long songs, scroll fighting the cursor, landscape phone.

### Hosted setup (before Unit 07)

**Goal:** the app runs on an HTTPS preview URL against a hosted Supabase project, so the iOS audio checks can happen before count-in is built on that audio. Moved here from the release unit. It is configuration, not a unit: no Build, Test, QA pipeline. Creating the project and entering its settings need Shane's Supabase and Cloudflare accounts; an agent can prepare the values and verify the result.

- Production Cloudflare Workers: `VITE_SUPABASE_URL` and `VITE_SUPABASE_PUBLISHABLE_KEY` as Workers Builds variables. Until then every preview shows the "not connected" message. Decide whether previews share the production project
- Hosted Supabase project: apply the migrations, and settle how later migrations reach it (by hand with `supabase db push`, or from CI on merge)
- Hosted auth settings. `supabase/config.toml` only configures the local stack, so each of these is set again on the project: Site URL and redirect allow-list for the production and preview Workers hosts; the sign-in email template with the 6-digit code; a real SMTP sender (the built-in one is rate-limited and meant for testing)
- Close password sign-up, which is open and auto-confirmed with the local settings: turn on email confirmations, and consider turning sign-ups off once the account exists

**Acceptance:** a preview URL signs in with an emailed code on an iPhone and plays a song. Then the Unit 01 and Unit 05 rows of Open human checks are done.

### 07 Count-in

**Goal:** the count-in options from the MVP scope.

- Off, 1 bar, 2 bars; at start only, or before every loop repeat
- Clicks follow the meter and the tempo at the start bar x current speed; accented first beat
- Scheduled on the AudioContext clock; playback resumes on the downbeat
- Big visual beat counter, readable from the throne
- `user_settings` defaults, overridable from the controls bar
- Drums only: a toggle beside Mute drums that mutes every track except the drum track, to hear the part on its own. `PlayerService.setTrackMuted` already mutes any track, so this is a service method and a button. The two toggles exclude each other, it is off on open, it is disabled for a song with no drum track, and it changes live like the other options

**Acceptance:** count-in matches meter and speed, including 3/4 and after a tempo change; "every repeat" pauses at loop end, counts in, resumes on the downbeat. With Drums only on, the multi-track fixture plays the drum track alone, and turning it off restores the other tracks without restarting playback.

**Test focus:** pure scheduler function (tempo, meter, ratio, bars to click times), tested exhaustively. **QA focus:** toggling mid-loop, extreme speeds. **Human check:** by ear.

**Carried forward** (all from 01 Findings unless noted)

None left: every item was built in Unit 07 or is by ear, and those are rows of Open human checks (Unit 20 triage, `docs/loose-ends.md`, 07.1 to 07.8).

### 08 Loops

**Goal:** save and play practice sections.

- Select a bar range: tap start bar, tap end bar (drag on desktop); highlight it
- Save with name, current speed, optional target speed
- Loop panel: bottom sheet on phone, side panel on tablet and desktop
- Play a loop: sets range, looping and saved speed
- Speed control shows % and BPM, editable either way, with nudge buttons; "Save speed" writes the new current speed
- Edit name, range, target; delete with confirm

**Acceptance:** a saved loop opens on another device at the same range and speed; BPM shown equals ratio x tempo at the loop's first bar.

**Test focus:** ratio and BPM helpers, range validation, loop hooks. **QA focus:** selecting on a phone, ranges across tempo changes, single-bar loops.

### 09 Practice sessions and progress

**Goal:** remember what you practiced and what's on the go.

- Session tracker: play time and loop passes; logs on stop after 30+ seconds or on leaving the page; updates `last_practiced_at`
- Loop history: one row per day practised, with the day's play time, the speed most of it was played at, and its passes (a row per session until Unit 20, batch 5)
- Hitting target speed prompts "Mark finished?"
- Finish and reopen loops; history kept
- Home (On the go): active loops by last practiced, with song, current and target speed, last date; one tap into practice. Finished tab beside it

**Acceptance:** a minute of practice creates one session with the right speed and duration; finish and reopen move the loop between tabs.

**Test focus:** tracker logic with fake timers; status transitions. **QA focus:** closing mid-session, speed changes mid-session, many loops.

### 10 Keyboard shortcuts and pedals

**Goal:** hands-free-ish control from a laptop or page-turner pedal.

- Space play/pause; up/down speed +/-5%; left/right and PageUp/PageDown previous/next loop; M metronome; D drums mute; S drums only; C cycle count-in; ? overlay
- Ignored while typing in inputs

**Acceptance:** every shortcut works in jam and loop modes; a pedal sending PageUp/PageDown or arrows switches loops.

**Test focus:** key mapping and input guard. **QA focus:** focus traps, open modals. **Human check:** a real pedal.

### 11 PWA and offline

**Goal:** works at the jam space with bad Wi-Fi.

- Manifest, icons, installable on iOS, Android, desktop
- Service worker caches app shell, alphaTab worker files, soundfont
- Opened songs cached in IndexedDB; library and loops readable offline via persisted query cache
- Session logs and speed or status changes queue offline, flush on reconnect, idempotent by client ids
- Offline banner; uploads disabled offline

**Acceptance:** offline, a previously opened song plays its loops and the session syncs after reconnect with no duplicates.

**Test focus:** queue and flush; Playwright offline mode. **QA focus:** dropping offline mid-session, two devices editing one loop. **Human check:** practice in airplane mode on your phone.

**Carried forward**

None left: each item was dealt with in 11 Build or handed to Unit 13 (see docs/units/11-pwa-offline.md, Decisions).

### 12 Visual design

**Goal:** make it look and feel like a finished app. Until here every unit has used plain neutral styling; this unit changes how things look and nothing about what they do.

- Design tokens in the Tailwind theme (colour, type scale, spacing, radius, shadow), replacing the ad hoc classes in `src/components/styles.ts` and the pages
- Identity: name treatment, app icon and theme colour, shared with the PWA manifest from Unit 11
- Every screen redrawn on the tokens: login, On the go, library, song page (jam header, controls bar, loop panel, count-in counter), settings, the shortcut overlay
- Controls bar: icons with labels, and a layout that fits a phone without four rows
- The score: alphaTab's colours, cursor and bar highlight matched to the theme, and a notation size readable from the throne
- Empty, loading and error states designed, not just present; motion kept small and off under `prefers-reduced-motion`
- Kept from earlier units: WCAG AA contrast, 44 px touch targets, visible focus rings

**Acceptance:** every screen and state at all three sizes uses the tokens, with no one-off colours; e2e passes with no change to behaviour; Shane signs off on the screenshots.

**Test focus:** e2e stays green; contrast checks on the token pairs. **QA focus:** before and after screenshots of every screen and state at all three sizes. **Human check:** look and feel on the phone at the kit, in a dim room and a bright one.

**Carried forward**

None left: each item was dealt with in 12 Build or moved to Unit 13 (see docs/units/12-visual-design.md, Carried forward).

### 13 Polish and release

**Goal:** ship it to yourself.

- Check that no screen lacks an empty, loading or error state, and that touch targets are 44 px+ (designed in Unit 12)
- Full e2e journey on all three profiles: sign in, upload, jam, save loop, practice, hit target, finish
- Production release on the hosted project from the Hosted setup step; re-check its auth settings against `supabase/config.toml`
- README

**Acceptance:** the journey passes in CI; a real-device pass finds nothing blocking.

**Test focus:** the e2e journey. **QA focus:** first-run experience. **Human check:** a week of real practice.

**Carried forward**

None left: every line here was closed by a batch of Unit 20 (`docs/loose-ends.md` has each one's evidence, fix and test; batch 3 closed the last six). What was accepted is in the Accepted section near the end of this plan; decisions with nothing to build are in Unit 20 only.

### After 13: practice feedback

Shane's first pass after the MVP (branch `practice-feedback`): the score takes the whole width with the loops as a sheet over it at every size; no per-loop target (100% always, column dropped; not additive, which was fine with no users yet); the loop's speed saves itself as it is played; MuseScore General's drum kit layered over Sonivox for a snare that sounds like one.

**Carried forward**

None left: how the kit sounds, and a drum track on another kit program falling back to Sonivox's kit, are in the "Drum sound" row of Open human checks (Unit 20 triage, A13.1).

### 14 Songs with recordings

Re-walked on 2026-11-27 against Unit 16's screens (Songs list at `/`, a song's overview at `/songs/:id` with no player, the whole song at `/songs/:id/play`, a loop's practice screen), with `/design`. Shane asked for it next: a YouTube player inside the app, Spotify links opening Spotify. The first draft of this unit also let a song be added from a link alone; that is now Unit 18, so this unit is worth using alone for the songs already in the app and touches no file column.

**Goal:** a song in the app can be played along to with the real recording, at any point in learning it, with its tab readable under the video. Written to `docs/product.md`.

**For whom and when** (jobs 1, 4 and 5 there; job 2 is Unit 15):

- A song being learned from its tab: between loops, hear the real thing, or a drumless version, and read the tab while it plays
- A song already down: two taps from the Songs list to playing along with the recording
- A sitting's first minutes: "what does this actually sound like" before any loop is made

Nothing here waits for loops to exist or be finished.

**What the services allow** (from memory unless marked; Build checks each before relying on it and writes what it found into its note)

- YouTube embeds play inside the app with YouTube's own controls: play, seek, and speed from 0.25x to 2x. `playsinline=1` keeps iOS out of fullscreen. The first Play has to be a tap on the video itself (YouTube's rule), so "taps to sound" always includes it
- Some videos refuse to be embedded, often a label's official upload (the player shows its own "Video unavailable" card; error codes 101 and 150 are only visible through the IFrame API, which this unit does not load). So the app always shows "Open in YouTube" beside the video, not only after a failure it cannot see
- Embeds can show ads, and on iOS they stop when the screen locks
- Spotify can't be slowed, and its embed plays full tracks only for a browser logged into Spotify. So a Spotify link always opens Spotify (the app, on a phone). The app says so where the link is added: for slowing a song down, add a YouTube link
- Neither works offline, and neither gives the app its audio, so drums out is a second link to a drumless version. The tab's synth already does drums out with Mute drums
- A pasted link's title is not fetched: the song already has its title and artist from the tab
- Checked in 14 Build against YouTube's and Spotify's own pages (docs/units/14-recordings.md, "What the services allow, checked"): an embedded player must be at least 200 by 200 px (the frame element itself, measured at every width from 320 px in `recordings.spec.ts` since 14 QA) and its frame must send a Referer (`referrerpolicy="strict-origin-when-cross-origin"`, or the player shows error 153); `rel=0` keeps the end screen's related videos to the same channel, it doesn't remove them; the speeds on offer are per video

**Scope**

- **Links on a song:** one Original, one Drumless, any number of Other (a lesson, a drum cover)
  - Accepted: YouTube (`watch?v=`, `youtu.be/`, `/shorts/`, `/live/`, `/embed/`, `music.youtube.com`, a `t=` or `start=` kept as the start time), Spotify (`open.spotify.com/track/…` with or without an `intl-xx` segment, `spotify:track:…`), and any other `https` URL as a plain link. Share-sheet tracking parameters (`si`, `feature`, `utm_*`, `pp`) are dropped. Anything else is refused with fixed copy, and so is a host that only looks like one (`youtube.com.evil.test`) and, with copy of its own, an address with a `user:password@` part
  - A paste with words round the link (a share sheet's "Song title https://youtu.be/…") is taken as its first address, less the punctuation a sentence puts after it, and the field shows what was kept. Words with no such address in them are refused as before. From 14 Review the same holds for a link pasted alone: brackets, angle brackets or quotes round it, and a full stop or comma after it, are never part of it (so `https://youtu.be/<id>.` is the video, not a link to a page YouTube doesn't have), a closing bracket is kept when its opening bracket is inside the address (`…/wiki/Rush_(band)`), and YouTube's or Spotify's own host typed without `https://` is found among words too ("Song title youtu.be/…"); any other site needs its scheme there, to be told from a word with a full stop in it
  - Parsing is a pure module (`src/features/recordings/songLinks.ts`): provider, video or track id, start seconds, canonical URL, the label of its host ("YouTube", "Spotify", or the host name)
  - Adding, changing and removing a link is online only (the four parts in AGENTS.md), on the song's overview
- **The song's overview (`/songs/:id`) gains "Play along"** above the loops, for every song: one button per way of hearing the song that it has, in this order: "Tab" (what "Play whole song" was, and there from the first render), "Original", "Drumless". With no links, a quiet "Add a recording" sits where the buttons would be; it never looks like something is missing. "New loop" is on its own row under the block. One layout with or without links, so nothing already drawn moves or changes when the links are read on a cold load (14 QA issue 7): what arrives joins the end of the buttons' row
  - Other links are a quiet list under the buttons: each named for what the app recognised ("YouTube video", "Spotify track"), otherwise its host and the start of its path, with a number when two share a name ("YouTube video 2"), never the raw address (which is in its title and accessible name), three of them and then "Show all n links"
  - "Original" / "Drumless" on a YouTube link opens the song's play screen on that source
  - On a Spotify or other link the button is a link out (`target="_blank"`, `rel="noopener noreferrer"`), named for where it goes ("Original on Spotify")
  - "Manage recordings" (in the header's More menu, and what "Add a recording" opens) is a small form in the page: a URL field per kind with what it was recognised as there (a YouTube video in an Other field "Opens in YouTube"; only an Original or Drumless plays in the app), the note about Spotify and speed, Save, and Remove per link, on its field's row at every width. Opening it puts focus in the first empty field with a mouse or trackpad, and on the form itself on a touch screen (no keyboard until a field is tapped)
  - A form opened again while its save is still on its way is locked and shows what is being saved, not the links as they were before
  - A save whose form was left before it answered (the page's own links stay live while it saves; the nav and the browser's Back can't be locked) still says its failure: on the overview, with Dismiss, to whoever is there when it lands or comes back to it
- **The play screen (`/songs/:id/play`) gets a source switch: Tab, Original, Drumless**, showing only the YouTube sources the song has (a `SegmentedControl`; none when the song has no YouTube link). `?source=original|drumless` picks one from a link; otherwise it opens on Tab. The source is in the URL (`replace`), so Back goes to the song, not through the sources
  - **On a recording source** the video sits in a box that stays on screen (sticky under the top bar; 16:9, full width on a phone up to a third of the window's height, a fixed 356 px wide frame from 1024 px; the frame itself never under 200 px wide or tall, which YouTube's terms require of an embedded player, so on a phone narrower than 356 px the box is taller than 16:9) with "Open in YouTube" under it, locked offline like every other way out. The score stays below, silent, scrolled by hand: the tab's player is paused and its Play, speed, metronome, count-in and loop panel are not shown as if they acted on the video. One line says so: "The video has its own controls. Switch to Tab for loops, speed and the metronome."
  - **Below 768 px the score under a recording is drawn in page layout** (lines wrapping down the page, scrolled with the window under the sticky video), not the one horizontal line the tab's player scrolls for itself: nothing moves that line along for someone with sticks in hand (14 QA issue 2). Switching back to Tab restores the layout for the width. It is a redraw through `PlayerService.setLayout`, never a restart; the paused player keeps its bar, and back on Tab that bar is scrolled back on show
  - **The tab's cursor isn't drawn under a recording** (the orange bar and beat line stood still and read as a playhead: QA after fix round 1, issue 1). It is hidden by a class on the score box, a drawing change only, and is back on its bar on Tab
  - **A phone on its side** (a short window, at least 512 px wide) puts the note and "Open in YouTube" beside the video, so the sticky bar is the 200 px frame, about half the window, and the score has the rest
  - Switching source stops whichever was sounding (the tab's player is paused; the video's iframe is unmounted)
  - The embed is `https://www.youtube-nocookie.com/embed/<id>?playsinline=1&rel=0` plus `start=` when the link had one. No YouTube script or frame loads until a recording source is opened, and none on any other screen
- **Recently played:** opening a recording (the play screen on a recording source, or a link out from the overview) sets `songs.last_played_at` to now, a queued write (the pattern in AGENTS.md, safe to send twice). The Songs list's "recently practised" order uses the later of a song's last practice and `last_played_at`. No session is logged and nothing asks what was played
- **Data:**
  - `song_links`: `id, user_id, song_id, kind ('original' | 'drumless' | 'other'), provider ('youtube' | 'spotify' | 'web'), url (https, at most 2048), created_at, updated_at`; a partial unique index on `(song_id, kind)` where `kind <> 'other'`; references `songs (id, user_id)`, cascades; RLS, revokes and column grants per AGENTS.md. Additive, so the live build keeps working
  - `songs.last_played_at timestamptz null`, client-writable only through a column grant
  - Types regenerated; `tests/db` covers RLS, the grants, the unique index, the https check and the cascade
- Offline: the links are in the persisted cache, so the buttons show; a recording button says it needs a connection (`OfflineNote`) and the tab works as before

**Walk-throughs** (taps from the app being open on Songs)

- _A song being learned, between loops:_ song (1), "Drumless" (2), Play on the video (3). The tab is under it. Back to a loop is three taps to sound: Back (1), the loop's play button (2), Play on its practice screen (3)
- _A song that is down, Spotify link:_ song (1), "Original on Spotify" (2): Spotify opens and plays
- _First link on a song:_ with a mouse or trackpad, song (1), "Add a recording" (2), which lands in the first field, paste, Save (3): the buttons appear. On a touch screen the field is a tap of its own (four and a paste), so the keyboard doesn't come up before it is wanted. The paste can be the share sheet's whole text, title and all
- _No links at all (every song today):_ "Play along" has "Tab", where "Play whole song" was, and one quiet "Add a recording" beside it
- _Offline at the jam space:_ the tab and its loops work; recording buttons, other links and "Open in YouTube" are off and say why
- _Reading along on a phone:_ on a recording the tab is a page under the video; a flick down every few lines, no sideways swipe
- _A video that refuses embedding:_ YouTube's own card says so inside the box, and "Open in YouTube" is right under it

**Acceptance:**

- Every accepted URL form saves a normalised link; a hostile or malformed one is refused with fixed copy and nothing is saved
- An embeddable YouTube link plays in the play screen at phone, tablet and desktop sizes with the tab readable under it, and "Open in YouTube" is always there
- A song's recordings start from its overview without visiting anything else first, and a Spotify link opens Spotify
- No YouTube request is made until a recording source is opened (e2e asserts it)
- A song with no links behaves exactly as before (its way into the whole song is named "Tab", under "Play along"), and nothing about recordings depends on a loop's status
- The YouTube frame measures at least 200 px wide and tall at 320, 360, 375, 390, 820 and 1440 px wide and on a phone on its side (e2e asserts it); below 768 px the score under it is a page that scrolls with the window

**Test focus:** URL parsing as a table (real shapes, share-sheet parameters, `javascript:`, `data:`, `http:`, look-alike hosts, a 3000-character URL); RLS, grants, the unique index and the cascade in `tests/db`; the source switch (what was sounding stops, `?source=` with a kind the song lacks falls back to Tab, Back); online-only gates on link edits; the queued `last_played_at` write. e2e can't play YouTube in CI: route the embed's host to a stub page and assert the frame's URL, that no request to it is made on other screens, and the way out. **QA focus:** a phone in portrait with the video box and the score together, and on its side; pasting from the YouTube and Spotify share sheets; an embed-blocked video; rotation with a video playing; twenty links of kind Other; a very long URL. **Human check:** at the kit, add a YouTube link to a song and play along with the tab under it on the tablet; a drumless link; a Spotify link opening the app on the phone and coming back.

**Not in this unit, and why**

- A song from a link alone, with no tab: Unit 18. It changes four `songs` columns to nullable and every screen that reads them; this unit is useful without it for every song already in the app
- No "Played it through" button and no run-through counts: the app can't see playback in Spotify, and a button that only tells the app what happened is a chore (`docs/product.md`)
- No prompt when a song's loops are finished: recordings are always two taps away, so there is nothing to unlock
- No app-drawn controls over the video (speed keys, pedal, Space), and no markers or loops on a recording: they need the IFrame Player API and are Unit 15
- No play buttons on the Songs list's rows: Shane called the earlier, busier rows too cluttered. See the first open question

**Open questions for Shane** (each with what was built as the default)

- _Is two taps to a recording quick enough,_ or should a Songs row carry one small play-along button for the source used last? Default: rows stay clean, the overview has the buttons
- _Should the video also be on a loop's practice screen,_ to hear the real passage before looping it? Default: no; the practice screen stays about the loop, and Unit 15's loops on a recording answer it properly
- _Where does the sound come from at the kit?_ Spotify plays in the background under the tab on the same phone; YouTube in the background does not. Default: build as above and see
- _Should the tab's cursor move along with the video?_ It needs the tab and the recording lined up (Unit 15's "Later"). Default: the score is scrolled by hand, and Mute all on the Tab source is the way to have a moving cursor over a recording playing elsewhere
- _On a phone in portrait, how should the tab under the video be laid out?_ As one horizontal line (what the tab's player uses on a phone) it showed a bar and a half and stood still (14 QA issue 2). Default, built in 14 QA fix round 1: page layout under a recording below 768 px, which at 390 px wide is one bar to a line, five lines on show under the video, scrolled with the window. The other ways: keep the one line and let a finger drag it, or smaller notation for two bars a line. Look at it at the kit
- _Is "Tab" the right name for what was "Play whole song" on a song with no recording?_ Default, built in 14 QA fix round 1: one "Play along" block for every song with "Tab" in it from the first render, so the page has one layout and nothing moves when the links are read. The other way keeps "Play whole song" until a song has a link, at the cost of the two layouts swapping on a cold load

**Carried forward**

None left: a playing video and a dropped connection (14.3, D8) was built in Unit 20 batch 7 (docs/units/20-loose-ends.md, Batch 7).

Ids are from the Unit 20 triage (`docs/loose-ends.md`). Moved to Open human checks, the "Recordings" row: trying `sandbox` on the YouTube frame with a real video (14.2; it is built only after that check, as a change of its own), and page layout under a recording at one bar to a line on a phone (14.8c). The video beside the score on a phone on its side (14.1) is D7 in Unit 20, with nothing built until that row has been looked at. Accepted: 14.4a, 14.4c, 14.7, 14.8a, 14.8b and 14.8d, in the Accepted section.

### 15 Play-along player, markers and loops on a recording

**Goal:** find the hard parts while playing along, and work them, on the recording itself, so a song with no tab can be practised as fully as one with a tab. Planned in outline; to be detailed with `/design` after Unit 14 has been used at the kit.

**For whom and when** (jobs 2 and 3 in `docs/product.md`): playing the full song while still bad at it, noticing where it falls apart, and keeping that spot without putting the sticks down for long.

- The YouTube source is driven through the IFrame Player API (a `RecordingPlayer` behind an interface, as `PlayerEngine` is for alphaTab), so the app's own controls and keys act on it: Space, speed up and down, back 5 or 10 seconds, and a pedal
- **Mark this spot:** one big button, and one key, drops a marker at the current time while the song keeps playing. Markers list under the video; a tap jumps to a few seconds before one. A marker can be named later, never at the moment it is made
- **Loop a marker:** a loop on a recording is a start and end time on a link (seconds, in place of bars), made from a marker with handles to adjust. It has a saved speed, goes from active to finished, logs sessions, and is listed on its song's overview and counted on the Stats page like any loop (there is no home page since Unit 16); its practice screen is the place to copy (`LoopPracticePage`). With no tempo there is no count-in: a lead-in of a few seconds before the start instead
- On a song with a tab, a marker can become a bar loop instead: "Find it in the tab" opens the loop form with the score, and the marker is kept on the loop
- Time played along is logged by Unit 21 (`song_sessions`, source `original` or `drumless`); this unit adds only what its recording loops need, whose sessions are loop sessions
- To check first: whether `setPlaybackRate` takes rates between the 0.25 steps (if not, a recording loop's speeds are 25, 50, 75, 100%, and the UI says so); how exact `seekTo` is at a loop's seam; whether any of it survives a locked iPhone

**Later, undesigned:** a rough offset between a tab and a recording (bar 1 at 0:07) so a bar loop can jump the video to about the right place and a marker can suggest its bars; a "Down" mark and repertoire view if the Songs tab gets long; adding a song by sharing from the YouTube or Spotify app (`share_target`, Android only).

**Carried forward**

None left: Unit 16's note is in the scope above (Unit 20 triage, 15.1).

### 19 The tab follows the video

Shane after Unit 14 (2026-11-28): "can we make the tabs follow along with the videos at all? maybe we need some sort of auto scrolling". Designed with him the same day: real following from the video's own clock, not a blind scroll at the tab's tempo (which falls out of step at the first pause, seek or speed change). It is the first slice of Unit 15: the player behind an interface starts here, and Unit 15's markers and loops build on it.

**Goal:** while a YouTube recording plays on the song's play screen, the tab shows where the song is: the current bar is marked and kept on screen, through pauses, seeks and YouTube's speed changes.

**For whom and when** (job 4 in `docs/product.md`, reading along, and job 2, finding the hard parts): a drummer playing along to the recording, sticks in hand, who can't scroll. On a phone in portrait the tab under the video is one bar to a line, and Unit 14's QA found it needs a flick every few seconds: this removes the flicks.

**What the service allows** (Build checks each from YouTube's IFrame Player API reference and writes what it found into its note; nothing here is relied on unchecked)

- With `enablejsapi=1` and an `origin` parameter the embedded player answers the IFrame Player API: the current time, the playback rate and its changes, the player's state (playing, paused, buffering, ended), `seekTo`, `playVideo`, `pauseVideo`. Whether it does so on `youtube-nocookie.com`, and whether the API script must be loaded from `youtube.com` or the frame can be driven by `postMessage` alone, is to be checked; the app keeps Unit 14's rule that nothing is requested from YouTube until a recording is opened
- The app can't start a video's sound before the user has tapped the video once (browsers' autoplay rules, YouTube's own); after that, play and pause from the app work
- Ads play in the same frame; the player's clock is the video's, so an ad shifts nothing, but the app should not mark bars while an ad plays if the API says so
- Spotify gives the app nothing: this unit is YouTube only, and says so nowhere a Spotify link shows (there is simply no following there)

**Scope**

- **A `RecordingPlayer` behind an interface** (`src/features/recordings/recordingPlayer.ts`, as `PlayerEngine` is for alphaTab): `subscribe` to `{ seconds, rate, playing }`, `seekTo(seconds)`, `play()`, `pause()`, `dispose()`. `youTubePlayer.ts` is the only module that talks to YouTube's API; a `FakeRecordingPlayer` in `src/test/` drives every test. The video box from Unit 14 mounts it; the frame's address stays built by the parser, with the API's parameters added in the same one place
- **Where the song is, from the video's time** is pure (`src/features/recordings/videoSync.ts`, tests first): the tab's bars in play order with the second each starts at (from the tempos, meters and repeats the player already has: `barStartTempos`, `barMeters`, the played-bars order), `barAtVideoSeconds(barStarts, barOneSeconds, videoSeconds)` and its inverse `videoSecondsOfBar`. Before bar 1's second it is "not started"; after the last bar's end, "ended"
- **Lining the tab up, once per link:** the app can't know where bar 1 falls in a video. Until a link is lined up, a quiet line under the video offers it: "Line the tab up: when bar 1 starts, press" and one big button, "Bar 1 starts now", on once the video has been started, playing or paused (19 QA, question 2: pausing on the downbeat and pressing is the most exact way by hand). Before the video has ever been played it is off, and a tap on it says why ("Press Play on the video first."). The press saves the video's time as the link's `bar_one_seconds`. After that the same place holds "Tab earlier" / "Tab later" nudges (a quarter of a second each, with bar 1's time in the video on show: "Bar 1 at 0:07.25") and "Line up again". Never required: an unlined video plays exactly as in Unit 14
- **Or type the time** (Shane, trying it on 2026-11-28: "let's allow users to enter a timestamp directly"). Beside "Bar 1 starts now" is "Type a time": a field in the same rows (nothing moves) that takes "0:07.25", "83.5", "1:02:03.5" or YouTube's "1m30s" and "1h2m3s" (`parseVideoClock`, pure; "1m90s" is refused), opened on the saved time when there is one (by way of "Line up again"), with a phone's whole keyboard (the decimal keypad has no colon). It needs no playing video, only a connection for the save. What isn't a time is refused in fixed copy and never clamped; the time the field opened on, saved back, sends nothing, even when it was saved by a press to the millisecond
- **Following:** once lined up, the bar the video is on is marked on the score with the highlight the loops use (`setHighlight`, never the orange playback cursor, which stays hidden under a recording) and kept on screen (`showBar`, and the window on a phone): from the first marked bar of a fresh load, at every size and in a phone on its side, and again at once after a rotation, playing or paused. The page turns a line early (19 QA, question 1): when the marked bar is the last one on show, its line goes to the top, so the lines after it are on show before they are played; a bar with the bar after it already on show never moves the page, and between two bars the reader's own scroll is left alone. Per bar, not per beat. It tracks pause, seek, buffering and the video's speed, because it reads the video's own clock (polled while playing, a few times a second, and about once a second while a started video is paused, which is the only way to hear a seek made on YouTube's own bar then). While the score is only read under a recording the score box is never scrolled to the tab's own, hidden cursor, so a turn of the phone or any other redraw leaves the bar the video is on on show. A "Follow" toggle (on by default once lined up, in the URL-free page state) turns the scrolling off for someone who wants to read ahead; the mark stays
- **Tap a bar to hear it:** while lined up, a tap on a bar seeks the video to that bar's start (`seekTo`); the tab's own player stays set aside
- **Space plays and pauses the video** on a recording source once the player has reported ready (the page's other playback keys still do nothing there). It can't start a video that has never been tapped; then the note says to press Play on the video once
- **Data:** `song_links.bar_one_seconds numeric null`, between 0 and 43200, client-writable through a column grant on update (and insert), additive. Saved with the links' existing update (`pointLinkAt`'s pattern: the write asks for its row back), optimistic, online only like the other link edits (a video needs a connection anyway). The save is for the video it was made on: it matches the link only while it still has the address the page knew, so a page that hasn't heard the link was pointed at another video writes nothing onto it and says the recording was changed (no migration: a filter on `url`). Types regenerated; `tests/db` covers the grant and the check. The migration is pushed before the build is live (docs/release.md: the build reads the new column on the play screen)
- **Drift is said, not hidden:** the tab's tempo and a recording's rarely match over four minutes. The nudges are the answer in this unit, and the line under the video says what they are for beside bar 1's time ("Drifting? Nudge the tab")

**Walk-throughs** (from the song's play screen on a recording, the video already tapped to play)

- _First time on a link:_ "Bar 1 starts now" as the song comes in (1 tap). From then on the bar is marked and the page follows
- _Every later time, any device:_ Play on the video. Nothing else
- _The tab runs ahead by the second chorus:_ "Tab later" twice (2 taps), saved
- _A phone on its side:_ the video on the right, the line-up beside it in rows of its own, the score under both from bar 1; nothing to scroll by hand
- _A slow connection, the video tapped before YouTube's script has arrived:_ followed from the moment it arrives, with nothing more to press
- _A hard fill at bar 33:_ tap bar 33; the video jumps there
- _A link never lined up, or a Spotify or other link:_ exactly Unit 14
- _A song whose tab has repeats:_ the mark follows the bars in the order they are played, as the tab's own cursor does
- _Offline:_ no video, so nothing to follow; the tab works as before

**Acceptance:**

- A lined-up video marks the bar it is on and keeps it on screen at phone, tablet and desktop sizes and in a phone on its side, from bar 1 of a fresh load, through pause, seek, a speed change, a rotation and a repeat in the tab, with the bar played next on show under it wherever the window holds two lines
- Every control of the line-up is on screen and takes a tap in every state at 320 px and in a phone on its side, and no state of it moves the score
- "Bar 1 starts now" and the nudges are saved with the link and are there on another device
- A tap on a bar seeks the video to it; Space plays and pauses the video
- An unlined link, a Spotify link and a song with no links behave exactly as before, and nothing is requested from YouTube before a recording is opened

**Test focus:** the sync maths as tables (a tempo change, a meter change, repeats, before bar 1, past the end, a negative offset after nudges, rates of 0.25 to 2); the player interface with the fake (late events after dispose, a seek while buffering, StrictMode, a source switch mid-poll, the link removed on another device while following); the save (optimistic, a failed save puts the old offset back, two nudges in flight); e2e with a stub page that answers the player protocol, for the frame's parameters and one following pass. **QA focus:** a real video at each size and a phone on its side; lining up late or early and nudging; a video with an ad if one turns up; rotation; a long song; the tab with repeats. **Human check:** at the kit, line a song up and play along on the tablet and on a phone in portrait; whether per-bar marking is enough to read from; how far a real recording drifts over a song.

**Not in this unit, and why**

- No following for Spotify or other links: nothing to read from them
- No second sync point or tempo stretch (lining up bar 1 and, say, the last chorus, and stretching between): the nudges come first; do it if Shane finds drift is the norm
- No markers, loops on a recording, speed keys or a pedal: Unit 15, on this unit's player
- The tab's synth does not play along muted to move its own cursor: two clocks would drift from each other, and the highlight already says where the song is

**Asked of Shane** (the questions and the options are in docs/units/19-follow-video.md, QA and "Build (QA fix round 1)")

- _Per bar, or a beat line too?_ Asked on 2026-11-28, default built: per bar
- _A tap on a bar: seek the video, or line up to that bar?_ Asked on 2026-11-28, default built: seek
- _Following on by default?_ Asked on 2026-11-28, default built: yes
- _When the page turns_ (QA question 1): a line early. Built in QA fix round 1
- _Lining up while paused_ (QA question 2): yes, and the off button says why. Built in QA fix round 1
- _The phone's keyboard for "Type a time"_ (QA question 3) and _a phone on its side_ (question 4): the whole keyboard; fixed. Built in QA fix round 1
- _Taking a line-up away_ (question 5) and _keeping a playing frame through a dropped connection_ (question 6): asked on 2026-11-28, not built; the second goes with the loose-ends work
- _YouTube's player API script from `www.youtube.com`, or the frame driven by `postMessage` alone?_ Asked on 2026-11-28 (19 Review), default built: the documented API script, asked for only when a video's frame is drawn
- _A phone on its side narrower than 768 px_ (a line of music doesn't fit between the video and the tab bar), _one line of music at 844 x 390_, _how early a turn should be_ and _the note's place in a phone on its side_: asked on 2026-11-28 (19 QA after fix round 1, 19 Review), default built: as it is

**Carried forward**

None left (19 Review): each line was fixed, accepted below, or moved to Open human checks. The questions are under "Asked of Shane" above.

**Accepted** (each with what would change that)

- From 19 Build: from 768 px, on a song whose sounds failed to load (the status line says so), the video's bar is marked but the score's own box isn't scrolled to it: `showBar` waits for the player to be ready. The sounds are precached and tried again when the connection returns, and a reload puts it right. Revisit if `showBar` is ever let go of its wait for the sounds.
- From 19 QA fix round 1: on a slow connection, a tap on "Bar 1 starts now" in the seconds between starting the video and YouTube's script arriving says "Press Play on the video first." though the video is playing. Until the script arrives the app can't know that it plays, and on a page just opened those words are the true ones; the button comes on by itself when the script lands. Revisit if the script is ever loaded ahead of the frame.
- From 19 QA fix round 1: in a phone on its side, with a link lined up, a keyboard's Tab reaches "Line up again" before the two nudges, though it is drawn after them. It is first in the page so that it and "Bar 1 starts now" stay one element and keep focus through a press, and every control is reached. Revisit if the sideways layout is drawn again.
- From 19 Review: a link removed on another device while this one's focus is in its line-up (a nudge pressed, which then says "It has been deleted…"): the screen goes to Tab, the video and its line-up leave, and focus falls to `<body>`. The screen itself has changed under the reader, as in Unit 14. Revisit with any work on what a removed source does to the play screen.

### 18 Songs from a link alone

Split from Unit 14 when it was re-walked (2026-11-27). Planned in outline; detail it with `/design` after Unit 14 has been used.

**Goal:** a song heard yesterday can be in the app today from a pasted link, with no tab, and played along to badly to find out what is in it (job 1 in `docs/product.md`, for "a song they only have as a link someone sent").

- "Add a song" on the Songs list takes a file as now, or a pasted link with a title and artist (typed; filled from the link's oEmbed only if the browser may call it, which is unchecked)
- `songs.file_path`, `file_hash`, `original_tempo` and `bar_count` become nullable, all set or all null. Every screen that reads them says what it shows without them: the Songs row, the overview (no "Tab" button, no "New loop", a quiet "Add a tab"), the play screen (the recording alone), Stats, the offline file store. The loops trigger that checks `end_bar` against `bar_count` refuses a loop on a song with no tab
- A tab can be added later to a song that began as a link
- A link-only song whose link is Spotify or another site has nothing to play in the app: its overview is the way out and "Add a tab", and says so plainly
- Not additive for a build that assumes the columns are set: two releases (docs/release.md, section 2), or the nullable columns go out a release before anything writes a null

**Carried forward**

None yet.

### 16 Songs first and practice progress

Numbered 16 when main was merged in: main had taken 14 and 15 for recordings while this unit was being built. It was built first, so 14 and 15 build on its screens (see their Carried forward). Its handoff note keeps its first name, `docs/units/14-songs-first.md`.

**Goal:** organise the app the way practice happens: songs, then a song's loops, then practising one loop, with light game-like feedback on progress and a Stats tab. Shane signed off on the "songs first, minimal" mockup on 2026-11-26: plain rows with dividers, one ring or bar per item, one main action per screen; no level names, no cards around list items.

- **Navigation:** Songs · Stats · Settings (bottom tabs below `md`, sidebar from `md`, as now). `/` is the Songs list; the library merges into it (upload by picker and drop, search, sort, edit, delete all kept). `/library` redirects to `/`. The On the go page goes; a finished loop is shown as mastered inside its song.
- **Songs list (`/`):** one row per song: a mastery ring (finished loops of all its loops; a dashed ring with no loops; a full ring and "Mastered" when every loop is finished) and one line under the name ("2 of 4 loops mastered", "No loops yet"). Recently practised first by default. The header carries the streak as a flame and a number of days, hidden at 0 (and the weekly streak beside it, from "After 21: weekly streaks"). Upload is a quiet link-style action, not a big drop box once songs exist.
- **Song overview (`/songs/:id`):** title, artist and "n of m mastered". The loops: active ones first (last practised first), then finished ones below with a trophy. An active loop's row shows its name, bars and saved speed as a percent, a thin bar of that speed towards full speed (100%), and a round play button that opens its practice screen. Edit, history and delete stay in the row's More menu. "New loop" and "Play whole song" are quiet actions (since Unit 14, "Play whole song" is the "Tab" button under "Play along"). This screen doesn't load alphaTab or the file (percent only, as the home page does today).
- **Practice screen (`/songs/:id/loops/:loopId`):** the player set to the loop (range, looping, saved speed), as `useLoopPractice.openLoop` does now. On it: the loop's name, one muted line with the session's play time and passes, the score, the speed in large type with BPM and "n% to full speed", nudge buttons and "Save speed", and one big Play/Pause. Count-in, metronome, drum toggles, keyboard shortcuts and the "Mark finished?" prompt keep working; the loop keys switch to the song's other loops (the URL follows with `replace`). Back goes to the song.
- **Play whole song (`/songs/:id/play`):** today's jam mode. "New loop" opens it with the bar picker open; after the save, the app goes to the new loop's practice screen.
- **Old links:** `/songs/:id?loop=<id>` redirects to that loop's practice screen (`loopPracticePath` changes to the new path), so bookmarks and links from earlier builds still work.
- **Session complete:** removed on 2026-11-27 (it came up at every pause). See "No Session complete pop-up; a summary when you leave" under "From Shane's first try" below: nothing appears while practising, and the song's overview sums the sitting up.
- **Stats (`/stats`):** a Week / Month / All time choice (in the URL) over: practice time, days practised, loop passes, loops mastered; minutes per day for the last 14 days with today marked; a heatmap of practice days for the last 26 weeks; speed over time for a chosen loop (each session's speed); and the badges, earned ones in colour and locked ones with their progress. Charts are SVG drawn by the app on the design tokens (no chart library), each with a text alternative.
- **Data:** everything is derived on the client from the user's sessions and loops; nothing new is stored and there is no migration. Every session of the user is read with `fetchAllPages`. Streaks, totals and badges are pure modules (`src/features/stats/`): a streak is consecutive local calendar days with at least one logged session, ending today or yesterday (the weekly streak, in calendar weeks, is "After 21: weekly streaks"). The badge list is fixed in code (streaks of 3, 7 and 30 days, and since that change of 4, 12 and 52 weeks; 1, 10 and 50 hours; 100 and 1,000 passes; first loop mastered; 5 loops mastered; a song with every loop mastered), each with its progress.
- **Not in this unit:** XP or levels, a daily minutes goal (it would need a `user_settings` column), anything that reads or writes `target_ratio` (dropped after 13, in "practice feedback": "full speed" is always 100%).
- Offline: every new screen reads from the persisted cache like the others, and the Stats page says so when it has nothing cached.

**From Shane's first try (2026-11-27), in this unit before Readability:**

- **Practice screen: focused, with the whole song a toggle away.** The score opens showing only the loop's bars (and a bar either side for context), so nothing else invites a tap. A "Show whole song" toggle draws the whole score; there, tapping or dragging across bars picks a new range and a "Save as loop" bar (name, then save) appears on the screen itself, with no backing out to the song; saving opens the new loop's practice screen (`replace`). Tapping a bar outside the loop never seeks out of it.
- **Speed controls on the practice screen:** keep the round ±5%, and add ±1 BPM steps, typing an exact BPM (tap the BPM) and typing an exact percent (tap the big percent). Each change is saved as it is made, as the nudges are (`useSaveLoopSpeed`), stored as a ratio (`bpmToRatio`).
- **Track mixer:** a per-track mute list (each track by name, on or off) in the controls bar on both player screens, every track on at open, live like the other options (`setTrackMuted`, which Drums only and Mute drums already respect). Not saved per song in this unit.
- **Bar count in the loop form:** the loop form (the jam page's panel and the practice screen's "Save as loop" sheet) says how many bars its range covers ("5 bars", "1 bar"), live as the fields change or bars are picked, and nothing while the fields make no range (`barCountLabel`).
- **Practice screen header (Shane's review of the build):** one sticky band. From 1024 px three columns: back, name and a meta line (bars · time · passes · bar n of N) left; the speed stepper (a pill: its ends ±5%, the percent over the BPM, each tapped to type, quiet ±1 BPM either side of the BPM, a thin bar to full speed under it) on the band's centre; Show whole song, Shortcuts and Play right. Below 1024 px (a phone, and a tablet beside the sidebar) the stepper is a centred row under the name and Play; in a `short` window one row.
- **In the whole-song view the toggle reads "Show the loop"** (it names what a press shows next), the loop stays highlighted until other bars are picked, and a whole range picked there is what plays, so a new loop is heard before it is saved (`useLoopPractice`'s `previewPickedBars`); "Show the loop" or Cancel goes back to the loop's own bars. Time played on picked bars still counts to the loop being practised.
- **The metronome's slider reaches 3 times louder** (`metronomeChannelGain`), and **a loop's name on the song overview opens it**, as its play button does.
- **No Session complete pop-up; a summary when you leave** (Shane, practising on 2026-11-27: the sheet "is kind of buggy and annoying" and "not serving its purpose"; it came up at every pause). Replaces the "Session complete" bullet above. While practising nothing appears: a pause is silent, and the practice screen's time and passes count the whole sitting on that loop (every session since the loop was opened, logged or still open), not the session since the last pause. Leaving the loop (back to the song, or to another loop) ends the sitting. The song overview then shows, once, one line per loop practised in that visit ("Verse fill: 12 min, 80% → 90%", the speed the loop was opened at and the speed it was left at), the streak in days, and any badge earned since the sitting began, with a way to dismiss it; it goes by itself when the overview is left. A sitting under the 30 seconds a session needs shows nothing. Kept in memory only (a reload forgets it), derived from the sessions and loops like the rest; sessions are logged exactly as before.
- **Saving a loop asks what next** (Shane, practising on 2026-11-27: "I want to make a few then go to them"; and after using it, "it should be more obvious what's happening… practice it now or make more loops? right now it just sort of happens"). After a save from the overview's "New loop" form or the practice screen's "Save as loop" sheet, the form's place shows "Saved “Verse”" with three choices: "Practise it now" (the main one), "Make another loop" (the empty form comes back) and the way out ("Back to the song", or "Back to <the loop>" on the practice screen). Nothing happens until one is chosen; picking bars on the score counts as "make another". Neither screen jumps to the new loop by itself.
- **The metronome's sounds change while playing** (done: the engine rebuilds its MIDI and carries on; AGENTS.md, Metronome sounds).
- **Local testing:** "Dev: sign in" on the dev server's login page (done; AGENTS.md, App shell).
- **Song links and the YouTube player are not in this unit:** they are Unit 14, built next, after this unit's PR.

**Acceptance:** at all three sizes a user goes Songs → a song → a loop's practice screen → practises (a pause shows nothing) → goes back to the song, which sums up what was practised, and the e2e journey covers it; on the practice screen the score shows only the loop until "Show whole song", where a new loop can be saved without leaving the screen; the speed can be set by ±1 BPM, a typed BPM and a typed percent; each track can be muted on its own while playing; Stats' totals for the seed user equal sums over their sessions in the database; an old `?loop=` link opens the loop's practice screen; the player, loop, offline and shortcut specs still pass on the new routes.

**Test focus:** streak, totals and badge maths with local-time dates (a DST change, midnight, a gap of one day); routes and redirects; the sitting's sums and the overview's summary. **QA focus:** back and forward through the three levels, deep links, offline, 50 songs and 30 loops in one song, empty states, a phone in landscape. **Human check:** Shane signs off on the screenshots, then practises with the new flow for a week.

**Carried forward**

None yet.

### 17 Stats that say something

Shane after using Unit 16's Stats page (2026-11-27): the idea is good, but the charts don't say enough. Make the page useful, fun and motivating, with enough detail to be interesting, and remove what is only there for fluff. **Not shipped automatically:** the PR is made ready and Shane reviews it. Song links (Unit 14) come after.

**For whom and when:** a drummer between sessions asking three things: am I showing up, is each loop getting faster, and what have I been neglecting. Every number on the page answers one of them; a graphic that shows a shape without its numbers and dates goes or gains them.

- **Totals compare with the period before:** practice time, days practised and loops mastered (no "Loop passes": a pass of one bar and of sixteen count the same). Week and Month show each total with its change against the previous week or month ("42 min, 12 min more than the week before"), and no change at all while the period before has no practice in it; All time shows none. The streak line gives the current and the longest streak (and a second line the weekly one, from "After 21: weekly streaks"). Play time under a minute is "<1 min" everywhere, never "0 min".
- **Last two weeks:** each bar carries its minutes, and its weekday and day of the month under it; the caption gives the total and how many of the 14 days were practised.
- **Loop progress replaces "Speed over time":** a list of the loops practised (active first, last practised first, six shown with a "Show all"), each row with where its speed started and where it is now ("70% → 85%, up 15"), play time, days practised and a small sparkline; a row opens that loop's chart under it. The chart plots one point per practice day at the speed with the most play time that day (`dailySpeeds`), never a session's last speed: a quick try at 100% to see how far off it is must not read as a day at 100%. It has its first and last date under its two ends and the percent on its points: every point that has room up to 8 days, the first, best and last day's up to 30, and past 30 days the line alone with those three days marked, so a year of practice reads as a line. No two labels overlap. Each row links to the loop's practice screen.
- **Not practised lately**, under Loop progress: up to three active loops whose last session was 7 or more days ago, the most recently practised first, so the loop that slipped last week is named ahead of ones dropped months ago (loops never practised count from the day they were saved and come after those, the most recently saved first), each with its song, how long it has been and its name as the way to its practice screen. Nothing when there is none.
- **Where the time went:** play time per song in the chosen period, as bars with their minutes, most first (five songs, then "Other"). The bars are scaled to the longest named song; "Other" is muted and never wider than it.
- **Records:** longest streak (and the longest weekly streak, from "After 21: weekly streaks"), most practice in one day (with its date), longest single session. From the second practice day on: after one day they would all be that day.
- **Practice days heatmap stays** (Shane asked for it in 16 QA) and gains its numbers: "Practised on N days in the last W weeks" and, from two practised days, the best calendar week (the account's weeks, Monday to Sunday unless set otherwise; "calendar" beside the rolling "Last 7 days"). It spans from the first practice week to this one, 12 to 26 weeks, and has a hidden table with a row a week.
- **Which period:** only the totals and "Where the time went" follow the Period choice; every other section says what it covers beside its heading ("All time", "Last 12 weeks").
- **Badges, less wall:** earned ones, then "Next up": the three unearned badges closest to done, with their progress; the rest behind a "Show all badges" disclosure.
- **Goes:** the lone "Speed over time" picker, and any caption that only restates the heading.
- Everything stays derived on the client from sessions and loops (no migration), in pure modules under `src/features/stats/` taking `now`, with SVG drawn by the app on the tokens and a text alternative per graphic, as Unit 16 set.

**Acceptance:** with the seed user, every number on the page can be checked against their sessions (a spec does); a loop whose only 100% is a one-minute try after ten minutes at 80% shows that day at 80%; a new user still sees the one empty state; nothing overflows at 390 px.

**Test focus:** the per-day speed rule (ties, one session, a try at full speed), period comparisons across a month and year boundary and a DST change, the records, "next up" ordering. **QA focus:** one session ever, 30 loops, a year of history, a phone in portrait. **Human check:** Shane reviews the PR and the screenshots.

**Carried forward**

None left: 17.3a, 17.3b, 17.4a, 17.4b, 17.5a, 17.5b and 17.5e were closed by Unit 20, batch 9 (docs/units/20-loose-ends.md, Batch 9).

Accepted: 17.3c, 17.5c and 17.5d, in the Accepted section, with 20.9a and 20.9b from the batch that closed the rest.

### 20 Loose ends

**Goal:** every loose end in this plan is tied up: fixed, decided by Shane, accepted in writing, or handed to him as a check on a real device. Nothing new is built here that a Carried forward line didn't ask for.

The triage is `docs/loose-ends.md` (2026-11-28): every Carried forward line checked against the code and classed as gone, done, fix, decide, accept or human. The gone and done lines are deleted above, the human ones are rows of Open human checks, the accepted ones are the Accepted section below with their reasons, and decisions with nothing to build are in Decisions for Shane here. So each Carried forward line left is one a batch closes, with its class, id and batch in brackets. That file has, per batch, the items, the files, the fix, the test and the acceptance.

**Batches**, one Build session each, in order of value at the kit; no two touch the same files:

1. A slow connection never holds up Play: a loop's practice screen opens from the cached list after a short wait, and a failed read says so in seconds (13.06, 13.14, 13.16a, 14.4b). Done (docs/units/20-loose-ends.md, Batch 1)
2. Queued practice is never dropped: no write goes out as `anon`, and an outbox removal can't be replayed (13.23, 14.6). Done (docs/units/20-loose-ends.md, Batch 2)
3. Tab page, the score stays put: at a logged session, a Pause during Play's scroll, a rotation, and with the clef on show on a phone (13.26, 13.29, 13.30, 13.31a); when playback closes the loop sheet on a phone (20.4a, found in batch 4); and when the offline banner comes and goes on a play screen (20.7a, found in batch 7). Done (docs/units/20-loose-ends.md, Batch 3), and 13.31b with it; what it chose to live with is 20.3a to 20.3n in Accepted, and how the offline banner behaves on a play screen is D11
4. Tab page, the loop sheet: starting playback with a count-in closes it so the number shows, focus and the playing loop are where they should be, typed bars come on screen (13.27a, 13.28a, 13.28b, 13.32). This is D1's default (keep the sheet and fix it), built. Done (docs/units/20-loose-ends.md, Batch 4); which count-ins close the sheet is D9
5. Practice history: a session is logged at the speed most of it was played at (17.1), and History is a row per day (D4's default, built). Done (docs/units/20-loose-ends.md, Batch 5); what History says about a day with a try at full speed is D10
6. Sign-in and sign-out: a refused token on a read recovers or goes to the login page (13.01), and unsent practice survives a forced sign-out (D2's default); "Sign out anyway", the other half of that default, discards unsent practice, so Shane was asked first and said yes on 2026-11-28. Done (docs/units/20-loose-ends.md, Batch 6); what it chose to live with is 20.6a to 20.6n in Accepted (20.6k was fixed in its Copilot round and is gone from there)
7. Recordings: a loaded video survives a dropped connection (D8's default, 14.3). Done (docs/units/20-loose-ends.md, Batch 7); what it chose to live with is 20.7b to 20.7g in Accepted, and the score moving under the offline banner went to batch 3 as 20.7a. `sandbox` on the frame (14.2) is not built: it waits on the "Recordings" row of Open human checks
8. Focus and small jumps: a refused status change, C to Off, the Songs list's cold start (13.21, 13.35c, 13.37a, 13.37b). Done (docs/units/20-loose-ends.md, Batch 8); what it chose to live with is 20.8a to 20.8d in Accepted
9. Stats copy and locale: English dates and grouped counts, the right error, the right "today", six songs named (17.3a, 17.3b, 17.4a, 17.4b, 17.5a, 17.5b, 17.5e). Done (docs/units/20-loose-ends.md, Batch 9); its Review took the same English dates to the three places outside Stats that say when a loop was practised
10. Scripts and seed: a sweep for files in Storage with no song, which only lists them unless run with `--delete` (Shane is asked before it is ever run that way on the hosted project), and recordings in the seed (13.10, 14.5). Done (docs/units/20-loose-ends.md, Batch 10); what it chose to live with is 20.10a in Accepted
11. Docs only: the triage itself, with the **Accepted** section of this plan written in the same pass (no ACCEPT line is left in a Carried forward list). At the end of the unit it only confirms that every Carried forward list is empty. Done: confirmed on 2026-11-28 after batch 3, the last, merged. Every list says "None left" or "None yet", except "After 20: song volume", a change Shane asked for the same day, whose four lines are its own

**Decisions for Shane**, asked on 2026-11-28 (options and the reasoning for each in `docs/loose-ends.md`). Each decision's recommendation is built as the default without waiting for his answer (AGENTS.md, Stage workflow: a question is asked, not parked). The unit keeps a running list of what was built for each decision, with the options beside it, in its handoff note (`docs/units/20-loose-ends.md`), and its report puts that list to him, so he can overrule any of them.

- D1, whether the Tab page still plays loops. Default: keep the loop sheet and fix its faults (batch 4, built)
- D2, unsent practice at a forced sign-out, and a Sign out that stays off (13.05a, 13.05b). Default: keep the outbox across a forced sign-out and offer "Sign out anyway" (batch 6, built; the second half after Shane's yes on 2026-11-28). Two choices inside it he can overrule: another user's unsent writes are left on the device unread, not dropped when someone else signs in; and "Sign out anyway" stays off while offline. The login notice after a forced sign-out keeps its words ("Practice and speed changes not yet sent are kept on this device…"): asked whether it should also name finished and reopened marks and last-played times, Shane left it to the agent (2026-11-29), and the short sentence stays, since those are kept and sent all the same and nobody is told anything untrue
- D3, time with the page hidden on a laptop (13.18a). Default: keep it as it is, a hidden page ends the session; nothing to build. A recording is the exception since Unit 21 (Shane, 2026-12-05): its time counts while the page is hidden if the video plays on
- D4, a loop's History by day (13.18b). Default: one row per day (batch 5, built)
- D5, short stretches on several loops adding up (13.20). Default: keep the 30 seconds per stretch; nothing to build. Look again after the pedal check (Open human checks, row 10)
- D6, the notation's size (13.36). Default: leave `NOTATION_SCALE` at 1; nothing to build. It waits on Shane reading a loop from the throne ("The look at the kit" row); raising it is a unit of its own
- D7, the video beside the score on a phone on its side (14.1). Nothing is built until the "Recordings" row has been looked at; then a column beside the score only if one line of score isn't enough
- D8, a playing video and a dropped connection (14.3). Default: a frame that has loaded is left alone and no new one is made offline (batch 7, built). One choice inside it he can overrule: a frame whose player is `unavailable` (YouTube's script blocked, the video refused, or any error its player reports) is not kept, so a browser that blocks the script keeps the old behaviour (Accepted 20.7e)
- D9, which count-ins close the Tab page's loop sheet (from batch 4). Built: only the count-in that starts a run, and never while the loop form is open; a repeat's count-in is heard but not seen behind a sheet opened mid-loop. The other options are every count-in closing it, or a beat count in the sheet's header
- D10, what History says about a day with a try at full speed (from batch 5). Built: one line under the History's total, the sentence the Stats page has under Loop progress ("Each day counts at the speed you spent the most time at…"). The other options are "mostly 80%" in each row, or the day's top speed beside it ("80%, up to 100%"), which needs the tracker to keep it
- D11, the offline banner on a play screen (from batch 3, 20.7a). Built: the window scrolls to keep the score still when the banner comes, and the banner's box stays, empty, once shown; at the top of a play screen the banner therefore arrives above the window, and on a phone nothing on screen says the connection has gone (20.3a). The other options are a one-word "Offline" in the sticky bar as well, or letting the banner push the score as before

Waits that stay, because only a real device can settle them: `sandbox` on the YouTube frame (14.2), D6 and D7.

Shane's standing exceptions for this unit (2026-11-28), where he is asked first and nothing is built or run until he answers: any database migration (no batch needs one as written); anything that deletes user data (batch 6's "Sign out anyway", which discards unsent practice: asked, and answered yes on 2026-11-28; and batch 10's sweep run with `--delete`: Shane said yes to the sweep having a `--delete` flag on 2026-11-28, and a run with it on the hosted project is still his alone, docs/release.md section 7); and anything sized L (D1's "make the sheet a list", D6's bigger notation, Web Locks for 13.22).

**Acceptance:** every Carried forward list in this plan is empty, or holds only Accepted items; each batch that was built meets its acceptance in `docs/loose-ends.md` with `npm run check` and `npm run e2e` green; Open human checks describes the screens as they are.

**Test focus:** each fix's own test, named in its batch. **QA focus:** the Tab page and the practice screen on a phone, upright and on its side, on a throttled and a dropped connection. **Human check:** the Open human checks table, which batches 3, 4 and 7 lean on.

**Carried forward**

None yet.

### After 20: song volume

Shane, 2026-11-28, while practising: "I also want the ability to control the global volume. sometimes i like to practice with a youtube vid on the side", "just give me a slider like the metronome one but for the song/loop/band/drum", "and have it start at 100%". Branch `song-volume`; notes in `docs/units/song-volume.md`.

**Goal:** the tab can be turned down under something else that is playing (a video in another window, a speaker), without touching the metronome.

**Scope**

- A **Song volume** slider in the shared controls bar (`PlayerControls`), drawn like the metronome's volume beside it: 0 to 100% in steps of 5. It sets the level of everything the tab plays except the metronome: every track, drums and band, in jam mode and in loops, on every screen that has the controls bar
- It opens at 100% whenever a player opens, like speed. It is not a setting and is stored nowhere: no `user_settings` column, no migration, no localStorage. 100% is the song as it played before, so nothing changes for anyone who never touches it. No boost above 100%. Shane confirmed both after using it (2026-11-29): it goes back to 100% on each screen and each song, and he doesn't need a boost, so neither is an open question
- The metronome's level never moves with it, and the count-in's clicks (their own audio output) don't either
- A live change like the other options: it never stops, starts or reloads playback. It holds through a metronome sound change (a new MIDI) and a reload of the sounds, and it leaves the mutes alone: a muted track stays muted at any volume, and comes back at the slider's level
- The same taper as the metronome's slider (the gain is the slider's value squared), so half way sounds about half as loud
- In the bar folded while playing it is put away with the metronome's volume; "Show controls" brings it. On a phone the two volumes share a row under the speed, so the open bar is four rows of controls there, not three (three sliders don't fit one row at a width a thumb can use)
- No shortcut key. Nothing drawn over a YouTube recording (the video has its own volume)

**Acceptance:** the slider is on every screen with the controls bar and opens at 100%; moving it mid-play changes every track's level and never the metronome's, with playback never leaving "playing"; a metronome sound change, Mute drums, Drums only, Mute all and the track mixer each leave it as set.

**Test focus:** which channels the engine writes (never the metronome's), after a new MIDI and after `playerReady` too; the service's clamp and "no restart"; the control. **Human check:** by ear, in Open human checks.

**Carried forward**

None left (21 Review): the shared drum channel's mute is Accepted (SV.1, under Playback and the score), and the slider by ear is the "Song volume" row of Open human checks; its e2e now runs at every size (`player.spec.ts`, "the song volume opens at 100%…").

### 21 Practice time for the whole song

Shane (2026-12-05): "I want to include tracking practice time when playing the full song or the original." Designed with `/design` the same day; his answers to the four questions are written in below. It takes Unit 15's "time played along is logged" out as its own slice and widens it to the tab's whole song.

**Goal:** playing a whole song counts as practice, on the tab or along to its YouTube recording, recorded the way loop practice is, with nothing to press.

**For whom and when** (jobs 1 and 5 in `docs/product.md`, play the song now and keep a song): a drummer who sits down and plays a song through rather than working a loop. On day one, a song bashed through twice before any loop exists. Months in, twenty songs played to keep them. Today none of that leaves a trace: the streak misses the day, Stats misses the minutes, and a song that is only ever played through never shows as practised.

**What the platforms allow**

- Checked in the code: Unit 19's `RecordingPlayer` reports `playing`, `started` and `rate` from YouTube's own player, at once on a change and a few times a second while playing with the page on show. It is the only clock the app has for a video
- From memory, Build checks: whether YouTube's IFrame API reports "playing" while an ad plays. If it does, an ad's 15 to 30 seconds can count; say so in the note, filter it out only if the API says it is an ad
- From memory (Unit 14): on iOS an embedded video stops when the screen locks, which ends the stretch like any pause. From memory, Build checks: an embedded video in a background tab of a desktop browser keeps playing and its player still posts state changes
- Spotify and other links open outside the app, which can't see them play. Nothing is timed for them and nothing on screen claims otherwise

**Scope**

- **What counts.** The `sessionTracker` rules, unchanged, for a second kind of practice: what is being practised is a loop, or the whole song from one source (`tab`, `original`, `drumless`). Only sounding time counts (count-ins, and a video buffering, are gaps; a pause or a hidden page stops the stretch); at least `SESSION_MIN_PLAY_SECONDS` of play time to log, a shorter stretch kept and added to; changing what is being practised ends the session (logged if long enough, dropped if not); the speed is the one most of it was played at (later on a tie). The tracker's key widens from a loop id to that pair; new rules go in the reducer with a test, as AGENTS.md says
  - **Tab:** the play screen (`/songs/:id/play`) playing with no loop set is the whole song on `tab`. Playing a loop there is loop practice; leaving the loop goes back to whole-song time, and the reverse. On a loop's practice screen, "Show whole song" stays that loop's time (Unit 16)
  - **Recording:** a YouTube Original or Drumless playing in the play screen, with the page on show, is the whole song on that source, timed from the `RecordingPlayer`'s `playing`. The tab sits silent under a recording and never counts at the same time. Switching source ends one session and opens the next. Speed is the video's `rate`
  - **A video keeps counting while the page is hidden** (Shane, question 2, 2026-12-05: "you're still practicing the song"): on a laptop the app's tab can be in the background while its video plays on, and that is still practice. So for a recording the phase comes from the video alone: `playing` counts with the page on show or hidden. The `RecordingPlayer` must keep reporting play and pause while hidden (its state-change events; a background tab's throttled timers are enough for the clock), and a session that ends while hidden is sent with `keepaliveInsert` as any hidden-page write is. A phone locked mid-song stops the video (iOS) and so its time. The tab and loops keep Unit 20 D3's rule, a hidden page stops time, because the synth would keep sounding in a pocket
- **The record.** A new table `song_sessions` (Data model), written exactly as loop sessions are: a client id made when the session opens, "insert, on conflict do nothing", queued offline with an outbox entry, `keepaliveInsert` from a hidden or unloading page, counted by `useHasUnsentWrites`. A trigger (`security definer`, matching `user_id`) moves the song's `last_played_at` to the session's start when that is later, so playing a song through moves it up "recently practised"
- **Where it shows.** Nothing appears while playing (Unit 16's rule)
  - The song overview's summary when coming back from the play screen gains whole-song sittings beside the loops' ("Played through · 12 min", "Original · 8 min"), through the visit sittings. The tab's time is named "Played through" (Shane, 2026-12-06), not "Whole song", which a loop can be named (the seed has one); a recording's is its source, "Original" or "Drumless"
  - Stats: totals' practice time and days practised, the streak and its flame (Shane, question 1: a day of only whole-song play is a practice day), the last two weeks, the heatmap, "Where the time went" per song, "Most practice in one day", "Longest session" (named by song and source when it is a whole-song one), and the hours badges all count both kinds. Loop progress, "Not practised lately", passes and the mastered badges stay loops only
  - Stats reads every row of both tables (`fetchAllPages`); the two kinds go through one shape (`StatsSession` grows a `kind`), so each pure module says which kinds it counts, with a test per module
- **Unchanged:** opening a recording still moves `last_played_at` through Unit 14's queued write, played or not (Shane, question 4). No new screen, button or setting; taps to sound are as before

**Walk-throughs**

- _Day one, a tab and no loops:_ Songs, the song, Play whole song, Play (3 taps, as now). Two run-throughs and back: the overview says "Played through · 7 min"; Stats has the day and the minutes
- _A link-only song with a YouTube Original:_ the song, its Original, Play on the video (as now). Played along for ten minutes, it counts as `original`. The same song with only a Spotify link: it opens Spotify and nothing is recorded or claimed
- _Months in, twenty songs kept and no loops open:_ each song played through counts; "Where the time went" shows which songs got the time, and the streak holds on days with no loop practice
- _Mid-practice switch:_ ten minutes on a loop, then back to the whole song for two run-throughs: one loop session and one whole-song session, each with its own time
- _Offline at the jam space:_ the tab's whole-song time is kept and sent once the connection returns, once. Videos don't play offline, so there is nothing to time

**Acceptance:**

- Playing the tab's whole song for a minute (no loop set) logs one `tab` session of the right duration and speed; a 20-second go logs nothing until it is added to; a count-in adds no time
- Playing a YouTube Original or Drumless in the app for a minute logs one session of that source; pausing the video or switching source stops its time, and hiding the page does not while the video plays on; a Spotify or other link logs nothing
- Moving between a loop and the whole song on the play screen logs each under its own kind; "Show whole song" on a loop's practice screen still counts to the loop
- Offline, a whole-song session queues and reaches the server once after reconnecting, also after the page was closed offline
- Stats, the streak and the song overview's summary count whole-song time as listed in Scope, and loop-only sections are unchanged; every number on Stats can still be checked against the seed user's rows (the seed gains whole-song sessions)
- Logging a whole-song session moves the song up "recently practised"
- The migration is additive: the build before it runs unchanged on the new schema

**Test focus:** the tracker reducer with the new key (loop to whole song and back, source switches, a count-in, a hidden page stopping the tab but not a playing video, the minimum); a recording's play states through `FakeRecordingPlayer` (a late event after dispose, StrictMode); every stats module given both kinds; `tests/db` for RLS, the grants, checks, the cascade and the `last_played_at` trigger; e2e for a tab whole-song session and the overview's summary at each size, and a recording session against the stub YouTube page Unit 19's e2e uses. **QA focus:** a video played on with the app's tab in the background on a laptop, then paused from YouTube's own tab or ended; the switches (loop and whole song, tab and recording), a long run-through, a phone locked mid-song, offline then online, Stats with a month of mixed history. **Human check:** at the kit, play a song through on the tab and along to its Original, and check the overview and Stats read right; on an iPhone, lock the phone with the video playing.

**Not in this unit, and why**

- No timing for Spotify or other links, and no "I played it" button: the app can't see them, and a button whose only job is to tell the app what happened is a chore (`docs/product.md`)
- No per-song history list and no "this week" line on the overview (Shane, question 3): Stats' "Where the time went" answers it; add a song's history if Stats turns out not to
- No speed progress for whole songs: the tab's speed and the video's rate are stored, but nothing charts them yet
- Opening a recording keeps moving `last_played_at` without play (question 4), so a link-out still counts as recently practised

**Carried forward**

None yet.

### After 21: weekly streaks

Shane, 2026-12-06: "for streaks let's also include weekly streaks." Branch `weekly-streaks`; notes in `docs/units/weekly-streaks.md`.

**Goal:** a drummer who practises a few times a week, not every day, has a streak that says so. The daily streak reads "No streak running" for them most mornings, which is true and says nothing about showing up.

**What it does for a drummer, and what it can't.** The Songs calendar shows which days kept the streak going, without leaving the song list. It shows recorded practice in the last 12 weeks. A longer streak can start before the first day shown, and time alone cannot say how well someone played.

**The rule** (`streak.ts`, pure, beside the daily one)

- A weekly streak is a run of consecutive calendar weeks (the practice-days map's weeks: Monday to Sunday unless the account's week starts on another day, below), each with at least one practice day. A practice day is what it is for the daily streak: a local day with a logged session of either kind (Unit 21), and with Unit 22 an outside entry's day, through the same `practiceDayKeys`
- The current one ends this week or last week: last week's practice still holds it on Monday morning, and it is lost only once this week has passed with none
- The longest one is all time; of two as long the earlier stands (a record stands until it is beaten). It is dated by its first and last practice day, never by a Sunday that hasn't come
- Derived like every stat from the sessions; the one thing stored is the day the account's week starts on

**Where it shows.** A weekly streak of one week only restates "practised this week", so everything below waits for two

- Stats, under the daily streak line: "On a 6-week streak. Your longest yet." / "On a 1-week streak. Your longest is 9 weeks." / "No weekly streak running. Your longest is 9 weeks.", once the longest is two weeks or more, with one quiet sentence saying what counts ("A week counts with one practice day in it, Monday to Sunday.")
- Records: "Longest weekly streak", in weeks, with its first and last practice day, once it is two weeks or more
- Badges: 4-week, 12-week and 52-week streaks, after the day streaks, with "n of 4 weeks in a row" as their progress. Fourteen badges in all
- The Songs header's flame: the daily count with its unit ("1 day", "3 days"), and beside it the weeks in words ("6 weeks") from two. With no daily streak running but a weekly one, the flame shows the weeks alone, where it used to show nothing. Hovering over the flame or activating it by keyboard or tap opens a mini Stats calendar of the last 12 weeks, including this week. Escape or pressing outside closes it
- The song overview's summary: "Streak: 3 days, 6 weeks" from two weeks

**The week's first day is a setting** (Shane, 2026-12-07, answering "Monday to Sunday, or Sunday to Saturday?": "Might as well add a setting for 'week start day'")

- `user_settings.week_starts_on`, numbered as `Date.getDay()` (0 Sunday to 6 Saturday), default 1, Monday: nothing changes for anyone who never touches it. On the account, not the device, so a phone and a laptop count the same streak
- Settings has "Week starts on" in the account's form (saved with Save settings): Monday or Sunday. The column and the maths take any day, so another day is one more choice in that control
- It moves everything counted in calendar weeks, and nothing else: the weekly streak wherever it is said (Stats, Records, the week badges, the Songs flame, the overview's summary) and the practice-days map (its rows, its "Best calendar week", its table's "Week starting"). The sentence beside the weekly streak names the week as set ("…Sunday to Saturday.")
- Changing it counts every week again from the first session: a streak, a record or a badge's progress can change with it, since each is derived and none is stored. Nothing earned is kept from the other way of counting
- "Week" as a period (the last 7 days) and "Last two weeks" are rolling and don't move
- Until the setting has been read on a cold start, nothing counted in calendar weeks is said (a weekly streak said in Monday weeks and then corrected would be a number that was untrue); if the read failed, or the device is offline with no settings cached, weeks are Monday's
- Two releases (docs/release.md, section 2): the column first, by itself (`20261206005000_week_starts_on.sql`), then the build that reads it. The Settings read names its columns, so that build can't load settings on a schema without the column

**Acceptance:** practice on one day in each of three calendar weeks in a row, the last of them this week or last, reads as a 3-week streak on Stats, in the Songs header and in the overview's summary, while the daily streak says what it said before; a week with no practice ends it; every weekly number on Stats can be checked against the seed user's rows (the spec does); nothing about the daily streak, its record or its badges changes. With the week set to start on Sunday, a Saturday and the Sunday after are two weeks in a row and a Sunday and the Monday after are one, on every screen that says a weekly streak; the map's top row is Sunday; and the choice is there on another device.

**Test focus:** the week boundary (Sunday night and Monday morning, in zones that change their clocks), this week or last, a gap of one week, the year's end, ties, a longest run that is still growing; the "from two weeks" gates. **Human check:** read the two streak lines on Stats and the flame on Songs after a real fortnight.

**Asked of Shane** (2026-12-06, each with what was built as the default)

- _Monday to Sunday, or Sunday to Saturday?_ Answered on 2026-12-07: a setting, above. Asked with it, defaults built: the setting is the account's, not the device's; it offers Monday and Sunday (Saturday or any other day is one more choice in the control)
- _What keeps a week?_ Built: one practice day. The other way is a number of days a week (three, say), which is a goal and would want a setting
- _Weekly badges?_ Built: 4, 12 and 52 weeks. Leaving them out keeps the list at eleven
- _The Songs flame with both streaks._ Built: days in words, then the weeks in small words. The other ways: weeks only on Stats, or the flame showing whichever streak is longer in its own unit

**Carried forward**

None yet.

### 22 Practice outside the app

Shane (2026-12-06): "I want to be able to add time manually for when I practice outside of the app. like if i'm on drumeo." Designed with `/design` the same day; he agreed to the design with the defaults below.

**Goal:** practice done somewhere else (a Drumeo lesson, a pad, a band rehearsal) can be added by hand in a few taps, and counts toward the streak and every time-based number on Stats.

**For whom and when:** none of the six jobs in `docs/product.md` as written; it serves the question Stats answers first, "am I showing up". A drummer who has used the app a while, after practising elsewhere, usually the same evening on the laptop or phone. Today that day leaves no trace: the streak breaks and the week's minutes read low, so the app punishes practice it can't see. That is the reason to break "don't invent chores": Shane asked for the record, and it is only ever added by choice; nothing prompts for it.

**What it does for a drummer, and what it can't.** Practice is seen to work: a day spent on a lesson elsewhere no longer breaks the streak or reads as a day off, so the numbers stay worth looking at. It adds nothing to the practice itself. And it is the one place the app records what it didn't see: an entry is the user's word, which is why it is typed by choice, shown as "Outside the app" wherever a single entry is named, and counts toward nothing about loops or tempo.

**What the platforms allow:** from memory, unchecked: Drumeo has no public API to import lessons from, nor does anything else used for practice. Entries are typed; nothing here depends on an outside service.

**Scope**

- **"Add practice"** on the Stats page, beside the Period choice, and in Stats' empty state too (a new user's streak can start before any tab is uploaded: this is the one feature that needs no tab, link or loop). Nowhere else; the streak flame on Songs doesn't link to it
- **The form**, in the page (no modal), focusing itself as a group that replaces its opener does (AGENTS.md, focus):
  - When: "Today", "Yesterday" (a `SegmentedControl`) or a date picked; never after today
  - How long: 15, 30, 45, 60 min as choices, or a typed time ("90", "1h 30", "1h30m"; parsed by a pure function, refused in fixed copy and never clamped, at most a day). The field asks a phone for the whole keyboard where it takes letters, as "Type a time" does
  - What (optional): a short note, its length in `src/lib/schema.ts`
  - Beside the day: "In the app that day: 23 min" and "Added that day: 30 min" (from the sessions and entries already read; each line only when there is some), so the same time isn't added twice. A day's total is not capped: a wrong entry is put right by deleting it
  - Save. The form closes and the totals move
- **Online only**, the four parts in AGENTS.md: disabled offline with an `OfflineNote`
- **What it counts toward:** everything time-based: the period totals and their comparisons, days practised, the streak and its flame on Songs, the last two weeks, the practice-days heatmap, the hours badges, "Most practice in one day" and "Longest session" (named "Outside the app" and its note), and the streak line in the overview's summary. Drawn no differently from the app's own time on the heatmap and the daily bars. Not loop progress, "Not practised lately", passes or the mastered badges: an entry has no loop and no speed
- **"Where the time went":** outside time is one muted row, "Outside the app", so the parts still add up to the total, never folded into "Other"
- **Mistakes are put right by deleting:** under the totals, "Added by you" lists the latest entries (day, time, note), three and then "Show 20 more" a press (focus to the first row it added) with "Show fewer" once more than three show, so a year of entries is never one long page, each with Delete, confirmed inline as other deletes are. No edit: delete and add again. These are the one kind of practice a client may delete
- **Data:** the `outside_practice` table (Data model): owner-only RLS, revokes and column grants per AGENTS.md (insert `id, user_id, practised_on, minutes, note`; delete; no update), a check that `practised_on` is no later than the server's today plus a day, `minutes` 1 to 1440. Additive; the build that ships with it reads the table on Stats, Songs (the streak) and the overview, so it is pushed by hand before that build is live (docs/release.md, as Unit 21). Types regenerated; `tests/db` covers RLS, the grants, the checks and the delete
- **In code:** entries join `useAllSessions()`'s list as a third kind (`kind: 'outside'`) carrying `practised_on` as it is, so the streak, Stats and the overview pick them up through the one list. An entry's day is `practised_on` itself, never an instant made from it: every day and range helper in `src/features/stats/` (`practiceDayKeys`, `secondsByDay`, the ranges, the heatmap, the records) asks one function for a session's day (a loop's or a song's from `started_at` in the device's zone, an outside entry's from `practised_on`). A timestamp made from the date and kept in the persisted cache would move the entry to another day after a change of zone (Copilot on #54); each stats module states whether it counts the kind, with a test per module. A create takes its id from the form (`randomUuid()` once per form) and a 23505 on that id is "already saved", as `createLoop` does

**Walk-throughs**

- _A Drumeo lesson today, months in, a 40-day streak:_ Stats (1), Add practice (2), 30 min (3), Save (4). The streak holds
- _Day one, no songs yet:_ Stats' empty state has "Add practice"; the streak starts from it
- _A typo, "60" for "6":_ "Added by you", Delete, confirm
- _Practised both in the app and on a pad today:_ the form says "In the app that day: 23 min"; add only the pad time
- _Offline at the jam space:_ the button is off and says it needs a connection
- _Never practises elsewhere:_ one quiet button; nothing else on any screen changes

**Acceptance:**

- An entry for today, yesterday or an earlier date saves and counts toward the streak, the totals, the heatmap, the daily bars, the hours badges and the records; it counts toward nothing about loops
- "Where the time went" has an "Outside the app" row and its parts add up to the total
- A date after today, a time of 0 or over a day, or text that isn't a time is refused with fixed copy and nothing is saved; a save pressed twice adds one entry
- A deleted entry leaves every number as it was before it was added
- An entry stays on its day after the device's time zone changes, from a fresh read and from the cache restored offline
- Offline the button is off with its note; a user with no songs can add practice from Stats' empty state
- Every number on Stats can still be checked against the seed user's rows (the seed gains outside entries)

**Test focus:** the typed-time parser as a table; each stats module given the third kind; a local day across a time-zone change (the entry stays on its day); `tests/db` for RLS, grants, checks and delete; e2e for add, delete and the streak at each size. **QA focus:** the form on a phone in portrait with the keyboard up; adding then deleting at once; a year of entries; Stats with only outside time. **Human check:** add a real Drumeo session and read Stats and the Songs flame.

**Not in this unit, and why**

- No prompt or reminder to add outside time, and no offer when a streak is about to break: it would be a chore and a nag
- No song on an entry (Shane, question 2): Drumeo lessons are rarely one of the user's songs. Add it if song names start appearing in notes
- No adding offline (question 3): it would be a queued write with its own sign-out line; outside time is mostly added with a connection. Revisit if Shane adds time at the jam space
- No speed or loop progress from outside practice: nothing to measure, and asking for it is a chore
- No edit: delete and add again is two taps and keeps the write simple

**Asked of Shane** (2026-12-06, defaults built)

- _Does an outside entry count for "Longest session"?_ Yes, named "Outside the app" and its note: it is real practice
- _Can an entry name one of the songs?_ Not yet
- _Can it be added offline?_ Not yet: online only
- _Does outside time look different on the heatmap or the daily bars?_ No: a practice day is a practice day
- _Should the form also say what was already added by hand that day, and should a day's total be capped at 24 h?_ (22 QA question 1) Asked on 2026-12-06, default built: "Added that day" beside "In the app that day", and no cap
- _A long "Added by you": the last 30 days only, or more at a time?_ (22 QA question 2) Asked on 2026-12-06, default built: "Show 20 more"

**Carried forward**

None yet.

### 23 Free practice

Shane (2026-12-06): "I want to be able to free practice to metronome and have that time recorded", then: "make it 'free practice mode'. It's where you can work on different things, maybe rudiments, maybe jamming, maybe just time practice… I just want a dedicated free practice zone we can add stuff to for different types of practice… make your own decisions but remember it's a practice tool to keep practice fun and easy and streamlined." Designed with `/design` the same day, then given a product pass at his request ("Will it make users better drummers through enhancing practice?"), which split the first draft into Units 23, 24 and 25 and made the changes listed under "Decided by the agent".

**Goal:** a place to practise with no song, with a metronome on it, two taps from opening the app, where every minute counts like any other practice.

**For whom and when** (job 7 in `docs/product.md`, practise without a song): a drummer warming up for five to fifteen minutes at the start of a sitting, or on a pad for a whole sitting where there is no kit, phone on a stand or laptop beside them. A user on day one with no songs uploaded, who has something to do at once.

**What it does for a drummer, and what it can't.** Any phone has a metronome. This one is worth having because the time counts (a warm-up holds the streak and shows in Stats, so the unglamorous practice is rewarded like a song is), it is where the last sitting left it, and it is the base the next two units build on (a name for what is being worked on, a band to play over). It can't hear the playing: it records that the click ran, not how well it was played to, and nothing on screen claims more. The backlog proposes a click that drops out so the player can check their own time.

**What the platforms allow**

- Checked in the code: the metronome is written into alphaTab's MIDI on each load (`writeMetronome`), so it needs a score; a score of rests gives the click with the user's metronome sounds and subdivisions as they are. The speed is clamped to 0.25 to 2.0 (`SPEED_RATIO_MIN` in `src/lib/schema.ts`), so a click score written at 120 BPM covers 30 to 240 BPM with live changes and no reload
- Checked in alphaTab's docs: a score can be built from alphaTex in the browser (`AlphaTabImporter`, `api.tex`) or at build time as `npm run fixtures` does. Build picks one and says why; either way it works offline
- From memory, Build checks each: alphaTab's synth keeps sounding in a background tab of a desktop browser; a locked iPhone stops it; alphaTab plays a score whose element is off screen or visually hidden (the click's score of rests is never shown)

**Scope**

- **The page.** "Free practice" in the nav (Songs · Free practice · Stats · Settings), at `/practice`, lazily loaded with the player. A zone: each tool is a panel of its own in `src/features/freePractice/`, so a later kind of practice is a new panel, not a new page. This unit's one tool is the metronome
- **One screen, nothing to scroll, nothing moving** (sizes from 23 QA: an installed app's window is not the one a phone's browser gives): at 390 x 844, 390 x 664 (an iPhone's browser with its bars on show), 360 x 640 and in a phone on its side (844 x 390), and offline at 390 x 844 with the app's banner on show: the beat display, the BPM, Play. In a window smaller still (375 x 553, 320 x 568) it may scroll, with Play and the BPM in the window before any scroll. Play and the BPM's steps are in the lower half of a phone, in reach at arm's length; the beat and the BPM are the largest things on the page. Every line the page says (today's line, silent time, the pause nobody pressed, a session kept on the device or refused) has its room from the first render and is never behind the tab bar, so none moves a control when it arrives; nor does the connection dropping. Opening "Metronome sounds" grows the page downward and moves neither Play nor the BPM. The page is laid out as a window, not a document (`fillsWindow`): the lines are rows at its top, the controls sit at the window's foot at every size, a tablet and a laptop included, and the spare height is above the beat, which is where the banner takes its room from. With the reader's text a quarter larger the lines still fit their rows in every upright window, and the meter's six choices stay inside a 320 px phone's width (23 Review). No notation: a score of rests says nothing, so it is not drawn where anyone sees it
- **The metronome:**
  - One big Play/Pause; Space too. Pause is a stop: the next Play begins on beat one of a bar, since a metronome that resumes on beat three of a bar nobody remembers is wrong for an exercise
  - A BPM here is clicks a minute, a click being one beat of the meter: a quarter note in 4/4, an eighth note in 6/8 and 7/8. So 120 in 6/8 is 120 clicks, Tap sets what is tapped, and the fastest click, 240, is a dotted quarter of 80 in 6/8
  - The BPM in large type with ±5 and ±1 steps, tap to type (`PracticeSpeed`'s stepper, in BPM), and "Tap" for tap tempo (the mean gap of the last taps, a pure function: two taps or more, forgotten after two seconds without one), a target at least 56 px tall and a miss's width from Play, since it is hit over and over in time with a stick hand. The up and down keys move it by 5
  - The meter: 2/4, 3/4, 4/4, 5/4, 6/8, 7/8 (a `SegmentedControl`). A change while playing carries on in the new meter with no stop to undo: at once, from beat one of the new meter, mid-bar if need be
  - The metronome's volume and its sounds (the closed "Metronome sounds" disclosure, `MetronomeVoiceFields`; the account's voice, as on songs). Changed here they change this page's player only, as on a song's screens: Settings owns the saved ones
  - Not here, because with no band there is nothing for them to act on: a metronome on/off switch (off would be silence that still counts as practice), the count-in (it would be more of the same click), the drum toggles, the track mixer, the song volume. M and C do nothing on this page and the shortcut help lists only what works
- **The beat display:** a mark per beat of the bar with the current one filled and beat one told apart by shape, not only colour, and the beat's number large enough to read from the throne. It changes on the beat and does not animate, so reduced motion needs nothing. It follows the sound: it is empty until the first sample is played, and a move the synth reports with nothing played (a change of tempo with the sound refused) is no beat (23 Review)
- **Where it was left:** the page opens at the BPM and meter of the last free session (120 in 4/4 the first time), which are the ones most of that session was played at. Nothing new is stored for it. It opens at once from the sessions the device holds and never waits for a read before Play; a read that lands later moves the BPM and meter only while neither has been touched and Play has not been pressed
- **Under the hood** it is `usePlayer` over one click score with a section of bars per meter, looping the chosen meter's section for ever (`setRange` over that section, `setLooping`), so a change of meter is a change of range, live like the speed, and never a load (a score per meter, as first written here, is a stop, a wait and a restart outside the tap). The score is a committed Guitar Pro file built by `npm run click-score`, inlined into the page's chunk: no request, and it goes through the player's one way in. The BPM is the speed ratio over the score's 120 clicks a minute (`bpmToRatio`), so a change is live. Controls take their gates from `controlGates.ts`
- **What is recorded.** The tracker's rules, unchanged, for a third kind of target (`PracticeTarget` grows a kind): only sounding time counts, at least `SESSION_MIN_PLAY_SECONDS`, at the BPM and meter most of it was played at (the later on a tie). A free session banks its play time per whole BPM and meter, a bucket of its own: songs and loops bank per percent shown, and over a click written at 120 that would put 105 and 106 BPM (both 88%) in one bucket and report whichever came last (Copilot on #56). **It counts while the page is hidden** as long as it sounds, as a recording's does (Unit 21): on a laptop the exercise is often in another window. A session that ends hidden goes with `keepaliveInsert`. Queued offline with an outbox entry, sent once, counted by `useHasUnsentWrites` and the sign-out summary
- **Only while the click is known to sound** (23 QA issue 1). Counting unseen, the clock can't be trusted: a laptop closed with the click on, or a phone whose sound the system took, leaves the player saying it plays. So free practice's time counts only while the player goes on proving it sounds (its synth's position reports, which come about every 10 ms from the audio thread and never from a timer, so a background tab's throttling doesn't stop them). A silence between two proofs longer than five seconds (`SOUND_PROOF_GAP_MS`) is a gap in the session, like a count-in: not counted, no BPM's share, and not the session's end. A stretch with no report in it at all (a start, a change of tempo or the volume raised with the sound gone) counts nothing, so presses never add up to practice, and a position the synth reports for a move it made (a change of speed, a stop) is not proof (23 Test round 2)
- **Silent time is not counted, and the page says so:** at volume 0 nothing sounds, so nothing is recorded, and while the click runs there the page says "Volume is at 0, so this time isn't counted." where today's line is
- **It stops itself when left running.** A click loops for ever, where a song ends: left on by mistake it would record hours, and the wake lock would hold a phone's screen on to do it. After `FREE_PRACTICE_IDLE_MINUTES` (60, a constant; an hour is Shane's call, 2026-12-06) with no tap, key or pedal press it pauses, the session ends there, and a line says "Paused after an hour. Press Play." Any press while playing starts the hour again; one made once the hour is up moves nothing (a laptop that slept with the click on must not get a new hour with the night counted). It sees presses on the app's own page only: a drummer working from a lesson in another window for over an hour without touching the app is paused at the hour
- **Where it shows.** Nothing appears while practising. One muted line in a row of its own above the beat: "Today: 12 min of free practice". Stats counts free time in everything time-based (the totals, days practised, the streak by days and by weeks and its flame on Songs, the last two weeks, the heatmap, the records, the hours and streak badges, and "In the app that day" in Unit 22's "Add practice" form), and "Where the time went" has a "Free practice" row, never folded into "Other", ranked among the songs by its time; loop-only sections are unchanged. Stats' empty state has three ways on: "Add practice" (Unit 22's), "Go to Songs" and "Free practice". Free sessions join `useAllSessions()` as a kind of their own, `kind: 'free'`, beside the loop's and the whole song's (and Unit 22's `outside`. Neither unit needs the other; Unit 22 was built and merged first, so this unit added `free` as the fourth kind beside it, and Unit 22's one day function, `sessionDay`, and one loop predicate, `isLoopPractice`, take it), and each stats module says whether it counts it, with a test
- **Elsewhere:** the Songs page's empty state gains a quiet "Or start with free practice" link, so a new user has a way to sound before any upload
- **Data** (Data model): `free_sessions`, owner-only RLS, revokes and insert grants per column per AGENTS.md, no update or delete, the session sanity checks. `bpm` is stored, the one place it is (AGENTS.md, Conventions). Additive; Stats and the page read the new table, so the migration is pushed by hand before the build is live (docs/release.md, as Unit 21). Types regenerated; `tests/db` covers RLS, grants and checks

**Walk-throughs** (taps from the app open on Songs)

- _Day one, no songs:_ Free practice (1), Play (2): a click at 120 in 4/4, and the first day of a streak
- _Warming up, months in:_ Free practice (1), Play (2), at the BPM it was left at
- _"What tempo is this?"_ Tap along four times: the BPM follows
- _A laptop, a lesson open in another window:_ Play, switch windows; the click plays on and the time counts
- _Left running, gone for dinner:_ it pauses after an hour and that is where the session ends
- _The laptop's lid closed with the click on:_ whenever it is opened again, the session holds what was heard before it closed and nothing of the time asleep; if the click is still going it carries on as the same session
- _In a phone's browser, not installed:_ the page is one window there too, bars and all
- _Offline at the jam space:_ everything works; the time is queued and sent once
- _Never uses it:_ one more item in the nav; nothing else changes

**Acceptance:**

- From the nav, Play sounds a click at the shown BPM and meter at every size with the user's metronome sounds; the BPM changes live from 30 to 240 by ±5, ±1, typing and tapping; a meter change while playing carries on in the new meter
- The whole page fits a 390 x 844 window, the 390 x 664 and 360 x 640 windows a phone's browser gives it, and a phone on its side, without scrolling, every target 44 px and Tap 56 px tall; offline it still fits 390 x 844. No line that arrives, nor the connection dropping, moves Play, the BPM or any other control, and none is drawn behind the tab bar
- Time the machine was asleep, or the click silent, is never recorded: Play, five seconds, the clock moved on half an hour with nothing run, Pause logs seconds, not half an hour; a real background tab, whose timers are throttled, still counts; with the sound taken away while the player still says it plays, stepping the tempo, changing the meter and Play and Pause add no time
- A minute of free practice logs one `free_sessions` row with the right duration, BPM and meter; 20 seconds logs nothing until added to; time keeps counting with the page hidden while it sounds
- Untouched for an hour, it pauses and says so, and the session's time ends there
- Offline, the metronome plays and its session reaches the server once after reconnecting, also after the page was closed offline
- Stats, the streak and the Songs flame count free time as listed in Scope; "Where the time went" adds up; every number can still be checked against the seed user's rows (the seed gains free sessions)
- The migration is additive: the build before it runs unchanged on the new schema

**Test focus:** the tracker with the new target (hidden and sounding, the minimum, the BPM and meter most played, the idle stop); tap tempo and BPM to ratio as tables (30, 120, 240); each stats module given the fourth kind; `tests/db`; e2e for a free session at each size, and offline. **QA focus:** a phone on a stand at arm's length (the beat and BPM readable, Play reachable); a laptop with the page in the background for ten minutes; a meter change mid-click; offline at start. **Human check:** at the kit and on a pad: does the click sit in time at 40 and 220 BPM, and is it loud enough over a kit.

**Not in this unit, and why**

- Naming what is being worked on: Unit 24. Backing grooves: Unit 25
- A click that drops out (backlog) and a timer (Unit 27)
- A subdivision of its own (triplets for one exercise, sixteenths for another): the account's metronome voice is used, as on songs. Revisit if changing it for a rudiment is seen to spoil it for songs
- Deleting a free session: sessions are never deleted by a client; the idle stop is what keeps a forgotten click from being recorded

**The trade-offs, and the principle that decided each** (`docs/product.md`, Principles)

- Time counts only with proof that the click sounds, a silence over five seconds is left out, and volume 0 is not practice: honest over flattering (1). Real practice on a starved device can lose a few seconds to it; a number nobody believes is worth nothing
- The click pauses itself after an hour untouched, though that interrupts: honest over playing (the collision already decided in that doc)
- Time counts with the page hidden, so practice beside a lesson in another window is recorded with nothing to press: seen over asked (4), held to honest (1) by the proof of sound and the idle stop
- No name asked, no song needed, no order: the drummer's plan (2). Unit 24 adds the name, never as a gate
- Two taps to sound, nothing appears when a session is logged, and where the page opens is not waited for: playing over managing (3)
- No metronome switch, count-in, drum toggles or song volume on a page where nothing would answer them; one window; a panel in a zone, not a page per tool: calm at the kit (5)
- "Today: 12 min of free practice", said plainly and after the fact, with no word on how it was played: evidence over encouragement (6)
- It reopens at the BPM and meter most of the last session was played at, not the last touched: the unfinished first (7, "bring back the work, not the last touch")
- Against a principle, and said so: five seconds of tolerance round a loss of sound, and the slider's quietest step above 0 counted as heard, both count where there is doubt (1 says count less). They were chosen so that real practice on a slow phone is never lost. Bounded (they can never make a session), measured, and in "Asked of Shane"
- No principle covers these, and each is in "Asked of Shane": Pause going back to beat one; a BPM in 6/8 being eighth-note clicks; the controls at the window's foot on a tablet and a laptop; which door Stats' empty state draws largest (Units 22 and 23 met there in a merge; 3 and 4 would put playing first)

**What it bets on** (`docs/product-evidence.md`, Bets)

- Bet 8: free practice (with songs from a link, Unit 18) is enough for a first day without a Guitar Pro file. The Human check: a new account with no songs; is "Or start with free practice" found, and is a click a first sitting worth having
- Bet 11, added by this unit: time that counts and a tempo that comes back are reason enough to use this metronome and not the phone's own. As a metronome it is plainer than the free ones, so the page's whole worth rests on its numbers. The Human check: after a fortnight, are warm-ups done here, or somewhere else and added by hand, or not counted at all

**Decided by the agent** (Shane, 2026-12-06: "make your own decisions"; each can be overruled, and the ones with another way worth his look are also under "Asked of Shane")

- One nav item, "Free practice", rather than a card on Songs: two taps to sound, and it isn't a song
- Hidden-page time counts, with the idle stop as its guard, and since 23 QA the proof of sound
- No count-in and no metronome switch on the click alone; both come back with a groove (Unit 25)
- Three units, not one: the metronome that counts is worth using alone and is the smallest thing that is
- BPM is stored on free sessions, an exception to "never store BPM" written into AGENTS.md
- From Build: one click score with a section per meter, and a change of meter starts the new bar at once; a BPM is clicks a minute, eighth notes in 6/8 and 7/8; Pause goes back to beat one; where the page opens is not waited for; "Free practice" is ranked among the songs in "Where the time went"; the idle stop sees presses on the app's page only; the volume and sounds changed here are not saved to the account; beat one's number is orange, Tap averages the last five taps, Stats' empty state gained its link, and the sidebar is tighter in a short window on every page
- From Test: only a volume of exactly 0 is silence (the slider's next step, 5%, counts); a press after the hour is up moves nothing
- From the fix round after QA: the proof of sound and its five seconds; the page as one window with the controls at its foot at every size; the lines in rows at the top of the page, not under the controls; the heading left to screen readers in a window under 736 px tall; "Volume is at 0, so this time isn't counted." said only while the click runs
- From Review: the pause's line is "Paused after an hour. Press Play." (it was "…Press Play to carry on.", which wrapped onto the line under it with larger text); the meter's choices keep less padding on a phone so all six fit; the beat display shows nothing for a move the synth reports with no sound played

**Asked of Shane** (asked on 2026-12-07, default built; the options and a recommendation for each are in `docs/units/23-free-practice.md`, Review, "Questions for Shane")

- _What a BPM is in 6/8 and 7/8, and its ceiling._ Built: eighth-note clicks a minute, to 240
- _Pause goes back to beat one._ Built: yes
- _The volume and sounds changed on this page._ Built: not saved to the account
- _The controls at the window's foot on a tablet and a laptop._ Built: yes, so the banner's coming moves nothing
- _The lines at the top of the page, and the heading hidden in a short window._ Built: both
- _Five seconds of tolerance._ Built: five
- _A click at the slider's quietest step (5%)._ Built: it counts; only 0 is silence
- _Silent time said only while the click runs._ Built: yes
- _A click left running and paused by the idle stop._ Built: the whole hour is logged. Answered 2026-12-07, and it stays: "obviously log the full hour, be user first". The click sounded for that hour, and the app doesn't trim practice because nothing was pressed
- _Two tabs both playing the click._ Built: each counts its own time, so the same minutes are counted twice
- _Offline in a window with no height to spare._ Built: the banner as on every page, which pushes the controls there (Accepted 23.1)
- _Which door Stats' empty state draws largest._ Built: "Add practice" as the button, "Go to Songs" and "Free practice" as links
- _The same closed-lid fault on loops, the tab's whole song and recordings_ (on `main` since Units 09 and 21, found by 23 QA: five seconds of play, the clock half an hour on with nothing run, Pause, and about 1,805 s are logged). Not built, and not changed by this unit: they count by the clock as before. Answered 2026-12-07: "a nice to have", so it is not built next; Accepted 23.10

**Carried forward**

None left (23 Review): each open issue of Build, Test and both QA rounds was fixed, is in the Accepted section (23.1 to 23.9), is a row of Open human checks, or is a question under "Asked of Shane" above. Two lines were handed to Unit 25.

### Running the practice roadmap

**The product goal.** Learn a cover accurately, hold a part when the band calls something unfamiliar and give a repeating riff somewhere to go. A drummer should be able to work on all three in a sitting, put down the sticks and know where to pick up. Only the player decides when a cover is ready. Jobs 8 and 9 in [product.md](product.md) and the 2026-12-31 entries in [product-evidence.md](product-evidence.md) explain why. The designs below are proposals to test at the kit.

**Planning a practice feature.** State the decision Shane needs to make and the work the feature saves him at the kit. Change the repertoire, time available or structure of practice. Write one observable check for each case. Keep an ordinary song and a plain click easy to start. See [the product test](product.md#general-purpose-built-for-shanes-needs) and [the review of all nine units](units/practice-flow.md#whole-stack-review).

**Dispatch one unit at a time.** For this review stack, base the January docs revision on #66 (`docs/practice-roadmap`), Unit 24 on that revision, and each later unit on the previous unit. Use one branch and one open PR per unit. Run the stages in `.claude/commands/unit.md` against that parent, checking overlap outside the stack. Repair a missing dependency on its owning branch and carry the fix through descendants. Keep the numbered handoffs below. Finish review and green CI before starting the next unit. For every unit in this stack, delegate full QA at phone, tablet and desktop sizes, then a separate readability pass with no behaviour changes, then final Review. Request and confirm Copilot review on each PR, verify and address every comment, resolve the threads and check CI on the final head before advancing. Record conservative defaults under “Decisions for Shane” and leave the kit checks unchecked in the PR. Proceed without waiting for them. Leave all PRs open. No merges, deployments, hosted migrations or live data changes.

**Schema release.** In 24, 25 and 29 include the additive migration, generated types, database tests and application together. Workers Builds can reach users before the migration. Test the previous app on the updated schema and the new app against the preceding schema. Keep existing screens and writes working while the new schema is absent. Gate the new controls until their data is available and preserve queued work for retry. Never treat a network or access error as a missing column. Verify recovery after a refresh on the updated schema. Run these checks locally and in CI only. Flag migration ordering and the hosted migration check for the human releasing each PR.

| Run        | Deliverable at the kit                                            | Suggested size | Handoff name under `docs/units/` |
| ---------- | ----------------------------------------------------------------- | -------------- | -------------------------------- |
| `/unit 24` | Return to doubles at the tempo actually used                      | Full           | `24-named-practices.md`          |
| `/unit 25` | Play over an offline band with the guide drums out                | Full           | `25-backing-grooves.md`          |
| `/unit 26` | Try an unfamiliar cover by ear, reveal the part and loop a change | Full           | `26-first-listen.md`             |
| `/unit 27` | Run a timed warm-up and jam without leaving Free practice         | Standard       | `27-timed-routines.md`           |
| `/unit 28` | Move from the warm-up into songs and loops in one sitting         | Full           | `28-mixed-routines.md`           |
| `/unit 29` | Save a routine, reuse it on another device and resume locally     | Full           | `29-saved-routines.md`           |
| `/unit 30` | Bring a coach's plan into the app and match it to the library     | Standard       | `30-portable-plans.md`           |
| `/unit 31` | Try three feels over the same riff, then lead a change            | Standard       | `31-riff-workshop.md`            |
| `/unit 32` | Choose next month's work from a private review of actual sessions | Standard       | `32-practice-review.md`          |

**A rehearsal to build against.** Use synthetic charts and replaceable names. The five rows below are one acceptance example, never compulsory setup. A player should also be able to go straight to the last row.

| Minutes | What the drummer does                                                                                         | What to listen for                                 |
| ------- | ------------------------------------------------------------------------------------------------------------- | -------------------------------------------------- |
| 5       | Named doubles at a tempo the drummer chooses. Alternate a bar of singles and a bar of doubles in sixteenths.  | Is the second tap as clear as the first?           |
| 10      | Named one-pedal practice. Add a second, then third sixteenth under ride eighths. Find an even tempo.          | Does the backbeat stay put?                        |
| 10      | First listen to prepared track 1, rock. Join after two bars, play through a change and reveal the part.       | What signalled the chorus?                         |
| 20      | Slow a saved transition in a cover. Include two bars either side. Check against the chart, then play through. | Does the first note after the fill land in time?   |
| 15      | Try rock, funk and disco over the prepared mid-tempo riff. Return to the most useful part and cue the ending. | Does the new feel change what the guitarist plays? |

For a short night, use five minutes of doubles, ten on one transition and five on a first listen. For a longer trial use four ordered groups of four hour-long sessions, each with five named blocks, their durations and instructions. Move or skip any session. Use names like “one-pedal baseline” across sessions so a date change breaks nothing. Try two unfamiliar covers each week. Compare a 30-second baseline and retest by ear at the original tempo, even if the exercise now opens faster or slower. Use an outside recorder and choose that tempo by hand. These are examples for fixtures and Human checks. Keep them out of default accounts.

**Shared acceptance.** Preserve direct play, existing shortcuts, count-in and session rules. Each unit must exercise one way to appear busy without practising. A prepared step, timer, skip, import, resume or report never adds practice time. Only the existing source records its own qualifying playback. Use `practiceTargetOf` and `trackerFeed` in `src/features/practice/trackerFeed.ts` to resolve it. Do not add a parallel clock to Stats. A drummer judges accuracy, recovery and feel. Exercise the changed screens at all three project sizes and compare source sessions with the same actions outside the routine. Route each Human check to Shane under the existing workflow. Keep real charts, personal plans and recordings out of the repo.

**Prepare the material before playing.** In the longer trial, choose a numbered list of unheard covers in several styles, each with a playable band and a drum part that can be muted. Reserve a few more tracks for solo alternatives. Prepare four riffs at well-separated tempos, one of them a shuffle. Arrange a baseline rehearsal and a final band night with the same players, or do both solo. Unit 30 can match supported sources before the first sitting. For earlier units, prepare examples by hand. A cue such as “Solo, use track 11” stays prose, as does “Play whichever feels less sure”. The drummer chooses what to do.

**Open questions from January, outside 24–32.** Keep these in the accompanying plan for now.

- How should the drummer record, keep and replay their own takes, pair a baseline with its retest and retrieve the baseline setting independently of the latest tempo? An existing song link cannot capture a performance.
- Where should a session's check answer and free note live? How should the drummer enter and compare their own cold-cover judgements (entry, first change, ending, each 0 missed, 1 late, 2 caught) and rehearsal judgements (how soon it came together and whether it ended together)? None can be inferred from playback.
- Where does the drummer say a whole cover is ready? A song reads as mastered only when all its loops are finished, and a clean loop is not a finished song. Unit 15's undesigned “Down” mark is the nearest idea.
- What should handle preparation beyond matching supported steps, such as booking players, listing materials mentioned only in instructions, queuing external audio riffs or playing a multi-song set within one timed block? What should pace listening, rehearsal or other work away from the player? Outside practice can log time manually.

### 24 Named practices

**Build brief.** Full, new table and tracker attribution. Read AGENTS.md sections Supabase, Free practice, Practice sessions and progress, PWA and offline, and Songs first, practice screen and stats. Start in `src/features/freePractice/`, `src/features/practice/` and `src/features/stats/`. Keep the schema and generated types in step. This unit delivers the repeatable warm-up by itself. Do not wait for routines.

Shane (2026-12-06): "We probably need some way to save or keep track of practices we're doing, like so I know to roll up and I'm doing oh doubles with Jon Wooten or oh I'm doing funk style practice."

**Goal:** what is being worked on in free practice has a name, chosen in one tap, so the app brings back the tempo it was worked at and shows that tempo changing over days.

**For whom and when** (job 7, and job 6, pick up where they left off): someone months in who rolls up and carries on with "Double strokes" where yesterday ended. They can find the last setting without consulting a log and listen for even second strokes at whatever tempo they choose.

**What it does for a drummer, and what it can't.** Practice is deliberate. The name recalls what to work on and where to start. Over a free metronome it adds memory: the tempo comes back and its history is kept. It can't tell clean doubles from sloppy ones: the tempo shown is the tempo the click was set to, and a drummer who pushes the click faster than their hands is told nothing by the app.

**Scope**

- **"Working on", beside the practice choices near the top of Free practice:** a row of the practices practised most recently (as many as fit one line: about three on a phone), the chosen one marked (the `selected` tokens), then "Just practising", "All" when there are more than fit, and "New". One tap switches. It is on the page, not behind a menu, so what the time is about to be counted under is read before Play is pressed. The page opens on the practice practised last, or "Just practising"
- **A practice is a name and nothing else.** "New" opens a form in the page: one field, and a fixed list of suggestions as one-tap choices ("Single strokes", "Double strokes", "Paradiddles", "Flams", "Grooves", "Fills", "Time") that save at once, because typing with sticks in hand is the slowest step on the page. A name that matches an existing practice (case ignored) chooses that one. Creation is online only. Reuse the form id on retry. After a unique conflict (23505), resolve the owned row before selecting it. For a name collision with a different id, choose the existing practice and attribute the open session to its actual id. If unresolved, keep the current session and offer retry.
- **Start where the drummer finished.** For a named click, offer the last BPM and meter that actually sounded in its latest qualifying click session. Store that pair on the session alongside the existing most-played pair. A paused adjustment, silent interval, count-in or unplayed suggestion cannot replace it. Show the setting before Play and let the drummer change it. Never move it automatically in response to passes or time. With no history keep the current setup. For a legacy click session without the pair, offer its recorded working setting and label it accordingly. Preserve the Unit 23 late-read guard.
- **"Last time"**, one line under the BPM for the chosen practice, e.g. "Last time: 100 BPM · 12 min · 3 days ago". Distinguish the working BPM from the starting control when they differ. Its History opens under it: one row per day with the time and the BPM most of the day was played at (`historyDays`' rule, by whole BPM as the tracker banks a free session, never by percent), ten rows and then "Show all". A row also says where the day's last session ended ("ended at 100 BPM", with the meter when most of the day was in another) when that isn't the day's working BPM, so a tempo settled on weeks ago can be set again. Nothing is said for a last session that kept no ending
- **Naming after starting:** "New" while "Just practising" is playing makes the new practice current and carries the open session over to it (one rule in the tracker, with a test), so the minutes already played go with the name. Switching between two named practices ends one session and opens the next, as changing loop does; the click carries on at the new practice's tempo
- **Recorded:** a session carries its practice (`free_sessions.practice_id`, null for "Just practising"); a trigger moves the practice's `last_practiced_at`
- **Stats:** "Where the time went" has a row per practice by name and one "Free practice" for unnamed time. A "Practice tempo" section under Loop progress, in its shape: each practice with the BPM of its first and latest practice day ("100 → 112 BPM"), its time, days and a sparkline, six and then "Show all". Stated without judgement: a tempo that went down is written the same way, since slower is sometimes the exercise
- **Rename and delete** in the chosen practice's More menu. Delete confirms inline and keeps the time: its sessions stay and count as "Free practice". That holds for a session still on its way too: one queued offline and sent after its practice was deleted on another device is refused for its practice (23503), and is then sent again under the same id with no practice, never dropped as a loop's session is when its loop is gone (Copilot on #56)
- **Data:** `free_practices` (Data model), with a unique index on the user and the lower-cased name; `free_sessions.practice_id` references `free_practices (id, user_id)`, set to null on delete (`on delete set null (practice_id)`). RLS, revokes and column grants per AGENTS.md (insert `id, user_id, name`; update `name`; delete). Follow the [schema release](#running-the-practice-roadmap) for the table, reference and nullable recall fields. Include those fields in the insert grant and offline payload. Read legacy queued writes without them. `tests/db` covers RLS, grants, valid pairs, the unique name, the set-null and the trigger.

**Walk-throughs** (from the app open on Songs)

- _Rolling up to yesterday's doubles:_ Free practice (1), "Double strokes" is already chosen at 100 BPM with "Last time: 100 BPM · 12 min · yesterday", Play (2)
- _Something else today:_ Free practice (1), "Funk grooves" in the row (2), Play (3)
- _A first practice, sticks in hand:_ New (1), "Paradiddles" (2): saved and chosen, no typing. Play (3)
- _Started without thinking, five minutes in:_ New, "Fills": the five minutes go with it
- _A lesson's own name:_ New, type "Doubles (Jon Wooten)", Save
- _Offline:_ cached practices are available in the row or under "All". "New" is off with its note. Queue time under the chosen practice, or unnamed for "Just practising".
- _Never names anything:_ "Just practising" is a whole way to use the page, and nothing ever asks for a name

**Acceptance:**

- A practice is made in two taps from a suggestion, or by a typed name, and is in the row on every device; the same name twice chooses the first
- Play a named click for 8 minutes at 100 and 1 minute at 130, then dial 140 while paused. Reopen at 130. History shows 100 for those nine minutes. Repeat offline and after sync on another device. Replay an older queued session last and verify that session chronology still determines recall. A discarded short session changes neither value.
- A session is logged under the chosen practice; naming while "Just practising" plays carries the open session over; deleting a practice keeps its time in Stats as "Free practice", for sessions already saved and for one replayed from the outbox after the delete
- "Last time", History and Stats' "Practice tempo" agree with the practice's sessions in the database (the seed gains practices)
- "Just practising" works exactly as Unit 23 and nothing prompts for a name

**Test focus:** the tracker (switching practice, naming while playing); which settings a practice opens at (ties, one short session, none); the name match (race two devices creating the same name and verify the winning id on both sessions); each stats module; `tests/db`; e2e for make, choose, practise and read back at each size. **QA focus:** thirty practices; a 60-character name in the row on a phone; switching mid-click; two devices. **Human check:** a fortnight of warm-ups: is the row's order right, can you continue where you finished and distinguish that from the working BPM, are the suggestions the right ones.

**Not in this unit, and why**

- A lesson's link or video on a practice ("Jon Wooten" is likely a YouTube or Drumeo lesson): useful, and the parser and `LinkOut` exist, but it is a tool of its own (backlog)
- Notes, tags or folders on a practice: the name is enough until thirty practices say otherwise
- A target tempo, or "Mark finished": a rudiment is never finished, and a goal to set is a chore until someone asks for it
- "Not practised lately" for practices: a rudiment dropped on purpose would nag
- Making a practice offline: its sessions reference it, so the two queued writes would need an order. A drummer without a cached practice can play unnamed. Revisit if Shane names things at the jam space
- A practice tied to a song: songs have loops for that

**Decided by the agent.** Keep the ending click setting for the drummer's next start (principle 2) and the most-played setting for history (principle 1). Suggestions and the unnamed path beat mandatory naming (principle 3). Bet 11 in product-evidence.md covers whether the remembered click earns a return visit. **Open questions for Shane.** None blocking.

**Carried forward**

None yet.

### 25 Backing grooves

**Build brief.** Full, shared player and new recorded setting. Build after 24 because groove recall belongs to a named practice. Read AGENTS.md sections Supabase, Player, Count-in, Free practice, Practice sessions and progress, and PWA and offline. Follow the [schema release](#running-the-practice-roadmap) for `free_sessions.groove`. Include both issues under Carried forward in the first tests. Leave timed steps and guided variations to 27 and 31.

Part of Shane's free practice request (2026-12-06): "with this metronome I'd love to include 'backing tracks' where you can choose something in the background… like 'basic funk backing'… with guitar pro tabs it sounds fun with the midi so we just need that… Whatever grooves you can get."

**Goal:** on the Free practice page, a band to play over: pick a groove ("Funk in E", "12-bar shuffle") and bass and electric piano loop under the metronome, with the groove's drum part on screen to read and, if wanted, to hear.

**For whom and when** (job 7, and job 4, read along): jamming in a style, working a feel, or keeping time with something musical rather than a click. This is the fun in the zone, and time at the kit is what it buys; it also gives what a click can't: a form to keep (twelve bars, a turnaround to set up with a fill) and a part to lock in with.

**What it does for a drummer, and what it can't.** Practice is fun, and it starts: a band in two or three taps with no tab to find. Over a jam track on YouTube it adds the tempo under the drummer's hand, the drum part to read, a click locked to the band, and time that counts. It can't say whether the playing sat in the pocket, and a synth band is not a real one: whether a groove is worth playing over is the Human check's to say, not a test's.

**Where the grooves come from** (searched 2026-12-06): no library of drumless backing tracks in a format alphaTab reads (Guitar Pro, MusicXML, alphaTex) under a licence that allows bundling was found. Drumeo, Buster Birch, Karaoke-Version and Bandcamp's drumless packs are MP3s for personal practice. MMA (Musical MIDI Accompaniment) generates MIDI from chord charts, but it is GPL with no word on its output's licence, and alphaTab doesn't import MIDI. Google's Groove MIDI Dataset is CC BY 4.0 but drums only. So **the app's grooves are written for it, in alphaTex**: chord progressions and generic grooves are not anyone's (from memory, not legal advice), and a groove written here is ours to commit. Real songs stay out, as the fixtures do.

**The limit, in the open:** agents can't hear. A test can prove a groove loads, loops and has the bars it says; only Shane's ear can say whether it grooves. So the first set is small and each has to earn its place in the Human check; a groove that sounds cheesy is deleted, not tuned for ever.

**Scope**

- **A catalogue in code** (`src/features/freePractice/grooves/`, pure; each groove a name, a style, a meter, its home tempo, its length in bars and its alphaTex). Eight to start, one per feel a drummer practises: straight-eighths rock, sixteenth-note funk (a one-chord vamp), a 12-bar shuffle, a slow 12/8 blues, pop (I–V–vi–IV), a reggae one-drop, a bossa nova, jazz swing with a walking bass. Each has a form, not one bar repeated: eight to sixteen bars with a change and a turnaround in the last bar, so there is somewhere to put a fill. Each has bass and one or two of keys, organ and guitar, and a reference drum part. More is a data change: a new entry and nothing else. A test loads every groove through alphaTab and fails on any warning (as `npm run fixtures` does), on a length or meter that differs from its entry, or on one with no drum track
- **On the page:** a "Backing" panel under the metronome: "None" (the click alone, Unit 23's page exactly) or a groove from a list grouped by style. Choosing one while playing carries on from its first bar with no stop to undo
- **Tempo:** a groove is written at its home tempo (swing at 140; the slow blues at a dotted quarter of 60, which its 12/8 eighth-note click shows as 180) and plays within both the player ratio (¼× to 2×) and the whole-BPM range (30–240); choosing a groove with "Just practising", or on a practice that has never used it, sets the BPM to its home tempo. The meter is the groove's: the meter control shows it and is off
- **What a band brings back:** the count-in (so the band comes in on one), the metronome's on/off switch and M (the band alone is still sound), and the controls bar's Mute drums, Drums only and Song volume, which is the band against the click
- **The drum part** is drawn as the score, in the layout for the width, and muted on open: you are the drummer. "Drums in" to hear it first is Mute drums off
- **Remembered and recorded:** a session records the groove most of it was played to (`free_sessions.groove`, null for the click alone; the BPM's rule), and a practice opens with its last session's predominant backing. A groove takes its own working tempo from matching history or its home tempo. Click-only recall uses Unit 24's latest sounding click setting, including any click segment in a qualifying mixed session. A band never writes that setting. An additive text column with a length check, not an enum, so a new groove needs no migration; a key the app no longer has plays the click and, wherever a session's groove is named, reads "A groove no longer in the app" (only the key is stored, so there is no name to show)
- Offline: the grooves ship with the app, so all of them play at the jam space

**Walk-throughs**

- _"Funk grooves", months in:_ Free practice (1), the practice already chosen with the funk vamp at 96, Play (2)
- _Trying styles:_ Backing (1), "Reggae one-drop" (2): the band carries on in the new groove and the drum part on screen shows the one-drop
- _Learning a groove first:_ Mute drums off to hear it, then on to play it
- _The click alone:_ Backing stays "None"; nothing about Unit 23 changes
- _Day one:_ Free practice, Backing, "Straight-eighths rock", Play: a band, before any tab is uploaded

**Acceptance:**

- Every groove in the catalogue loads and loops without a gap or a stray bar at every size. The controls, restored tempo, player and saved BPM agree at both limits. For 140 BPM allow 35–240, for 60 BPM allow 30–120. Check the displayed beat unit against the actual click in compound meters.
- With an audible band and the click off, time counts. With both silent, show the silence notice and record nothing. Test the transition both ways during playback.
- The groove's drums are muted on open, and Mute drums, Drums only, Song volume, the count-in and the metronome switch act on it as on a song
- Select the groove by total playing time, including click alone as its own choice. Within that choice use the most-played BPM and meter pair. Later wins each tie. With 20 seconds at 90 and 20 at 95 on A followed by 30 at 150 on B, save A at 95, and recall it on the next visit. Preserve the full 70 seconds. Switching back to click only for a named technique restores its own tempo. Starting a fresh groove cannot inherit that tempo.
- Switching groove while playing carries on in the new one; with "None" the page is Unit 23's

**Test focus:** the catalogue test above; the tracker's groove rule (two grooves, a tie); the settings a practice opens at. **QA focus:** every groove at its lower bound, home tempo and upper bound; switching groove fast; a phone in portrait reading the drum part. **Human check:** by ear at the kit, each groove: does it sit right, which are dropped, which styles are missing.

**Not in this unit, and why**

- Audio backing tracks (an MP3, a YouTube jam track): Shane asked for the synth, and none found can be bundled. A YouTube jam track as a link on a practice is the lesson-link tool's job (backlog)
- User-made grooves, chord charts or a change of key: write more grooves first
- Human-played drum parts from the Groove MIDI Dataset: alphaTab doesn't import MIDI, and written parts read cleaner

**Decided by the agent.** Preserve the current 30–240 BPM storage bounds over supporting every possible ratio (principle 1). Start with the guide muted to make room for the drummer and offer it immediately for comparison (principle 2). Use the rock and funk entries as the first rehearsal cases. Unit 31 tests the transfer to a live riff (bet 15). **Open questions for Shane.** None blocking.

**Carried forward.** None. Unit 25 covers both Unit 23 cases with tempo limits and audible-band tests.

### 26 First listen in Jam

**Goal.** Play a whole tab by ear with its band, reveal the drum part on demand, then work the first missed change in the existing loop editor. Depends on 06 and 21.

**For whom and when.** Jobs 1, 2 and 8. The band calls a song Shane hasn't learnt. At home he wants to find the groove before reading the answer.

**What it does for a drummer, and what it can't.** Makes practice deliberate. One action hides the part and takes the kit out of the mix. The same chart is ready to inspect afterwards. The app can't know whether the song is new to the drummer, whether a change landed or whether the remaining instruments play throughout.

**Brief.** Full, shared playback. Read AGENTS.md sections Player, Count-in, Whole-song practice, Keyboard shortcuts and focus, Songs with recordings and The score stays put. Touch `src/features/song/`, `src/features/player/` and their tests. Keep the existing tracker and schema.

**Scope and acceptance**

- Offer First listen from the song overview without showing the score first. If the chart is known to have no drum track, explain why this option is unavailable and keep regular playback accessible. Start paused at bar one. Before Play, show the source, tempo, count-in and Reveal. Until Reveal, keep notation, cursor, sections and bar hints out of view and the accessibility tree. Gate seek, edit, mixer and shortcut paths that could expose the part.
- Verify a loaded tab with a drum track and a playable backing track. Mute the kit before the first sample. Respect individually muted tracks. If nothing would sound, explain and offer normal playback by choice. No silent substitution for a waiting, failed or unavailable source.
- Reveal pauses, shows the current bar and offers a replay with drums. The replay starts two bars before the bar revealed, or the last one chosen on the score or with a key, so the cue that announces a change is heard (never before bar 1). It says where it starts, and it stays for another go at the same bar. Let the drummer reveal immediately or after the ending. Restore the prior mix and settings on exit, including Drums only and Mute all. An incompatible starting mix offers an explicit temporary backing mix or cancel. Do not silently unmute tracks. Never write the temporary override to preferences.
- Ordinary whole-tab time counts once under Unit 21. Opening, counting in, revealing and returning add no time by themselves.

**Walk-throughs from Songs**

- Song (1), First listen (2), Play (3). Reveal (1), replay with drums (2).
- Drum-only file. Song (1), normal Play screen (2), Play (3). Explain why First listen needs a band.
- Offline with a cached multitrack tab. Same three taps. A missing file offers another song. Free practice (1), Play (2) still works without a library.

**Decided by the agent.** Explicit reveal over an automatic reveal at the end (principle 2). Playing on past a change doesn't move the replay (the drummer's plan, principle 2). Defer video challenges because a recording can expose the part and the player cannot remove its drums. No automatic scores.

**Open questions for Shane.** None blocking.

**Test and QA.** Inspect synth mutes before Play, late loads, rapid exit, competing shortcuts and restore under StrictMode. At all sizes verify no flash of notation. Play 45 seconds, Reveal and pause for ten, then replay for 45 seconds. Expect two qualifying sessions totalling 90 seconds. Reveal alone never creates a third.

**Human check.** Bet 12. Try an unfamiliar rock chart. Can Shane hear a cue he missed and loop it without losing the spot?

**Carried forward**

None yet.

### 27 Timed routines in Free practice

**Goal.** Set up a short sequence of click or backing exercises and run it today. Deliver a working in-memory routine before any routine storage. Depends on 24 and 25.

**For whom and when.** Jobs 7 and 9. At the pad or kit, the drummer has twenty minutes and wants to spend them on doubles and time rather than watch a phone timer.

**What it does for a drummer, and what it can't.** Makes practice deliberate. The next instruction and its sound are together. Time at a tempo gives no evidence that the strokes were clean.

**Build brief.** Read AGENTS.md sections Free practice, Keyboard shortcuts and focus, and Visual design. Start in `src/features/freePractice/`. Keep the draft and its small runner in `src/features/routines/`. Observe the same eligible playback intervals as Free practice. If that requires changing the tracker or player, rerun sizing as Full before touching either.

- Add Routines within Free practice. One tap adds the current setup to a draft. Each step has a stable ID, a named or unnamed practice, click with meter or groove with its own meter, optional suggested starting BPM for a click, optional whole minutes and one optional plain-text instruction. Offer 5, 10, 15, 20 and untimed in one tap, plus any other whole duration from 1 to 180 minutes. Reorder, remove and repeat a target without typing. A click with no history can start with a labelled suggestion or the current setting. For a returning named click, resolve Unit 24 recall when entering the step. Keep the step’s explicit meter. Show the source of the tempo before Play. Instructions about when to change tempo are text for the drummer.
- Show the current instruction, time and next step without displacing Play. Pause freezes the countdown. At zero show “Time up” and keep the beat going. Next, Previous, Repeat and End are explicit. Next can skip a step. Land paused, with the new setup visible. End stops the sound. Keep it for this visit only until Unit 29. Say so before setup.
- Derive elapsed time from eligible intervals, including short ones, independent of the 30-second save threshold. Respect the source's count-in, silent, hidden and idle rules. Repeating a step resets its clock only. Never split a tracker session just to restart the timer.

**Walk-throughs.** From Free practice with a click, Routines → Add current → 5 min → Start → Play (5). Returning player adds a groove then moves between prepared steps with Next → Play (2). No saved practices or connection? Add the unnamed click and play offline. Missing groove? Offer Choose backing, Click only or Skip before playing.

**Acceptance**

1. Run five minutes of doubles followed by ten of groove. Pause at 4:59, wait and resume. Zero cannot stop the player, start the next step or add a practice row. A single advance selects one new target.
2. Reorder two steps pointing to the same practice and remove one. The other keeps its cue. Play at a different BPM from the suggestion, then revisit the named practice. The actual ending BPM wins, the suggestion stays unchanged and skipping writes neither a session nor a new tempo. An empty draft leaves ordinary Free practice usable. A stale callback cannot restart a previous step.
3. Compare Stats with identical manual playback, including a muted minute, a sub-threshold pause and an overrun. The totals and ownership match.

**Test focus.** Fake-clock transitions and integration with real playback state. **QA focus.** Hammer Next while a groove loads. Inspect the clock and controls at the shortest phone height. **Human check.** Run the warm-up holding sticks. Does the quiet end cue suffice?

**Decided by the agent.** Explicit advance over automatic changes protects the last phrase (principles 2 and 5). The timer only paces the sitting. The drummer controls every tempo change. **Bet 13.** Drop setup that takes longer than using a separate timer. **Open questions for Shane.** None blocking.

**Carried forward**

None yet.

### 28 Bring songs and loops into routines

**Goal.** Move from doubles to a slow transition, then an unfamiliar song and a play-along in one sitting, with each player ready at the intended part.

**For whom and when.** Jobs 2, 3, 6 and 9. At the kit, Shane wants the next exercise without searching the library between blocks.

**What it does for a drummer, and what it can't.** Practice starts sooner and stays deliberate. A step recalls the exact music and its controls, which a phone timer can't. Minutes give a cue to switch. They say nothing about accuracy or finishing a cover.

**Brief.** Full, shared playback and timing. Read AGENTS.md sections Loops, Whole-song practice, Free practice, Songs with recordings, Keyboard shortcuts and focus and PWA and offline. Depends on 26 and 27. Touch Unit 27's runner, `src/features/song/`, `src/features/loops/`, `src/features/practice/` and `src/lib/routes.ts`. No new logging or migration.

**Scope and acceptance**

- Extend the in-memory queue in `/practice`. Add a whole tab, First listen (26), saved loop or explicit in-app Original or Drumless recording. Choose by song ID and loop or recording identity. Retain each occurrence's own step ID, optional minutes and cue. Show the exact source before Play.
- Use existing song and loop routes. Resolve current ownership and availability on entry. Honour the saved loop speed. Move from a named click into a prepared riff loop and a song, then back. Keep each song or loop at its own speed ratio over the relevant bar tempo and the technique at its own BPM. Keep Finish, speed changes and pedal actions working normally. An unavailable target offers retry, replace or skip. Never start a different source, including a fallback tab.
- Keep one active player. Keep the queue above route changes. Use the existing path builders with owned IDs, never song-title matches. On Next, stop the outgoing source and ignore late events. Leave the next paused. Drive Unit 27's timer only from qualifying playback of this step via the existing tracker. Preserve count-in, visibility, buffering, idle and short-session rules. Pause the step clock if the drummer leaves its target. Zero leaves playback running until the drummer moves on.
- Queue changes never create practice time or mark a loop finished. Preserve normal offline writes. Leaving the routine keeps independent practice available.

**Walk-throughs**

- Free practice (1), Routines (2), Add (3), song (4), loop (5), Start (6), Play (7). During a run, Next (1), Play (2).
- No loops. Choose a whole tab in place of a loop, same tap count.
- Offline recording. Skip (1), Play a cached loop (2).

**Decided by the agent.** Explicit advance over autoplay (principles 2 and 3). Keep ordinary pedals on loops. Defer saved routines and resume to 29, portability to 30 and reflection to 32.

**Open questions for Shane.** None blocking.

**Test and QA.** Exercise repeated targets, a deleted loop, late video, rapid Next and offline replay. Compare source rows and Stats with standalone playback. Check all three sizes with pedals.

**Human check.** Bet 13. Can Shane move through a mixed hour without hunting for a song or interrupting a good take?

**Carried forward**

None yet.

### 29 Save a routine and resume it

**Goal.** Turn a useful queue from Unit 28 into a reusable routine. Save the plan across devices and keep a place in an interrupted run on the original device.

**For whom and when.** Jobs 6 and 9. Set up the hour on a laptop, start it from a phone at the kit, and return to the unfinished step after dinner.

**What it does for a drummer, and what it can't.** Practice starts sooner. One choice restores the order, cues and intended sources. A saved position only says where to offer a return. It cannot prove completion or reconstruct a take.

**Build brief.** Full. Read AGENTS.md sections Supabase, App shell, auth and data hooks, PWA and offline, Sign-in and sign-out. Extend `src/features/routines/` and the query cache. Follow the [schema release](#running-the-practice-roadmap) for the two tables in Data model. Keep player ownership with Unit 28.

- Offer Save on the draft with an editable suggested name. In Routines show saved names, step count and planned minutes. Label untimed steps separately. Allow edit, reorder, duplicate and confirmed delete. No routine is required for normal practice.
- Save a parent and its ordered steps atomically with stable IDs and a revision check. A lost response and retry must not duplicate rows. On stale save keep the local draft, offer reload or save a copy. Never modify a song, loop, named practice or previous session through routine edits.
- For a saved run remember only routine, revision and current step IDs on this device, scoped to the signed-in user. Resume opens that step paused with its full timer. Offer Start over. Clear the pointer on End, deletion and account change. A revision mismatch offers the updated list, never the old numeric position.
- Cached plans are playable offline. Disable remote edits with a reason. A missing or deleted reference stays a labelled slot with Replace and Skip. A removed backing key must never silently select another band. Repeat resolution after reconnect.

**Walk-throughs.** From Songs, Free practice → Routines → saved name → Play (4). When a return is available, Free practice → Resume → Play (3). No library? Save a click-only plan with the suggested name. Offline with a missing tab? Skip → Play on the cached next step (2). No copy of a plan yet? Keep the disposable queue available.

**Acceptance**

1. Round-trip two identical targets with different instructions on two accounts and two devices. Verify order, cross-owner denial for each reference, constraints, concurrent edit protection, transaction rollback and retry after a lost response. Regenerate types and include `tests/db`.
2. Delete one referenced loop elsewhere and resume. Its slot remains unplayable, the other steps still work, and no practice time appears until a source actually plays.
3. Resume after reload, rename, reorder, sign-out and offline restart. Neither another user's plan nor their position may appear. Removing a routine preserves all underlying music and Stats.

**Decided by the agent.** Sync the plan. Keep the resume pointer local to avoid one device taking over another's sitting (principles 2 and 7). Defer live handoff and offline editing until the simpler return proves insufficient. **Open questions for Shane.** None blocking.

**Test focus.** RLS, revoked grants, stale writes, user change during fetch, outbox independence. **QA focus.** Alternate phone and desktop, then interrupt an offline run. **Human check.** Bet 13. Is returning to the step enough, or did resetting its timer cost useful practice?

**Carried forward**

None yet.

### 30 Bring in a coaching plan

**Goal.** Bring a set of sessions prepared outside PracticePal into Routines. Match each exercise to the drummer's own music once. Deliver a documented, versioned JSON example that a coach or another agent can write without access to the account. Depends on 29.

**For whom and when.** Jobs 6 and 9. On a laptop before the first week, prepare an ordered set of sessions. At the kit the drummer can pick any session or an abbreviated practice, even after missing a week.

**What it does for a drummer, and what it can't.** Saves retyping instructions and choosing material at the kit. Keeps instructions beside the part being played. A plan cannot supply the drummer's missing recording or prove two similarly named tabs are the same arrangement.

**Build brief.** Standard if using the Unit 29 save path unchanged. Read AGENTS.md sections Lists, files and ids, Loops, Free practice and PWA and offline. Keep the portable format and validation pure in `src/features/routines/`. Ship format documentation, one valid example and invalid fixtures with the UI.

- Offer Import and Export from Routines. A version 1 file contains ordered named routines and steps. For clicks, round-trip `beatsPerBar` and `beatUnit` using the supported meters. Grooves derive meter from their catalogue entry. Each step has a kind, display label, optional minutes, plain cue, optional suggested starting BPM for clicks only and optional file-local target key. Preserve named references and alternatives literally. Never interpret dates, conditions or tempo advice as commands. Use distinct kinds for click, groove, saved loop, whole tab, first listen and in-app recording. Describe targets by human-readable labels, optional bar hints and public catalogue keys. Never put account or database IDs, URLs, media, tokens, practice logs or executable content in the file.
- Preview names, order, duration and unresolved steps before writing. Group referenced materials by file-local key so the drummer can match numbered tracks, riffs and named exercises once before playing. Different cues and block names may share a key. A unique title may be suggested. Require confirmation before binding, show bar ranges and sources for ambiguous choices, allow unbound slots. Unit 27 resolves the click at play time. Export only the optional plan suggestion, never a recalled value. A groove, song or saved loop uses its own settings.
- Save selected routines as new copies through Unit 29. If interrupted, show which routines saved and retry only outstanding ones with the same IDs. An explicit new import shows name conflicts before creating copies. No silent edits. Offline preview and export work for locally available plans. Explain when saving needs a connection.

**Walk-throughs.** From Routines, Import → file → preview → confirm mapped items → Save. Choose the saved plan → Play (2 to sound after setup). No tab? Leave the slot open and play a click step. Two versions of a song? Choose one by source and bar range or skip. A cancelled preview changes nothing.

**Acceptance**

1. Export and reimport the five-step hour in the roadmap and a 20-minute alternative. Test 16 ordered sessions of five blocks with shared targets, preserved duplicates and no private identifiers. Omit all technique tempos in this file. Map the numbered tracks and four riffs used as playable steps before saving. Leave a solo-only track unbound. Skip a session and verify a later named retest still opens the same practice. Preserve a solo instruction as text. A second account must make its own bindings. In a separate example two fresh clicks suggested at 90 BPM in 6/8 and 4/4 must reopen in their own meters.
2. Reject unsupported versions, unknown kinds, conflicting keys, invalid bounds, oversized input and malformed JSON before any writes. Define size and text limits in the format and apply them on export too. Display text literally. Identify the failing routine and step.
3. Cancel, retry an interrupted multi-save, then run one imported loop. No duplicate copy on retry, no new session until real playback.

**Decided by the agent.** A portable file over a coach login (principles 2 and 3). No ZIP, public sharing or automatic song downloads. Leave creating new loops to the existing editor. **Open questions for Shane.** None blocking.

**Test focus.** Round trips, hostile text, missing catalogue entries and partial saves. **QA focus.** Match a month on a laptop, then start a prepared session on a phone without browsing. **Human check.** Bet 14. Is matching a week's work quicker than entering it by hand, and can you play it without looking up a track at the kit?

**Carried forward**

None yet.

### 31 One riff, three feels

**Goal.** Give the drummer a way to develop a repeating riff into a song. Use the Unit 25 band and the Unit 29 routine editor to offer a playable exercise without a file or any setup.

**For whom and when.** Jobs 7 and 8. A guitarist has a riff and the drummer has run out of ideas. Practise keeping the riff fixed while changing the part underneath.

**What it does for a drummer, and what it can't.** Makes a jam deliberate and fun. Hearing the same phrase under three parts makes the effect of each choice audible. The app cannot tell which fits the guitarist or whether the player can follow a live cue.

**Build brief.** Standard. Read AGENTS.md sections Free practice, Count-in, Visual design and Practice sessions and progress. Use the existing groove catalogue, routine steps and cue text. No alternate player or new session type.

- In Routines (moved from Free practice's first screen on 2027-01-01, see the follow-up to 24–32) offer an optional “One riff, three feels” exercise. Start a disposable routine with one original eight-bar 4/4 backing around 90 BPM and muted guide drums. Keep the same bass and harmony throughout. Reuse a suitable Unit 25 groove if available. Include a short turnaround and a distinct cue back to one.
- Give each pass a short visible cue. Keep snare on 2 and 4. Try a rock kick on 1 and 3, a funk variation adding the & of 2 with a quiet snare on the a of 3, then a disco kick on all four beats with offbeat hat accents. On the return, choose a favourite and make the chorus lift without speeding up. Change only when ready.
- Offer Save as a regular routine. Play cached copies offline. Editing a saved routine follows Unit 29. For a live rehearsal, let the guitarist stretch the phrase and signal the return. Leave the app stopped when playing away from it. Existing outside practice is available separately.

**Walk-throughs.** From Songs, Free practice → Routines → Try it → Play (4). A returning drummer can repeat any pass or choose the return first. No songs and no network after installation? Use the bundled backing. No usable backing? Name the problem and offer Click only or another groove.

**Acceptance**

1. One tap from the exercise opens a ready first step. All variations use the same band, preserve the chosen tempo across the exercise and open with the guide out. Next does not start sound by itself. The final pass can be repeated.
2. Validate any new score with the Unit 25 catalogue tests. Compare the click alone, band alone and all sources muted. Changing instructions cannot add time. Offline reload and saved copies use normal routine semantics.
3. The cues are readable at the kit on a small phone. No compulsory order, names, ratings or completion gate.

**Decided by the agent.** One optional starter over a library of lessons (principles 2 and 5). Defer generated variations and automatic transitions. **Open questions for Shane.** None blocking.

**Test focus.** Catalogue integrity, step identity, guide defaults and tempo carry-over. **QA focus.** Start with an empty library and navigate the return out of order. **Human check.** Bet 15. Can the drummer use a second feel and cue a return over a friend's riff without watching the screen?

**Carried forward**

None yet.

### 32 Private practice review

**Goal.** At the end of a week or month, use Stats to decide what to practise next. Produce a short, inspectable summary the drummer can keep or take to a coach. Depends on the session and Stats work in 17, 21–25. Reuse the units above without adding tracking.

**For whom and when.** Jobs 3, 5, 6 and 9. The drummer wants to choose the next transition to revisit, skill to keep and cover to learn.

**What it does for a drummer, and what it can't.** Makes work visible beyond total minutes. Named exercises and loop histories show where time went. A whole-song session might be a fragment. The app cannot infer new songs learned, confidence, a successful first listen or whether a routine was completed.

**Build brief.** Standard. Read AGENTS.md sections Practice sessions and progress, Whole-song practice, Practice outside the app, Free practice, Songs first, practice screen and stats, and PWA and offline. Use the Stats read model, local day boundaries, tempo rules and source labels. Reuse `rangeStart` in `src/features/stats/totals.ts`. Week and Month cover the last 7 and 30 days including today. Do not substitute calendar ranges. No migration.

- In Stats open Review for the selected week or month. For All time, offer a switch to either range first. Show exact dates, days practised, time by source including separately labelled outside time, named practices and saved loops with first and last working speeds, and whole songs played. Link to the existing target where it still exists. A single observation gets one value, not a trend.
- Show three short prompts for the drummer to consider privately. Which change could I now play cold? Which part fell apart? What should I keep practising? No required answers. Label any personal judgement separately from measured facts.
- Preview a compact plain-text summary with names hidden by default. Use stable labels within the preview so each comparison is understandable. Include titles and custom labels only by explicit choice. Omit IDs, links, recordings and account details. Copy on request, with selectable text if clipboard access fails. Never send anything automatically.

**Walk-throughs.** Stats → Review (2), then choose an existing loop → Play (2 more). New player with no sessions? Show the empty period and a way to start Free practice. Only outside entries? Show their time without tempo claims. Offline or incomplete history? Identify the limitation before copying and never imply missing data is zero.

**Acceptance**

1. Compare with Stats across a month boundary, late offline replay, repeated visits and a deleted practice. The same data gives the same totals. Opening or copying writes no session. Never total planned minutes.
2. Confirm an eight-minute working tempo wins over a ten-second faster attempt. Compare only like meters and sources, and label a change of backing or meter separately. A lower last tempo carries no judgement. A song or loop without comparable speed data cannot gain a fictional BPM.
3. Check the exact text copied with names off and on, including private labels and deleted targets. Clear the preview and opt-in on account change. No external service, telemetry or automatic clipboard write.

**Decided by the agent.** Private copy over connected coaching (principles 1 and 6). Leave goals and self-assessment with the drummer. No global ranking, pass score or inferred mastery. **Open questions for Shane.** None blocking.

**Test focus.** Period boundaries, stale caches, source totals, redaction and denied clipboard access. **QA focus.** Compare full, sparse and offline months on a phone. **Human check.** Bet 16. Use the review to pick one exercise for next month. Did it change the choice?

**Carried forward**

None yet.

### Follow-up to 24–32 · Play a prepared month

Shane, 2027-01-01. Evaluate the shipped work as one practice session. Playing over managing decides the layout. Make routines reachable directly from Songs. Put resume and saved sessions ahead of editing, let players find a session by title, exercise or words from an instruction, see missing materials and start from a chosen step in the outline, keep a draft across saved runs, and make a long plan easy to preview and match. The current instruction, time, Play and next step must be legible together where space allows. Keep separate decisions to prepare a step and sound it. From the private review, let the drummer tap a whole row to return to that work or choose a routine. Preserve plain click, missing material, offline and honest time behaviour.

On 2027-01-01 Shane asked that general-purpose features grow out of his needs. Test this flow with a prepared month and a homemade pad routine with a three-minute warm-up and an untimed exercise. The second player can save, find and start their own work without importing a plan, naming a practice or choosing a song. A player can still open Free practice and play immediately. A chart known to lack a drum track explains the limitation without offering First listen. A link from a named review row returns to its meter and backing, paused at the last matching tempo when available.

**Judged as one product (Shane, 2027-01-01).** He asked whether the changes "made sense as feature changes to our product", not only for one month's plan, and chose to have the three most plan-shaped parts moved out of a new user's way. Nothing was removed:

- Songs offers Routines only once the account has a saved routine ("Start a session or resume one"). It is drawn from the copy on the device, so it is there at once for someone who uses it. Until then the upload comes first, and the way to a first routine is Free practice → Routines. On a device that has never read the list, the entry arrives with that read and moves the page down once
- “One riff, three feels” is a ready-made exercise inside Routines, first when there is nothing saved and after the drummer's own routines once there is. Free practice has one row above the metronome
- “Import a plan file” says what it takes, and sits under the builder until there is a routine

What the month should settle before more is built on it: bets 12 to 16 are guesses resting on one user. By the end of January, what has not been used is taken out or simplified.

QA walks a 16-session, 80-step month at all three sizes, checks a return mid-plan and a missing item, compares the old screens and reports work left to the drummer. See [practice flow](units/practice-flow.md).

### 33 Drills and rudiments

Shane (2026-12-31): "I'd like us to create some sort of practice materials section and add different drills and rudiments that are known to be very good. I attached a couple from drumeo I like but would love more… Basically I want to add more content." The pages he attached: single-hand builders (three, four, eight, twelve and sixteen on a hand), 32nd-note bursts, and sixteenths with diddles moved through every position of the beat. Size: Full (a migration, and something new recorded).

**Goal:** things worth practising are already in the app, written out, playing to the click, and each one opens at the tempo it was last worked at.

**For whom and when** (jobs 6 and 7 in `docs/product.md`): a drummer on a pad or warming up at the kit who has ten minutes and no plan, and one who knows exactly which rudiment they are working up. A user on day one with no songs.

**What it does for a drummer, and what it can't.** Practice is deliberate (a named exercise with its sticking on screen, not noodling) and seen to work (the tempo it was worked at comes back, beside where it started). It can't hear whether the diddles are even: the tempo shown is the tempo the click was set to, and nothing on screen claims more.

**Scope**

- **Where it is.** Inside Free practice, not a new nav item (a zone grows): `/practice` has a way to **Drills**, `/practice/drills` is the list, `/practice/drills/:drillKey` a drill. Free practice stays the current nav item on both
- **The catalogue is code** (`src/features/drills/`, pure): each drill a key, a name, a group, one line on what it trains and one on how to play it, a starting BPM, and its bars. The bars become a Guitar Pro file each through `npm run drills` (the click score's way: alphaTex, committed `.gp`, a test that fails on any alphaTex warning or a file that has drifted from its source), inlined so all of them play offline. Every drill is in a meter over 4, so a BPM is quarter notes a minute everywhere here
- **What is in it.** The 40 rudiments of the Percussive Arts Society's list in their four families (rolls, diddles, flams, drags), and exercises around them: hand builders, singles and bursts, doubles and diddle grids, accents and taps, timing and subdivisions, and coordination and fills on the kit. Common patterns, notated and worded for this app; nobody's page is copied
- **The list.** Plain rows under their groups, a filter by group and a search by name (added after QA: "paradiddle" is in 12 drills over six groups), both in the address, each row the drill's name and what it trains, and for one practised before "Last: 92 BPM · 3 days ago". What was practised last comes first, as "Lately", so yesterday's drill is on top
- **A drill's screen.** The notation with its sticking, as large as the box has room for, the following cursor, the BPM stepper (±5, ±1, tap to type), Tap, and one big Play/Pause; Space, up and down as on the metronome. It loops until paused. The click is always on. The written part is silent on open (you are the drummer) with one "Hear it" switch to have it played. A count-in from the account's setting, at the start only. Previous and next drill in the group
- **Where it was left.** It opens at the BPM most of its last session was played at, else its starting BPM; "Last time: 92 BPM · 12 min · 3 days ago", and once there are two practice days "Started at 70 BPM". Beside it what today came to, once it is logged ("Today: 6 min"); "No practice logged yet" on a new one
- **What is recorded.** Free practice's session, rules and guards unchanged (proof of sound, the idle stop, silent time not counted), with the drill's key on it. Changing drill ends one session and opens the next. It counts in everything free practice counts in; "Where the time went" keeps it under "Free practice". The metronome page opens where the metronome was left, so it skips drills' sessions
- **Data:** `free_sessions.drill text null`, 1 to 64 characters, on the insert grant. Additive. Not an enum and no foreign key: a new drill needs no migration, and a key the app no longer has reads "A drill no longer in the app" wherever it is named. The build works while the column is missing and keeps drills' sessions on the device until it is there (docs/release.md)

**Walk-throughs** (from the app open on Songs)

- _Yesterday's paradiddles:_ Free practice (1), Drills (2), the drill at the top (3), Play (4), at yesterday's tempo
- _Ten minutes and no plan:_ Drills, the "Bursts" filter, the first one, Play
- _Never seen a ratamacue:_ open it, "Hear it", Play; then switch it off and play it
- _Day one, no songs:_ a rudiment with its notation and a click, in four taps
- _Offline at the jam space:_ every drill opens and plays; the time is sent once later
- _Never uses it:_ the metronome page is as it was, with one more way out of it

**Acceptance:**

- Every drill loads with no alphaTex warning, shows its sticking where it has one, loops without a stray bar, and plays from 30 to 240 BPM
- All 40 rudiments are there by their usual names, with stickings that are right and bars that add up
- A drill's screen shows its notation, BPM and Play without scrolling the page to reach Play at 390 x 844, 820 x 1180, 1440 x 900 and a phone on its side; targets 44 px
- A minute on a drill logs one `free_sessions` row with its key, BPM and duration; it next opens at the last BPM that sounded; the metronome page's own BPM hasn't moved
- Offline a drill opens and plays, and its session reaches the server once
- Stats' totals include it and still add up; older sessions, cached rows and outbox entries with no `drill` read as plain free practice
- The migration is additive: the build before it runs unchanged on the new schema

**Trade-offs, and the principle that decided each:** no levels, order or "complete" marks (2, the drummer's plan); what was practised last first (7); the tempo is said as set, never as mastered (1); silent on open but one tap to hear (3: a written part played at you hides your own playing); a place inside Free practice, not a fifth nav item (5).

**Not in this unit, and why**

- Drills the user writes or uploads: a Guitar Pro file of an exercise is already a song. Links to a lesson on a drill: the backlog's lesson link
- A tempo that climbs or a click that drops out: the backlog's time tools, which would act on drills too
- A drill's own rows in Stats: its screen and the list say its tempo; add "Practice tempo" with Unit 24
- Named practices (Unit 24) are still wanted for what isn't in the catalogue; a drill needs no name typed

**Decided by the agent** (each can be overruled; the others are in `docs/units/33-drills.md`)

- A drill reopens as a named practice does (Unit 24): at the last BPM that sounded in its last session, or the BPM most of it was played at where that wasn't kept. Its lines and history say the most-played BPM. The choice is one function, `reopensAtBpm` in `src/features/drills/drillMemory.ts`
- The private review (Unit 32) gives drills one source row, "Free practice on drills", and no row a drill: a tempo on a drill is on its own screen
- Pause goes back to bar 1, as on the metronome's page
- Previous and next go round the group; "Lately" is five drills, on the whole list only
- The account's "Before every loop repeat" is ignored on a drill: a count-in at the start only

**Human check:** by ear and by hand: are the stickings and rhythms right on the drills you know; is the notation readable from the throne on the phone; which drills are missing, and which are filler.

**Carried forward**

None yet.

## Open human checks

Rewritten in the Unit 20 triage (2026-11-28) for the screens as they are now: the Tab page is `/songs/:id/play`, the practice screen `/songs/:id/loops/:loopId`, the overview `/songs/:id`. `docs/loose-ends.md` says what became of each earlier row; ids in brackets are its items. None of these is recorded as done; delete a row once it is. Everything audible is still unverified.

| From         | Check                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                           |
| ------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 01, 05, 08   | **First sound on iOS.** iPhone and iPad on the live app: the first Play tap makes sound on the Tab page and on a loop's practice screen, with the count-in off and on, and with the ringer on silent; the screen stays on while playing; lock and app switch mid-play                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                           |
| 01, after 13 | **Drum sound.** By ear on phone and laptop: MuseScore's kit over Sonivox (snare, hi-hat, toms, the cymbals' level, the drums lifted over the band); a song whose drum track uses another kit program, which falls back to Sonivox's kit (A13.1)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                 |
| 01, 07, 08   | **Loop seam.** A loop's seam at 50%, 100%, 200% and a typed BPM. With "before every repeat": does each repeat land on the downbeat, and is the last bar clipped (07.2, 07.4). Start latency. In 33 Build the first beat of each pass of alphaTab's own loop was measured 11 to 20 ms late in Chromium: is that heard on a short loop (drills no longer use that loop). Memory and battery on a long loop. `repeats.gp` bars 4 to 5 (13.13)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                      |
| 04           | iPhone and Android: `.gp` isn't greyed out in the picker, and an upload works; on the LAN dev server too (the non-secure-context hash and id fallbacks). A real `.gp5` or `.gpx` if one is on hand                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                              |
| 05, 16       | Every device: speed, metronome, mute, the track mixer and a changed metronome sound mid-play with no click, gap or restart; sound stops at once on leaving the page; rotating mid-play; 20 fast Play/Pause taps                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                 |
| 06           | Tab page on phone and tablet: a tap on a bar seeks there and a swipe never does; auto-scroll feels smooth on iOS; the tab opens with the clef on show (13.26), which on a phone means bar 1 and what leads in to it fill the box and bar 2 is a sliver at its edge: better than the clipped start (20.3d)?; in an installed PWA the sticky bar sits below the status bar                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                        |
| 08, 16       | **Making a loop.** Phone at the kit: "New loop" on the Tab page, picking two bars by tap with the sheet open (thumb reach, the keyboard over the form); on the practice screen "Show whole song", pick bars, hear them, "Save as loop". Laptop: dragging across bars, across a line end too                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                     |
| 08, 16       | **Count-in on screen.** Practice screen on a phone, upright and on its side: the 1-bar and 2-bar count-in number is readable from the throne and doesn't cover the bars being read (13.33b). Tab page: Play, Space or "Play loop" with the loop sheet open closes it for the number (is it readable the moment the sheet drops away?); with "before every repeat", a sheet opened mid-loop hides each repeat's count-in, which is only heard (D9: is that enough?); the score slides on the downbeat (13.33a); making a loop on a phone and playing it leaves the score where it is at Play and at Pause (20.4a), with blank under it after the Pause (20.3c): does the blank bother? Safari and Firefox: everything ran on Chromium only                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                       |
| 09, 16       | **Practice is remembered.** Practise a loop for a minute, pause (nothing should appear), go back to the song: the summary line and the loop's History are right. Then mid-practice lock the phone, switch apps, close the tab: each leaves one session with no pocket time in it (iOS Safari and an installed PWA especially: `pagehide` and `keepalive` only ran on Chromium). With "before every repeat": one session, without the count-ins                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                  |
| 09, 16       | Two devices: save a loop on the laptop, open it on a phone that had the song open a minute before; change its speed on one and open it on the other. The Songs list's order after practising two songs; Mark finished and Reopen on the overview. Count the taps from opening the app to sound (Songs, song, loop, Play)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                        |
| 10           | A real page-turner pedal on a laptop and an iPad (Page Up / Page Down or the arrows), on the practice screen and the Tab page: it switches loops while playing with no gap, and Space or the pedal never restarts a loop by accident (D5 waits on this). Safari: Space on a focused button plays or pauses and doesn't also press it; a Bluetooth keyboard's Space starts sound on iOS                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                          |
| 11           | iPhone: Add to Home Screen, open from the icon, sign in with the 6-digit code, open a song, then airplane mode: it plays, a loop's practice and a changed speed reach the server once after reconnecting, also after closing the app offline. Android Chrome: the install prompt and the maskable icon. A deploy while the installed app is open shows "Reload to update"                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                       |
| 12, 16       | **The look at the kit.** Phone in a dim room and a bright one: the score paper and notation readable from the throne on the practice screen (D6: is it big enough?), the orange not too loud. Installed PWA on iPhone and Android: the icon, the maskable crop, the status bar colour                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                           |
| metronome    | Metronome sounds, phone and laptop by ear: each sound over the kit (loud enough, not harsh, the slider's louder end), beat one louder, 2 and 4 per beat in time at 50% and 150%, a sound changed while paused plays from the same bar, and one changed while playing carries on in time                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                         |
| 14           | **Recordings.** A real YouTube video on phone, tablet and laptop: first tap, inline on iOS, slowed with YouTube's speed menu; a video whose owner blocks embedding; a Spotify link opening the app on the phone and coming back. The tab under the video on a phone: one bar to a line upright (14.8c), one line on its side (D7). At the kit, Wi-Fi off for ten seconds mid-video, then on (D8): the video is not taken away and does not restart, the mark keeps following a lined-up link, and the line under it says "You’re offline. The video may run out."; then leave it off until the video runs out and note how long that takes, whether the video is taken away then (20.7g), and whether it picks up by itself when the Wi-Fi is back. Open a recording with Wi-Fi off: the note, no error page. Then try `sandbox` on the frame: plays, fullscreen, "Watch on YouTube" (14.2)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                     |
| 16, 17       | A week of practice with the songs-first flow: the speed stepper (±5%, ±1 BPM, typed), the overview's summary, and the Stats page read against what was really practised                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                         |
| 19           | At the kit, a song with a YouTube link: line it up ("Bar 1 starts now" as the song comes in, and with the video paused on the downbeat) and play along on the tablet and on a phone in portrait. Whether a bar-by-bar mark is enough to read from and a turn a line early is early enough; whether a line-up by ear is always a little late (then a fixed reaction time comes off the press); how far a real recording drifts from its tab over a song and whether the nudges are enough                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                        |
| 19           | A real phone: "Type a time" brings up a keyboard with a colon and letters and no autocorrect bar in the way; with the video paused, a drag on YouTube's own bar moves the mark within a second; the first turn of the phone to its side mid-song keeps the bar being played on show. iPhone and iPad Safari (everything ran on Chromium): the player API in an iOS frame, Space from a Bluetooth keyboard. A video with an advert in it, if one turns up: does the mark hold still through it                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                   |
| 20           | **The score stays put.** Everything in batch 3 was measured in Chromium only. Safari on an iPhone and an iPad, Tab page: press Pause while Play is still scrolling the score into view (does the score stop where it is, or take one more step?); make a loop and play it with the sheet open; turn the phone during a count-in and while playing (the number and the beat cursor stay in the window). Airplane mode at the kit on the Tab page and a loop's practice screen: the score doesn't jump; at the top of the page nothing on a phone says the connection has gone (D11: is that missed?), and back online the empty box at the very top (20.3b): noticed? Tablet in portrait, after a logged session: "Practice logged" is readable just above the loop sheet's header, over the score's lower edge (20.3m)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                          |
| 20           | **History by day.** After a real sitting that ends with a try at full speed, read the overview: the summary ("80% → 100%"), the loop's line (100%) and History's row for today (80%, with the line under the total saying a day counts at the speed most of it was played at). Does the 80% read as right, or as the 100% gone missing (D10)? Then with a week of rows on the phone, in the Tab page's loop sheet: can the speeds be read down the list at arm's length, though they don't line up and some rows wrap (20.5a)?                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                  |
| 20           | **Sign out anyway.** Phone at the kit on a slow or captive connection: change a loop's speed, open Settings, press "Sign out anyway" and read the question cold: is it clear what goes ("The new speed of 1 loop")? With VoiceOver on the iPhone: open the question and listen for the warning and the list before the buttons; let the writes arrive and listen for "Everything has arrived now…"                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                              |
| 20           | **A stale token, and a forced sign-out.** On the live app, the first load after a token has gone stale: "Loading…" and then the list, with no red alert between (after 10 seconds the alert with "Try again" is right). After a sign-out nobody pressed, read the sign-in page's line cold: is "Anything not yet saved is kept on this device and is sent when you sign in again." enough to say the practice is safe?                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                          |
| 21           | **Whole-song practice time.** At the kit: play a song through on the Tab page with no loop set, then along to its YouTube Original, and go back: the overview's summary ("Played through · …", "Original · …") and Stats (the day, the minutes, "Where the time went", the streak) read right. iPhone: lock the phone with the video playing; the video stops and one session is logged with no time after the lock. Laptop: a real video in a background tab, paused from the browser's media control or left to end: one `original` row with the background time in it (only stubbed so far). A real stall on bad Wi-Fi: still one row. A video with an advert: does the advert's time count (YouTube's API doesn't say whether an advert reports "playing")                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                  |
| —            | **Weekly streaks.** After a real fortnight, read Stats' two streak lines and the Songs flame: is "6 weeks" beside the flame's days clear at a glance, and is the calendar-week rule (a Sunday and the Monday after are a 2-week streak in Monday weeks; one practice day keeps a week) what a weekly streak should mean, or should a week ask for more days. Set "Week starts on" to Sunday on Settings and read Stats again: the streak lines, the map's top row and "Best calendar week" should all have moved together                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                       |
| 22           | **Practice outside the app.** Add a real Drumeo session on the phone and read Stats and the Songs flame. With the keyboard up: is "Or type a time" in view above it and clear of the tab bar, and does the keyboard's "done" save?                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                              |
| 23           | **Free practice.** At the kit and on a pad: does the click sit in time at 40 and 220 BPM, and is it loud enough over a kit; does the beat number change with the click you hear or lag it (only Chromium was measured); is the loop's seam heard, once every 480 clicks; a change of meter or BPM mid-click carries on with no gap. In 6/8 and 7/8 the BPM is eighth-note clicks a minute: is that what you expect? Laptop: Play, another window for ten minutes, come back: one session has all of it; close the lid mid-click for ten minutes, open it and press Pause: the session has what was heard before the lid closed and none of the ten minutes (23 QA issue 1, shown only with a moved clock so far); the same with the click left going after opening: one session, without the sleep. iPhone: lock the phone mid-click (the click should stop, and its time: with the guard, whatever was locked away is left out even if the player never says it stopped); take a call or let another app take the sound mid-click, then press the tempo's steps and Tap for a while with nothing sounding: none of that time is in the session (23 Test round 2, shown only with suspended audio in Chromium); Safari and an installed PWA were not run. Left untouched it pauses after an hour and says so. A real background tab for ten minutes must lose nothing to the same guard (timers throttled, the synth still reporting: only emulated so far). In Safari on the phone, not installed: the page fits the window with nothing behind the tab bar. Tap, hit four times with a stick hand, never pauses. A sound changed mid-click cuts its bar short, and on a loop's practice screen goes back to the loop's first bar with the pass cut short not counted (the engine's, older than this unit): heard as a hiccup? A phone on its side with a long sound name chosen in Settings: the volume and "Metronome sounds" sit side by side and the slider takes a drag (23 QA round 2, issue 1). A small phone in Safari at the jam space: lose the connection mid-click and see whether Pause is still in reach (issue 2). At 5% volume in headphones: is that a click anyone would practise to. With the phone's text size turned up: the meter's six choices and the lines at the top are all inside the screen (23 Review; in a phone on its side the pause's line can still wrap, Accepted 23.5). A phone that refuses to start the sound: the beat's number stays empty and nothing is recorded (it stood on "1" before 23 Review) |
| —            | Song volume, by ear at the kit with a YouTube video playing beside the app: at 50% the tab sits under the video and at 100% it is as loud as before; the metronome is exactly as loud at both, and the count-in's clicks too; moving the slider mid-play makes no click, gap or restart; a muted track stays silent as the slider moves. Phone: the two small sliders (speaker for the metronome, note for the song) can be told apart and grabbed                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                              |

## Accepted

Real, known, and not worth fixing now, written down so nobody raises them again (AGENTS.md, Stage workflow: nothing is carried a third time). Each has why it was accepted and what would make it worth another look. Ids and evidence are in `docs/loose-ends.md` (Unit 20 triage, 2026-11-28). An item that is fixed, or stops being true, is deleted from here.

**Data and sync**

- **13.02** `useUpdateSong`'s `onSuccess` merges the whole server row (08 Copilot review). Unreachable: song edits are online only, one locked form per song, and the row it merges has no `last_played_at`, the one song column written from a queue. Revisit if song edits are ever queued; then do as `useUpdateLoop` does.
- **13.04** A device whose clock is more than a day ahead has every session refused (23514), on replay from the outbox too, which then drops it (09 Build). It needs a clock wrong by more than a day. Revisit if a real session is ever lost this way; the client would then take its time from the server.
- **13.07a** Song files kept on the device have no size cap or eviction (11 Build). A tab is tens of kilobytes and the store asks for `navigator.storage.persist()`. Revisit at hundreds of songs, or if the app ever keeps bigger files.
- **13.07b** A stored file alphaTab can't read stays stored (11 Build). Files are parsed before upload and never change, so it needs a corrupted IndexedDB row. Revisit if a song ever fails to open from the device's copy.
- **13.07c** A replayed loop edit, one whose answer was lost, can overwrite a newer change made on another device (11 Build). Last write wins, as the Risks table says, and it needs two devices and a lost answer. Revisit if a saved speed is ever seen to go back.
- **13.15** A reload about a second after an upload, with every read failing, can show "No songs yet" from the cache written before the upload (13 QA issue 3). Seen once; it needs a reload inside the second before the cache is saved, with reads failing. Revisit if it is seen again; the fix is "Couldn't refresh" over cached data.
- **13.22** Two tabs share one outbox: a tab opened while another has a loop edit queued replays that entry too, and the older value can land last (bug hunt D2). It needs two tabs and an edit queued offline, and the fix is entries claimed across tabs with Web Locks, a unit of its own. Revisit if the app is really used in two tabs at once.
- **13.25** A loop deleted on another device: a speed change on it here fails as "deleted" and the loop leaves the list (the practice screen says "Loop not found", the Tab page's sheet drops it with no message), and its open edit form says so only after a refetch (08 Build, 08 QA). It needs two devices. Revisit if it confuses anyone practising on two.
- **21.1** A whole-song session queued by the Unit 21 build and replayed by a page of an older build (it reads every `session` entry as a loop's) is sent with no loop and refused (23502), and its entry is dropped (21 Review). Updates wait for "Reload to update" and an older page replays only at its own start, so it needs a rollback past Unit 21 with a whole song's session still queued. The same holds for a free practice session (Unit 23), a third kind of record under the same `session` entries, looked at again as this line asked (23 Build): a page of a build before Unit 23 (Units 21 and 22's included) would send it to `practice_sessions` as a loop's, with no loop, and drop it on the refusal (23502, checked against `main`'s `logSession` in 23 Review and pinned in `tests/db/free-sessions.test.ts`), and the same guard holds, so it needs a rollback past Unit 23 with a free session still queued. Revisit before any rollback past Unit 21 or 23, or if a new kind of entry is ever added to an existing outbox kind again.

**Slow connections** (from Unit 20, batch 1; evidence in `docs/units/20-loose-ends.md`, Batch 1)

- **20.1a** Two waits have no cap: "Loading the loop…" for a loop the cached list lacks, and any first load with nothing cached. On a connection that drops requests they end in about 3 s; on one that hangs without dropping, they last as long as the browser takes to give up, three times over. The device holds nothing to go by, and "Loop not found" after 2 s for a loop another device has just saved would be wrong. Revisit if a screen is seen stuck on "Loading…" at the kit; the fix is a timeout on each read (an `AbortSignal`), a change to every read.
- **20.1b** `?source=` on a connection that works but takes over 2 s to read the links, with nothing cached, lands on the tab; the recording then appears in the switch, one tap away, and doesn't open by itself. The cap that keeps a hung connection from holding up the tab can't tell slow from hung. Revisit if it happens at the kit; a longer wait for sources alone is one constant.
- **20.1c** A loop opened from the cached list after the 2 s wait plays the cached speed while the list may hold one another device has saved since, and the next speed change here is saved over it. Last write wins, as the Risks table says; it needs two devices and a read that hangs. The refetched speed also counts as "moved" for "Mark finished?", as any refetch's does. Revisit if a saved speed is ever seen to go back.
- **20.1d** Two reads made outside a query lost postgrest-js's retries with the rest: the upload's duplicate check (`findSongByHash`) and `createLoop`'s read back after "already saved". One lost request fails the upload (nothing stored) or the save (the form keeps what was typed), under a button that can be pressed again; tests pin both. Revisit if uploads on flaky Wi-Fi often fail at the check; then ask for `.retry(true)` there as `findSavedSong` does.

**Queued writes** (from Unit 20, batch 2; evidence in `docs/units/20-loose-ends.md`, Batch 2)

- **20.2a** A queued write asks for the session, and supabase-js then asks again by itself as it builds the request. A write can still go out as `anon`, and be dropped on its 42501, only if the access token's last second ends between those two reads, a few milliseconds apart, with the refresh failing: inside the 90 s before expiry auth-js still hands out the stored token after a failed refresh, so only the real expiry counts. Closing it means signing each queued write with the token in hand, a change to every queued write's API function. Revisit if a 42501 on a loop edit or a session log is ever seen for a signed-in user, or if supabase-js stops handing out a still-valid token after a failed refresh.
- **20.2b** Reads are not held back: with no session in hand (the refresh failed for the connection) a query goes out as `anon` and is refused (401 with 42501; `anon` has no grants, so it is a refusal, never an empty list). A list already on show keeps its rows, as after any failed refetch; a first load says it couldn't load, with "Try again", which works once the refresh has got through. Nothing is lost. Revisit with batch 6 (13.01), which decides what a refused read does, or if that message is seen at the kit.
- **20.2c** A held-back write on a hidden page isn't tried again until the page is shown: TanStack Query waits for focus between retries, as it does for a dropped request. After the connection is back it can take up to a minute more, plus the back-off (30 s at most): auth-js answers from its last failed refresh for 60 s. The entry is in the outbox meanwhile, so the next start sends it, and the value stays on show. Revisit if practice is seen arriving minutes late on a second device.
- **20.2d** An outbox row whose delete failed stays, so that page counts it as unsent and Sign out stays off there until the next start, which sends the write once more (harmless: every queued write is safe twice) and deletes the row. It was so before this batch; a delete IndexedDB refuses needs a broken or closing database. Revisit if Sign out is ever seen stuck with nothing on its way.

**Sign-in and sign-out** (from Unit 20, batch 6; evidence in `docs/units/20-loose-ends.md`, Batch 6)

- **20.6a** A queued write whose token is refused, refreshed, and refused again with the new token fails for good and its outbox row goes: nothing the app can see says the session is over, so nobody is signed out and nothing keeps the write. The user is told (the write's failure says to sign in again). It needs the API and the auth server to disagree about a token the auth server has just issued: a signing key part-way through a rotation, or the two servers' clocks apart. Revisit if a hosted key rotation ever loses a save; keeping the row then means leaving a failed write in the outbox for the next page to send.
- **20.6b** On a browser that refuses site storage, a session the server has ended is never signed out of by force: the screen stays on "Your sign-in has run out" with "Try again", and the user's own Sign out is the way on (auth-js keeps the session in memory there, and the app reads "no session stored" as signed out already). Such a browser signs out at every reload anyway and has no outbox to lose. Revisit if the app is ever used in a browser with storage blocked; the fix asks auth-js, not storage, whether there is a session.
- **20.6c** An unsent write kept across a sign-out can be weeks old when its user next signs in on that device, and a replayed loop speed or status then overwrites a newer one saved elsewhere. 13.07c with a longer wait: last write wins, and it needs two devices. Revisit with 13.07c.
- **20.6d** A write already on the wire, or still retrying in this page's memory, when "Sign out and lose them" is pressed can still land: the request was sent before the sign-out, or the same user signs in again on that page before its next try. It lands as its own user's, never another's. The user was told it would be lost and it wasn't; nothing is lost that wasn't named. Revisit if "lost" must mean it never arrives; that takes cancelling requests in flight.
- **20.6e** Another user's unsent writes stay on the device, unread, until their owner signs in there again: they are never sent under anyone else's token, never counted or shown, and never dropped (only "Sign out and lose them" deletes, and only its own user's). They are small rows (a loop's id, a speed, a time). D2 as written said to drop them when another user signs in; that would be a silent delete. Shane can overrule it (Unit 20, D2). Revisit on a device really shared by several people.
- **20.6f** After a forced sign-out the sign-in page keeps the first user's way back (`?next=`), so a second user who signs in on it lands on "Song not found" for the first user's song, with "Go to Songs". Nothing of the first user's is shown, sent or changed. It needs a shared device and a forced sign-out. Revisit with 20.6e.
- **20.6g** "You were signed out. Anything not yet saved is kept…" is said only by the page that forced the sign-out, and only until it is reloaded: a reload of the sign-in page, a tab that heard the sign-out from another tab, and a sign-out auth-js makes by itself (a refresh refused once the stored token had expired, at start or on its timer) show the bare sign-in page, as every forced sign-out did before. The practice is kept all the same. Revisit if a bare sign-in page mid-practice is ever taken for a crash; the reason would then be kept in session storage and set for every sign-out the user didn't press.
- **20.6h** "Sign out anyway" is off while offline, like Sign out itself, though a local sign-out needs no connection: a user signed out with no connection can't sign in again until it is back, and the note says so. One line to allow. Shane can overrule it (Unit 20, D2).
- **20.6i** Each queued write refused in one burst asks for a refresh of its own (reads share one). auth-js answers them from one request while a refresh is out and remembers a failed one for a minute, so the server is asked once when it refuses; when it succeeds, each write refreshes the new token again in turn. A few extra requests at a moment that is rare. Revisit if the auth server's rate limit is ever met from one device.
- **20.6j** A song file's download from Storage that is refused for its token isn't recovered: Storage's errors carry no PostgREST code, so no refresh is asked and the file's error stays until something reads it again. Files are read from the device after the first open, and the same dead token is met by a read or a write within seconds, which does recover or sign out. Revisit if a song is ever seen to fail to open with "sign-in has run out" while the lists load.
- **20.6l** After ten seconds of a refresh that is neither answered nor failed, a failed first load shows its alert again, and "Try again" there reads with the same token and joins the same refresh: it says something is wrong and does nothing more until the refresh is answered, when the screen reads again by itself. A refresh that hangs for the page's whole life holds recovery on that page until a reload; the user's own Sign out works throughout. It needs a connection that carries the API's refusals and hangs the auth server. Revisit if it is ever seen; the fix gives the app's refresh a timeout of its own.
- **20.6m** For about 10 ms after "Sign out anyway" is pressed, before the outbox has been read, the question's list says "Your latest practice or changes" (20 batch 6 QA issue 9). Not visible; a screen reader could catch it, and a confirm pressed inside that moment deletes every unsent write of the user's, which is what that line names. Revisit if the Human check with VoiceOver hears it.
- **20.6n** A write queued after the question's list was last drawn is not deleted by "Sign out and lose them" (it was not named), so it stays on the device and is sent at the user's next sign-in there: a newer speed of a loop whose "new speed" was listed as lost can arrive later. So can the session of a loop still playing in another tab, or under the sidebar's own Sign out, which is kept the same way. Kept is the right side to err on. Revisit if a user expects "Sign out and lose them" to leave nothing at all.

**Playback and the score**

- **13.09a** The bar cursor and loop highlight are drawn with `color-mix()`, which Safari before 16.2 drops, leaving both invisible there (12 Review). iOS 16.2 is four years old. Revisit if anyone reports no cursor.
- **13.09b** Under "reduce motion" the beat cursor still glides (12 Review). Kept on purpose: the glide is how it keeps time (AGENTS.md, Visual design). Revisit if Shane would rather it sat on each beat's notes (`player.enableAnimatedBeatCursor: false`).
- **13.11** A bar with a tempo change part-way through shows its starting tempo for the whole bar (06 Build). By design (`barStartTempos`), and no fixture or real export has had one. Revisit when a real file has one.
- **13.12** If "before every repeat" can't count in for a bar (a tempo or meter of 0 or less), the service plays on and a session would be logged at every pass of 30 seconds or more (09 Build). Every bar a song has gets both; that alphaTab can never import such a bar isn't proven. Revisit if a loop's History ever shows a row per pass.
- **13.13** A loop that starts on a repeat's last bar and runs past it plays the bar before it too (bars 4 to 5 of `repeats.gp` play 4, 3, 4, 5) (08 Test bug 1, 08 QA issue 3). Pinned by `tests/unit/loop-fixtures.test.ts`, and by ear it is in the "Loop seam" row of Open human checks. Revisit only if it sounds wrong there.
- **13.24** A "playing" from alphaTab for a play the service called off, arriving after the next count-in's downbeat, is taken as the new play's, and its "paused" then reads as a pause (bug hunt P1). It needs a worker more than a bar late. Revisit if playback is ever seen to pause by itself after a count-in.
- **13.27b** After a rotation or a resize across 768 px the picked bars or the paused loop can be outside the score box (08 QA fix round 1, N5). alphaTab's own re-layout brought it back every time QA tried, but for one press inside about 150 ms, and the practice screen draws the loop's bars alone. Revisit if it is seen at the kit after batch 3's rotation fix (13.29).
- **13.33a** On the Tab page a count-in leaves its bar where it is when the bar is already on show, and alphaTab slides it to the start of the box on the downbeat, up to 453 px on a tablet (08 QA fix round 1, N2). Tab page only: the practice screen draws the loop's bars alone. It is in the "Count-in on screen" row of Open human checks; revisit if the slide gets in the way there.
- **13.33b** On the Tab page in page layout, a loop in the last lines of the song sits under the count-in number (08 QA fix round 1, N3). Tab page only; whether the number covers the bars on the practice screen is in the same row. Revisit if that check says it does.
- **SV.1** A file with two percussion tracks has both on the drum channel (alphaTab puts every percussion track on channel 9), and alphaTab's track mute is a channel mute, so muting the second one (track mixer, Drums only) mutes the drum track too, the last mute sent deciding (song volume Review; older than the slider, from Unit 07's mixer). Found on 2027-01-01 to be common: 20 of 64 Songsterr exports have two or more percussion tracks (`percussion-first.gp` is the fixture), so this is due a fix: keep one mute per channel as `applyTrackVolumes` keeps one level.

**The score stays put** (from Unit 20, batch 3; evidence in `docs/units/20-loose-ends.md`, Batch 3. 20.3a and 20.3b are D11's built option, and go if Shane picks another)

- **20.3a** At the top of a play screen (the Tab page, a loop's practice screen, a recording with its tab) the app's offline banner arrives above the window: the window is scrolled by the banner's height to keep the score still. On a phone none of its 106 px is in the window, on a tablet 4 px, on a laptop 16 px, so on a phone paused there nothing on screen says the connection has gone; the same for "A new version of the app is ready" (20 batch 3 Build, QA issue 2). Before, the bars being read jumped by up to 227 px each time a jam space's Wi-Fi came or went. A screen reader hears the banner, each screen says its own offline things where they matter ("Practice saved on this device", "Saved on this device"), and a phone or tablet already playing from the top does show it. Revisit if the airplane-mode check says it is missed: the next step is one word, "Offline", in the sticky bar (D11).
- **20.3b** Once the banner has been shown on a play screen its empty box stays at the top of the page (122 px on a phone, 82 on a tablet, 64 on a laptop) until a screen without a score is opened or the window's width changes (20 batch 3 QA issue 3). It is what makes the banner's going move nothing, and it is only seen by scrolling to the very top afterwards. Revisit with D11.
- **20.3c** After making a loop and playing it on a phone, a Pause leaves blank room under the score, down to the sheet's header (370 px; 255 on a tablet, 143 on a laptop), and the page can be scrolled into it until the next fold, sheet or banner change (20 batch 3 QA issue 4). It is the room that keeps the score still when the sheet's own room goes (20.4a), and where the sheet reopens with the whole score above it. Revisit if it looks broken at the kit: the room could go when the user first scrolls up.
- **20.3d** On a 390 px phone the tab opens with bar 1 and what leads in to it (the track's name, the clef) filling the score box, and bar 2 a sliver at the right edge, where 60 px of it used to show (13.26's own trade; 20 batch 3 Build). A tap on the sliver still lands on bar 2, and Play scrolls on at bar 2. A first bar too wide to show whole beside its lead-in (over 311 px in that box) opens as before 13.26, at its own left edge with the clef scrolled away: its notes win over the clef (Copilot review on #49). In the "Tab page on phone and tablet" row of Open human checks.
- **20.3e** A tablet and a laptop still open the tab with the score's own title scrolled out of the box (104 px and 22 px), and on a laptop it depends on whether the box was wholly in the window when the player became ready (20 batch 3 Build, QA issue 10). 13.26 is fixed sideways only: keeping the title on show pushed bar 1 out of a short box (a phone on its side, the loop sheet open). The page's heading says the song. Revisit if Shane wants the title seen.
- **20.3f** A change of the offline banner in the one frame after a Pause that cut Play's scroll short lets that scroll's last step land: the score moves one frame's step (53 px at a laptop's speed), once (20 batch 3 Test, bug 1; pinned in `useStaysOnScreen.test.tsx`). It needs Play with the score part off screen, a Pause inside the 100 to 300 ms that scroll runs, and the connection changing within 16 ms of it. Revisit if `useStaysOnScreen` is opened again for another reason: carry the next-frame settle over a change that isn't a fold.
- **20.3g** The connection changing while Play is still bringing the score on screen ends that scroll where it had got to, the score part way on (20 batch 3 Test, bug 2; pinned in the same file). It needs the Wi-Fi to change in the third of a second after Play, and one scroll by hand puts it right. Revisit with 20.3f: `scoreCovered`'s second bring in `useJamMode` could answer a banner change while playing too.
- **20.3h** A scroll of the user's own in the one frame after a Pause is put back, once, and one made between a turn of the device and the score's redraw for it (100 to 300 ms) can be too (20 batch 3 Build, Test). Measured with a wheel turned steadily through a Pause: no step back was seen. Revisit if a scroll is ever felt to stick at a Pause.
- **20.3i** A 320 px phone turned on its side during a count-in: the 144 px number has 104 px between the folded strip and the sheet's header, so it is drawn over the sticky bars (it reads), and the first turn leaves the score box's top 2 px behind them where later turns leave it under them (20 batch 3 QA issue 5). The smallest phones only, and right once playing. Revisit if a phone that small is ever used at the kit.
- **20.3j** A toolbar sliding away on a browser that resizes the layout viewport for it, while room is held at the page's end, moves the score down by at most the toolbar's height, once (20 batch 3 Build, Test; pinned). Chrome and Safari keep the layout viewport still for their toolbars. Revisit if the score is seen to drop as a toolbar hides.
- **20.3k** C while paused moves the score by 62 px on a phone and a tablet and 34 px on a laptop: the "When to count in" choice comes into the controls bar above the score at 1 bar and leaves at Off (20 batch 3 QA issue 6; older than the batch). Making up for it would move the control out from under a finger that had just pressed it. Revisit if a pedal is mapped to C: the choice's row could then keep its room.
- **20.3l** Back to start while paused leaves the score box on the bar it was at: the status says "Bar 1 of 16" and bar 1 is off the box until Play, which puts it right at once (20 batch 3 QA issue 7; older than the batch, `PlayerService.stop()` never called `showBar`). Revisit with the next change to `stop()`: a `showBar(1)` there, as AGENTS.md asks of anything that moves a paused player from outside the score.
- **20.3m** On the Tab page "Practice logged" (and a session that is waiting or couldn't be saved) sticks just above the loop sheet's header when its own line under the score would be behind it, and then lies over the score's lower edge: about 12 px of a tablet's score box and 14 px of a phone's where it arrives at the top of the page, and at most its own height (two or three lines with a long loop name on a phone) plus the header's while the score's end is itself behind the header; with the score's end below the window it is below the window too (20 batch 3 Review, from QA issue 1; the rise follows the notice's height since the Copilot review on #49). The alternative was a line of room kept above every score. Revisit if the notice is ever in the way of a bar being read.
- **20.3n** A tap on what leads in to bar 1 (the track's name, the clef, the time signature: the left 47 px of a phone's box at open) does nothing (20 batch 3 QA issue 8). Bar 1 itself is 278 px wide beside it. Revisit if taps there are seen to be meant for bar 1.

**The Tab page's loop sheet** (13.34a, 13.35b, 13.38a, 13.38b, 20.4b and 20.4d go away if D1 is ever answered "make the sheet a list"; 20.4c and 20.4e are about the loop form, which that answer keeps)

- **13.34a** "Mark finished?" sits in the playing loop's item, inside the sheet that "Play loop" closes on a phone, so the prompt for a loop opened already at full speed is behind the closed sheet (09 Build). Tab page only: the practice screen, where a loop is now practised, shows it under the score. Revisit if loops are still mostly finished from the Tab page.
- **13.34c** A loop's History opens inline and makes a long item longer (09 Build). It shows ten rows, then "Show all", and is a row per day since batch 5, with one line under its total saying how a day's speed is chosen (D10). Revisit if it is still long.
- **13.35b** The sheet lists every loop of the song in one column with no grouping or paging (09 QA issue 6). A song with 30 loops was walked in 16 QA. Revisit at a song with far more.
- **13.38a** On a phone with the sheet open and nothing playing, about 112 px of the score shows (08 QA issue 6). Only while a loop is being made or chosen. Revisit if picking bars under the sheet is too cramped at the kit (the "Making a loop" row of Open human checks).
- **13.38b** A phone on its side with the sheet open leaves a 284 x 234 px score (08 QA). Same case, same reason, same check.
- **20.4b** In the reopened sheet "Exit loop" is below the list's edge on a phone and a laptop: the playing loop's item is 412 px tall (542 with "Mark finished?") in a list of 360 to 380, so the sheet shows it from its top, with the speed all in view, and "Exit loop" (and, with the prompt, "Restart loop", the status button and "More") one scroll down (20 batch 4 QA issue 2). The card visibly runs on past the edge, and the speed is what the sheet is reopened for. Revisit if leaving a loop from the Tab page is fumbled at the kit; then put "Exit loop" on the row with "Restart loop", or let the sheet be taller.
- **20.4c** Correcting a typed bar number flashes the score to another bar and back: 12 to 13 by Backspace and "3" shows bar 12, bar 1, bar 13, each keystroke that makes a range scrolling at once (20 batch 4 QA issue 5). The eyes are on the field, on a phone the keyboard is over half the screen, and the last move is right. The cure is a short wait before scrolling, a timer in the form with its own cancel paths. Revisit if it is noticed with a phone's keyboard up (the "Making a loop" row of Open human checks).
- **20.4d** Keyboard, a long list of loops: the first Tab from the reopened sheet's header goes to "New loop" at the top of the list, and the browser scrolls the list back there from the playing loop; the loop's speed is then many Tabs away (20 batch 4 QA issue 6). It is the browser bringing the focused control on show, which it must: stopping the scroll would leave focus on a button out of sight, and sending that Tab to the playing loop would change the sheet's Tab order. "Loop speed" in the controls bar opens the sheet with focus on the loop's speed. Revisit if anyone works a song with a dozen loops from the keyboard on the Tab page; then the header's next stop while a loop plays is that loop's item.
- **20.4e** With the loop form open, Play with a count-in leaves the sheet open, so below 1024 px the number is behind it (what 13.32 was, for this case only). On purpose: taps on the score pick the form's bars for as long as it is open, and a sheet closed over the form hid that mode (20 batch 4 QA issue 3); a covered number is the lesser fault, and the clicks are heard. The same holds for a form cancelled or saved while it counts in: the sheet stays until the next start. Revisit if hearing a passage before saving it, with a count-in, is common on the Tab page; the practice screen's "Show whole song" form plays the picked bars and has no sheet.
- **20.4f** "Play loop" for a saved loop that runs past the end of the loaded score is drawn enabled, and a press does nothing and says nothing (20 batch 4, Copilot review: `playLoop` refuses such a loop, and since that round the press no longer closes the sheet or moves focus either; the button's gate is still `canPlay` alone). Nobody found a way to reach it: the song's stored bar count, which the loop form and the database check a loop against, and the score loaded from the same file would have to disagree. Revisit if a loop is ever seen that the score lacks (a file replaced under a song, if that is ever built); then the button takes the action's own precondition and says why it is off.

**A loop's History** (from Unit 20, batch 5; evidence in `docs/units/20-loose-ends.md`, Batch 5)

- **20.5a** A History row is a run of text, not columns: the day and the time vary in width, so the speeds don't line up under one another at any size, the speed is in the same muted ink as the rest, and in the phone's loop sheet (332 px, where the BPM shows) rows that begin "N days ago" take two lines and the others one (20 batch 5 QA issue 2; `b5-390x844-sheet-history.png`, `b5-1440x900-overview-history.png`). Nothing is cut off or wrong, and the fix is a redesign of the row (a grid of day, time, speed, passes, the speed in `ink`), which wants real rows to judge it by. Revisit when Shane has read a week of his own rows on the phone (Open human checks, "History by day") and says the speeds can't be read down the list.
- **20.5b** A session dated on a later day than the device's today is counted in History's "Today" row and on its own later day by the Stats page: for that loop History says "1 day" while its Stats row says "2 days" and its chart has a point on tomorrow, until tomorrow comes (20 batch 5 Test; `sessions.test.ts` pins the difference). It needs a device clock that was ahead when the session was logged (the server allows a day) or was put back since; time zones alone can't do it. Folding the day in Stats too means giving `dailySpeeds` the time and passing it through `loopProgress` and its callers, for a case nobody has seen. Revisit if a real History and its chart are ever seen to disagree; then Stats folds a day after today into today, as `historyDays` does.
- **20.5c** The rule for a day's speed is written twice, in `historyDays` (`practice/sessions.ts`) and in the Stats chart's `dailySpeeds` (`stats/loopProgress.ts`), held together by a test that runs both over one table. Not shared on purpose: History also keeps the exact ratio played (for a typed BPM) and folds a day after today into today, and `dailySpeeds` does neither. Revisit if the rule changes (a third place needing it, or D10 answered with the day's top speed); then one function gives both.
- **20.5d** A day's speed in History, and on the Stats chart, is worked out from each session's one logged speed, so it is an estimate: 31 s at 80% then 30 s at 100%, a pause, then 32 s at 100% shows the day as 80%, though 100% was played for 62 s (the first session is logged whole at 80%, the speed most of it was played at, and the day then has 61 s at 80% against 32 s at 100%; Copilot's note on batch 5's merged PR). Exact time per speed would need a migration that stores it per session. Revisit if Shane's own rows read wrong.

**Focus and small jumps** (from Unit 20, batch 8; evidence in `docs/units/20-loose-ends.md`, Batch 8)

- **20.8a** On the practice screen, a "Mark finished" from the prompt that the server refuses brings the prompt back with its message, and focus stays on Play, where it went when the prompt left (from `<body>` it stays on `<body>`; 20 batch 8 Build, QA issue 6). Play is a control, and where a drummer wants focus; the message is an alert, so a screen reader says it. Revisit if someone using a screen reader has to hunt for the prompt after hearing it; the fix is the list's hand-over (`useLoopStatusRefusals`' `onRefused`) to the prompt's "Mark finished".
- **20.8b** On the song's page "Dismiss" is two Tab stops after the loop's "More", with the round Practise link between: the message sits under the loop's line (20 batch 8 QA issue 5). In the loop sheet it is the next stop. Leaving the page puts the message away without it. Revisit if the row is ever laid out again.
- **20.8c** The song's page draws its loop list a second time about a quarter of a second after arriving from the Tab page, so a "More" focused or a menu opened inside that time loses focus to `<body>` or closes (20 batch 8 QA issue 3). Not reachable with a pointer at human speed, not this batch's code, and not checked against `main`; from the Songs list or a reload the list is drawn once. Revisit if a keyboard user ever loses their place there, starting from why the list's items are replaced and not updated.
- **20.8d** A brand-new, empty library loads with the compact Upload and opens the big drop box once the read says there are no songs: one move of the button (38 px right, 22 px down, twice as wide), once, in the first half second of the first visit (13.37b's side effect; 20 batch 8 QA). The other way round moved it for every returning user at every cold start, and a later visit of a still-empty library opens on the big box from the saved cache. Revisit if a first run is ever seen to miss the button.

**Recordings**

- **14.4a** `?source=` naming a recording that a list read in the last 30 seconds lacks is settled as Tab without a read since the page opened (14 Review). It needs a link saved on another device and the address typed here inside that half minute. Revisit if links to a source are ever shared between devices by the app itself.
- **14.4c** A link out opened by a middle click or "Open in new tab" runs no click handler, so no `last_played_at` is written, and offline it opens a tab that can't load (14 Review). It costs a place in the "recently practised" order and nothing else. Revisit if that order starts to matter more (Unit 15 logs time played instead).
- **14.7** A look-alike of YouTube or Spotify in another script (a Cyrillic letter, or its punycode host) is saved as a plain link named by its punycode host, not refused (14 Test bug 1). It is never played, embedded or called YouTube (`songLinks.test.ts` pins that), and the user pastes their own links. Revisit if links ever come from someone else.
- **14.8a** On the overview's cold load, a second row of buttons or Other links push "New loop" and the loops down when the links arrive (14 Build, QA fix round 1). The usual cases (no link, a YouTube Original and Drumless) move nothing. Revisit if songs with Other links become common.
- **14.8b** A failed save of the recordings form that was left is said on return, but what was typed went with the form (14 Build, QA fix round 1). The form is two pasted links. Revisit if the form grows.
- **14.8d** QA's "Paste" button per link field wasn't built (14 QA issue 10). The field takes a paste in one tap. Revisit if pasting on a phone at the kit turns out fiddly.
- **20.7b** A frame holding the browser's error page is kept offline, with "The video may run out." under it, when its `load` was heard while the device still said online and its player is still `loading` (the player's script was already on the page, the frame's document failed, then the device reported offline) (20 batch 7 Build). It needs the connection to fail for one request and not the next, in the second before the device knows; another source chosen, or the page opened again, clears it. Revisit if an error page is ever seen in the video's box.
- **20.7c** With the typed-time form open, the line-up's message cell isn't drawn, so offline under a kept video nothing says the video may run out until the form is left; its Save is locked and what was typed is kept (20 batch 7 Build; `SongPage.test.tsx` pins it). The form is open for the seconds it takes to type a time. Revisit if the line-up's form grows or stays open longer.
- **20.7d** Nothing is said at the moment a kept video's buffer runs out: the standing note said it might, YouTube shows its own spinner, and the mark stands on the last bar until the video moves (20 batch 7 Build). A polite announcement needs the player to tell "buffering" from "paused", which `RecordingState` doesn't carry. Revisit if the Wi-Fi check at the kit (Open human checks, "Recordings") finds the stop confusing.
- **20.7e** A browser that blocks `youtube.com/iframe_api` but not the embed plays the video with an `unavailable` player, and that frame is still taken away offline and made again from the top on reconnect, as before batch 7 (20 batch 7 Build, decision 2; D8's one choice Shane can overrule). Keeping it would also keep a frame holding an error page whose script failed with it, and lose Unit 19's "ask again on reconnect". There the tab can't follow the video anyway. Revisit if Shane uses a browser or blocker that does this.
- **20.7f** The same video saved on two songs is one frame element when the screen goes straight from one song to the other (the frame is keyed by its address), so it plays on across the change, as since Unit 14, and offline it is still "loaded" and kept for the second song, which no test covers (20 batch 7 Build, Test). It is the same video, really loaded. Revisit if a frame is ever keyed by song as well.
- **20.7g** Whatever error YouTube's player reports (`onError`, any code) makes the app's player `unavailable`, and offline such a frame is not kept. So if YouTube reports an error when a kept video's buffer runs out, the video gives way to "The video needs a connection." at that point and starts from the top on reconnect: what happened at the drop before batch 7, now only once there is nothing left to play, and with a new frame and player that work (a kept frame's player would stay `unavailable` for good). Whether YouTube reports one there is not known (20 batch 7 Review; the "Recordings" row of Open human checks asks). Revisit if the check shows the video taken away while it could still have resumed by itself.

**Stats**

- **17.3c** The chart's label boxes are estimated from a width per character (`approxTextWidth`), not measured (17 Build, QA fix round 1). `stats.spec.ts` measures the real boxes with the app's font. Revisit if the font changes.
- **17.5c** A capped "Other" bar looks equal to the top song's (17 QA after fix round 1). `barShare` caps it at the scale on purpose (17 QA issue 9), and its minutes are written beside it. Revisit if "Other" is often the biggest row.
- **17.5d** On a 320 px phone the bar and line charts' text is 9.3 px; it is 10.5 px on a 360 px phone and 11 px on a 375 px one (measured in 20 batch 9 Review: the charts scale with the page's column, the window less its two 16 px gutters). The practice-days map's text never goes under 10 px: the map keeps its size and scrolls in its own box instead, at every window under 384 px and at 1024 px, opening on its newest week since batch 9 (17.5e). 320 px is narrower than any phone the app is laid out for. Revisit if a phone that narrow is ever used, or if 10.5 px turns out too small on a 360 px one.
- **20.9a** A practice-days map that only starts to overflow after it was drawn stays on its oldest week: a phone narrower than 384 px turned from landscape (where the map fits) to portrait on the Stats page, with the map's newest end off the box's right edge (by 63 px at 320 px, 23 px at 360 px, 8 px at 375 px) until the reader scrolls it or the page is opened again (20 batch 9 Test bug 1; `stats.spec.ts`, "a 320 px phone turned from landscape to portrait…" pins it). The box is scrolled to its end on mount and when the map gains a week, never on a resize. A fix follows the box's size (a `ResizeObserver` that keeps a box at its end there, and leaves one the reader has scrolled back alone), which is more than the case is worth. Revisit if Shane turns his phone on the Stats page and misses today, or if the map gets wide enough to scroll on a 390 px phone.
- **20.9b** "Last practised today" beside a loop (the Tab page's loop panel, the song overview) and "Today" in a loop's History are worked out when the screen is drawn, so one left open past midnight says them a day late until something draws it again (20 batch 9 Review). The Stats page and the Songs header's streak follow the day (`useToday`); these don't, since each is redrawn by nearly everything done on its screen (a tap, a player event, a refetch on coming back to the tab) and none shows a number that would be wrong. Revisit if one of them is found stale at the kit: `useToday()` in the component is the fix.
- **20.10a** `npm run db:sweep` can leave an orphan for a later run, and never the other way round (20 batch 10 Build and Review). It reads the bucket and `songs` page by page while both can change: a file a page skipped (one removed meanwhile moved the pages along) isn't listed this time; a songs row a page skipped makes its file look like an orphan, and the read of `songs` just before each batch of 50 goes keeps it. Between that read and the batch's removal a row could still appear, which only the day's age covers (an upload whose insert is still on its way is seconds old, not a day). A `--user` list long enough to overflow the request's URL stops the run at its first read; pass fewer users. It doesn't look for the reverse, a songs row whose file is gone (that song says it can't load). A project on a custom domain is named by its whole host, which is then what `--yes-delete-on` takes. Unscoped `--delete` has never run anywhere: the tests run it scoped to their own users on the shared local stack, and against a fake server. Revisit if a run ever lists a file that has its row.

**Practice outside the app** (from Unit 22 Review; evidence in `docs/units/22-outside-practice.md`, Review)

- **22.1** In the "Add practice" form, "In the app that day" and "Added that day" come and go with the day chosen, so "How long", the typed time, the note and Save move by 28 px a line (22 QA after fix round 1, issue 1). They move in the render of the tap that chose the day, never under the control tapped, as the date field does when "Another day" is chosen; a line that came from a refetch alone (another device adding to that day while the form is open) is the only late move. Holding both rows on every day would leave an empty line or two under most days. Revisit if a tap is seen to land on the wrong length after a change of day.
- **22.2** A delete of an entry whose question has gone (the page left while it was out) and that then fails says nothing: the entry is still listed under "Added by you" with its Delete, which is the failure's own evidence and its retry. An add in the same case is said by the page (`AddPracticeOutcome`, 22 Review) because a missing entry says nothing by itself. Both are said only while TanStack keeps the failed write, five minutes after its form has gone. Revisit if a delete is ever believed done that wasn't.

**Free practice** (from Unit 23 Review; evidence in `docs/units/23-free-practice.md`, both QA rounds and Review. The questions these touch are in Unit 23's "Asked of Shane")

- **23.1** Offline in a window with no height to spare, the app's banner pushes the Free practice page's controls down when the connection drops: by 82 px in a phone on its side (844 x 390), 94 px in a phone's browser (390 x 664), 109 px at 360 x 640, 122 px at 375 x 553 and 142 px at 320 x 568. On the two smallest, Play is then behind the tab bar until the page is scrolled, and in a phone on its side "Practice saved on this device…" is cut by the window's foot (23 QA round 2, issue 2; pinned in `free-practice-layout.spec.ts`). 390 x 844, a tablet and a laptop hold, which is what the unit's acceptance names; the click keeps going and nothing is lost. The fix is a one-line banner on the pages that fill the window, a change to a shared component that Shane was asked about. Revisit with his answer, or if the "small phone at the jam space" check finds Pause out of reach.
- **23.2** In a window smaller than the unit names (375 x 553, 320 x 568) the Free practice page scrolls, so someone scrolled down to "Metronome sounds" has the rows at the page's top out of sight when the click pauses itself after its hour (23 QA round 2, issue 8), and a refused session's card lies 6 px over the top of the beat display's box, clear of its marks. The click stopping is seen and heard, Play reads "Play", and a screen reader is told. Revisit if a phone that small is used at the kit.
- **23.3** While the metronome's sounds are still loading, Play is drawn off with no words saying why (a song's screens say so in their status line), and on a device's first visit a settings read that never answers holds the page on "Loading the metronome…", though it could play on the defaults (23 QA round 1, issue 5; the second is 20.1a on this page). The sounds are precached with the app, so the first lasts under a second after the first visit; a read that fails, not hangs, gives way to the defaults in about 3 s. Revisit if Play is seen off for seconds at the kit; the line would go in today's row.
- **23.4** In a phone on its side, with "Metronome sounds" open, the volume's slider is 48 px wide: a 5% step is about 2 px of travel (23 QA round 1, issue 11; pinned at "still 44 px"). Closed it is 107 px, and the arrow keys step it at any width. Revisit if the volume is often set with the sounds open.
- **23.5** In a phone on its side with the reader's text at 125% and an hour or more of free practice already today, "Paused after an hour. Press Play." still wraps: it shares a row with today's line there (514 px for 544 px of words), and its second line lies over a session that could not be sent, if there is one (what is left of 23 Test round 2's bug 3 after the words were shortened; pinned). Upright, and at the usual text size, every line fits its row. Revisit if the short window's rows are laid out again.
- **23.6** Seconds counted on trust around a loss of sound: up to five after the last report of samples played, and up to five more for the first press after the sound is taken (alphaTab's output flushes one late report then); a click that stutters with gaps under five seconds counts whole; a clock put forward by under five seconds counts those seconds (23 Test round 2, 23 QA round 2). None can be repeated without real sound in between, and none can make a session by itself. It is the price of never dropping real practice on a slow phone (measured: the longest silence with the click really going was 0.3 s at a sixth of the speed, 3.2 s at a twentieth). Revisit with Shane's answer on the five seconds, or after an alphaTab upgrade (`free-practice.spec.ts`, "the click's reports of sound leave the tolerance room…").
- **23.7** A press made after the idle hour is up, before the page's timer has run (a laptop woken past the hour, the click sounding again), does not pause the click at once: it plays on, uncounted, until the next check, at most a minute, and then pauses itself with its line (23 Review). The time is counted less, never more. Pausing at that press would turn a press on Pause into a pause and a start. Revisit if a click is seen to stop by itself a moment after a press.
- **23.8** Free practice was only ever run in Chromium. If Safari or a slow phone ever went five seconds between two reports of samples played while the click really sounded, that practice would go uncounted (23 fix round, "Not verified"). It errs on the side of less. In the "Free practice" row of Open human checks; revisit if a real session there comes out short.
- **23.9** A free session that is waiting to be sent (offline, "Practice saved on this device…") is not in "Today: … of free practice", nor is it where the page opens after a reload, until it has reached the server: both are worked out from the sessions read, as a loop's History is (23 QA, the offline walk; 23 Review). The page's own line says the practice is kept, and it is counted the moment it lands. To see it: offline, play ten minutes at 90, close the app, open it offline again. Revisit if Shane practises offline for whole sittings; the fix reads the outbox's sessions beside the list.
- **23.10** Loops, the tab's whole song and recordings count by the clock, so time with the device asleep is recorded as practice: five seconds of play, the lid closed for half an hour, then Pause, logs about 1,805 s (on `main` since Units 09 and 21; found by 23 QA, which measured it with a moved clock). Free practice has a guard (a stretch counts only while the player keeps reporting sound); these three don't. Shane, 2026-12-07: "a nice to have". It needs a laptop closed mid-play and opened again later; on a phone, locking it hides the page, which already ends a loop's or the tab's session (Unit 20, D3). Revisit if a session is ever seen with time in it that wasn't played, or when the tracker is next opened for another reason: the guard is free practice's proof of sound (`needsProof`) for loops and the tab, and "no more than the video's own clock moved" for a recording.

## Risks and mitigations

| Risk                                                               | Mitigation                                                             |
| ------------------------------------------------------------------ | ---------------------------------------------------------------------- |
| iOS Safari Web Audio quirks (unlock, backgrounding, ringer switch) | Real-device spike in 01; tap-to-start; ringer hint in UI               |
| Thin default drum soundfont, or a large better one                 | Pick in 01; service worker caches it                                   |
| alphaTab loop seam artifacts                                       | Listen in 01; report upstream if drums are affected                    |
| Count-in drift                                                     | AudioContext scheduling; pure scheduler tests; human check             |
| Songsterr export variation                                         | Test real exports locally in 04; null drum track handled               |
| Agent drift from earlier patterns                                  | `AGENTS.md`, handoff notes, Review of each PR and its release order    |
| Two devices edit one loop offline                                  | Last write wins on `updated_at`; sessions append-only                  |
| Copyrighted tabs committed                                         | Synthetic fixtures in git; real exports gitignored                     |
| Repeats in a file (a bar plays more than once)                     | Repeat fixture (`repeats.gp`, 08); ranges and current bar tested on it |
| Count-in needs alphaTab's private AudioContext                     | Decide in 07; pin the alphaTab version if the private field is used    |
| Open issues lost between units                                     | Carried forward lists per unit, kept by Review                         |
| Hosted auth differs from the local stack                           | Settings listed in Hosted setup; a real sign-in on a preview URL       |

## Post-MVP backlog

**From Shane at the kit (Nov 28, 2026), to be designed with `/design` before it becomes a unit:**

- Organising a song's loops. A song with seven loops (Cowboys From Hell: "Pre-chorus" inside "prechorus with verse lead up", "Guitar Solo first 4", "second 4" and "Full") is already a long flat list in practice order, and "gets out of control sort of quick". Undesigned; first thoughts were song order by bar, loops that sit inside another loop shown under it, and loops at 100% folded away

**From the product audit (Dec 6, 2026), each to be designed with `/design` before it becomes a unit.** Where the app as built disagrees with the principles in `docs/product.md`; the evidence, and the bet each one tests, are in `docs/product-evidence.md` (Where the product and the principles disagree). In the order they are worth doing:

- Carry on. The Songs page offers the last thing practised at its tempo, so sound is two taps from opening the app, not three, and beside it one or two parts left alone for a week (today that list is only on Stats). A suggestion, never a gate (audit 1 and 2; bet 5)
- A song's row and ring say what is true of a song with no loops: when it was last played through and for how long, in place of "No loops yet" (audit 3)
- Flag a spot while playing through the tab, by button, key or pedal, in one press; today playback carries on while a loop is made, but it takes the sheet, two taps on bars and a name. Flags wait on the song's overview to be made into loops in a tap. Unit 15's markers do this for a recording only (audit 4; bet 6)
- Where a loop started, on its own practice screen: "60% three weeks ago" beside the distance left to full speed (audit 5; bet 4)
- The two badges that count passes go, or count something worth showing plain (audit 6)
- The Tab page stops playing loops and only makes them, leaving one screen that practises a loop. A proposal only: Unit 20's D1 stands as built (keep the loop sheet and fix its faults), the other answer is sized L there, and nothing sized L is designed or built until Shane says so (audit 8)

- A click that drops out in Free practice (two bars on, two bars silent) lets the drummer hear whether they kept time. Shane chooses every tempo change (2026-12-31).
- More Free practice tools: a lesson link or video on a practice, and repeating work/rest intervals. Drills and rudiments are Unit 33. The single step timer and practice routines moved to Units 27–30.
- Drills as steps in a practice routine: a step on a drill beside songs, loops and the metronome (Unit 33 left it out)
- ~~Stats: speed over time, weekly practice time, streaks~~ (shipped in Units 16 and 17)
- Setlists built on jam mode
- Full track mixer: volumes, and saving per song (per-track mute and Mute all shipped in Unit 16)
- Remember jam speed per song
- Notes per loop
- Custom shortcut and pedal mapping
- MIDI import (quantize drum MIDI into an alphaTab score), only if GP exports turn out to be a hassle
- E-kit input over Web MIDI to score timing (desktop and Android only)
