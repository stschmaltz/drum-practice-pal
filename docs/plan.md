# Drum Practice App: Project Plan

Source doc: https://claude.ai/artifact/SAx3ua9hELu16AjJQcbPbo (Nov 22, 2026). This file is the in-repo copy agents read.

[Practice roadmap for Units 24–32](#running-the-practice-roadmap)

## Vision and MVP scope

A tab-first drum practice tool: upload a Songsterr Guitar Pro export once, then jump straight into saved loops at your saved speed, on phone, tablet or laptop. The app holds no original audio; playback is the file's synth tracks plus a metronome, and a YouTube recording can play beside the tab.

What the app does today is in the README; what it is for is in `docs/product.md`.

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

The following tables are owned by `user_id` with row-level security (`song_sessions` from Unit 21, `outside_practice` from Unit 22, `free_sessions` from Unit 23, `free_practices` from Unit 24, `song_lists` and `song_list_items` from After 23; `song_links` from Unit 14 is described in its unit). Files live in Storage at `gp-files/{user_id}/{song_id}.gp`.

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

- `routines` holds the owner, client-generated ID, display name, revision and timestamps. `routine_steps` holds an ordered list with stable step IDs, one position per routine, target kind, optional minute budget, cue, label and optional suggested settings. A step can be one of the app's drills (`drill`, its key in the catalogue). A starting BPM is a suggestion for a click or a drill only. A repeated target is a separate step.
- Use owner-qualified foreign keys to the routine and any saved target. Validate that a loop or recording belongs to the selected song. Removing a routine may cascade only to its steps. Removing a reference leaves a repairable step. No cascade into practice history. Enforce ownership, least-privilege grants, constrained kinds and bounds on the server as well as the client.
- `routine_days` (Unit 37b) holds the local days a saved routine was practised on: user, routine and day are its key, so a day is there once whatever logged it. Written once at least 30 seconds of a logged session were played in a run of that routine. A save of the routine keeps its days and a delete takes them.
- The active position lives on the device. A routine describes intent. It has no duration in Stats, completion record or session table. Portable plans in 30 contain no private IDs.

**song_lists** and **song_list_items** (After 23: songs grouped under a name the drummer chooses)

| Field                             | Type | Notes                                                                                 |
| --------------------------------- | ---- | ------------------------------------------------------------------------------------- |
| song_lists: id, user_id           | uuid | PK made by the client; FK auth.users                                                  |
| name                              | text | 1 to 60 characters, trimmed; unique per user, case ignored                            |
| song_list_items: list_id, song_id | uuid | PK together, each with `user_id`, so neither can be another user's; cascade from both |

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
4. **Review** (Standard and Full; by hand at Small): reviews the full branch diff at PR-reviewer level (ignored errors, pagination, partial failures, test teardown), fixes what it confirms and tidies as it goes.

If QA finds a blocker or a major, a Build agent fixes it from QA's notes and QA checks those issues again before Review.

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
| 33  | Shuffle                                     | 19, 21     |
| 34  | Recordings for many songs at once           | 14         |
| 35  | Real backing tracks                         | 25, 33     |
| 36  | Drills and rudiments                        | 23         |

### Shipped

Units 00 to 14, 16, 17 and 19 to 23 are built, with the changes after 13, 20 and 21 (practice feedback, song volume, weekly streaks). What they were asked to do, and what was decided, is in their notes in `docs/units/` and in this file's git history before January 2027. The rules that still bind are in `docs/agents/`. The `song_links` table, which the Data model leaves to its unit, is defined in `supabase/migrations/20261130000000_song_links.sql`.

Choices built as defaults that Shane can still overrule:

- **The Tab page (`/songs/:id/play`) still plays loops** in a sheet over the score (D1). Making it only a list is a large change, and nothing that size starts until he says so
- **Notation stays at its size** (D6) and **the video is not put beside the score on a phone on its side** (D7) until he has looked at both at the kit
- **A hidden page ends a loop's or the tab's session** (D3); a recording's time goes on while the video plays. **Short stretches on several loops don't add up** (D5)
- **A day in a loop's History shows the speed most of it was played at** (D10), not its top speed
- **On a play screen the offline banner arrives above the window**, so the score doesn't move (D11)
- **A count-in before a repeat leaves the loop sheet open** (D9), and "Sign out anyway" is off while offline (D2)
- **The video's mark is per bar**, a tap on a bar seeks the video, and Follow is on by default
- **Weeks:** one practice day keeps a week's streak. The account's week starts on Monday or Sunday
- **Practice outside the app** can't name a song, can't be added offline and has no daily cap
- **Free practice:** a BPM in 6/8 is eighth-note clicks; Pause goes back to beat one; sounds changed there aren't saved to the account; two tabs each count their own time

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

### 23 Free practice

Shipped. Kept here because Units 24 and 25 build on it.

**What it does for a drummer, and what it can't.** Any phone has a metronome. This one is worth having because the time counts (a warm-up holds the streak and shows in Stats, so the unglamorous practice is rewarded like a song is), it is where the last sitting left it, and it is the base the next two units build on (a name for what is being worked on, a band to play over). It can't hear the playing: it records that the click ran, not how well it was played to, and nothing on screen claims more. The backlog proposes a click that drops out so the player can check their own time.

**Not in this unit, and why**

- Naming what is being worked on: Unit 24. Backing grooves: Unit 25
- A click that drops out (backlog) and a timer (Unit 27)
- A subdivision of its own (triplets for one exercise, sixteenths for another): the account's metronome voice is used, as on songs. Revisit if changing it for a rudiment is seen to spoil it for songs
- Deleting a free session: sessions are never deleted by a client; the idle stop is what keeps a forgotten click from being recorded

**Carried forward**

None left.

### After 23: a songs list that holds 66 songs

Shane, 2027-01-01, with 66 songs in the app: "since we have so many songs now, we need some structure to organize this. Also fix the titles, they shouldn't be things like - standard tuning. This list needs some way to manage it a bit better." Notes, and the proposal for lists the drummer names: `docs/units/songs-list.md`.

**Goal:** the songs being worked on are at the top, any other song is found in one look, and a song is called by its name.

**What it does for a drummer, and what it can't.** Practice starts: the few songs under way aren't lost among sixty that aren't. It can't know why a song is there (the band's set, one for next year): only the drummer can say that, which is what the proposal is about.

**Scope** (nothing stored, no migration)

- "Recently practised", the default, is two sections: "Started" (practised, a recording opened, or a loop made; the latest first) and "Not started yet" (by artist, then title). One kind only, and there are no headings
- Two more orders. "Artist" has a heading an artist, whose rows don't repeat it; "Title" is one list. Both alphabetical, without a leading The, A or An, "Song 2" before "Song 10", songs with no artist last
- A row says nothing about loops for a song with none (it said "No loops yet" on 64 rows of 66)
- Search takes a keyboard's hyphen and apostrophe for a tab file's typographic ones ("blink-182")
- As a file is uploaded, the tab's own notes are taken out of its title (`songTitle.ts`): tunings, versions of the transcription, "Album Version", "Studio", the artist's name, trademark signs, a title all in capitals. What makes a different recording stays ("(Live)", "(Acoustic)", "Part 2"). A title the drummer types is never touched

**Acceptance:** with a long library the started songs lead and the rest go by artist; each order shows every song once; an edit form open in a row keeps what was typed when the order or the search changes; a song given another artist moves there once saved, with focus on it; each title shape above uploads as the song's name.

**Decided by the agent:** sections from practice, not a status to set; "Not started yet" by artist, not newest first ("Recently added" still has that); two transcriptions of one song upload with the same name, since the notes that told them apart are what is taken out.

**Human check:** pick a song not yet started, on the phone at the kit: is it found faster by the sections, by Artist, or by typing?

### After 23: several files at once

Shane, 2026-12-31: "I want you to go and collect every guitar pro file… attach these songs to my profile", of a 68-song playlist. The files come from his own Songsterr account, which he exports himself; what the app can do is take them all in one go. Branch `multi-upload`; notes in `docs/units/multi-upload.md`.

**Goal:** a folder of Guitar Pro files is in the library after one pick or one drop, not one round per song.

**For whom and when:** job 1 in `docs/product.md` (play the song now), a step before it: someone with a set list or a playlist to learn, once, at a laptop with the exports in a folder; and a new user's first evening, with more than one tab to hand.

**What it does for a drummer, and what it can't.** Practice starts: every song on the list is two taps away the next time they sit down, where 67 more rounds of pick, wait and pick is a reason to upload three and stop. It fetches nothing: the app has no way to a tab but a file the drummer gives it, and it can't tell a good tab from a bad one. It adds no practice by itself.

**Scope**

- The picker takes several files, and a drop any number. One file is as it was: the same words, steps and outcomes
- They go up one after another, in the order given: "Uploading 3 of 67", the file's name and step, a thin bar, and one Cancel. Cancel stops the current file while its insert hasn't started, and starts none of the rest; what is in stays in
- More can be picked or dropped while some go up: they join the end of the run, and the total grows. No file goes without a word: picked or dropped while the run is stopping (Cancel, no connection), or dropped with no connection at all, it is listed as not uploaded with the reason, and "Try again" covers it
- One file's failure (not a Guitar Pro file, too big, already in the library, one the device can't read any more, a lost connection) stops no other. What would fail all the rest stops the run: going offline, a sign-in that has run out, a sign-out, or three files in a row that the server didn't take. The rest are said as not uploaded, never tried one by one
- One report at the end: "64 added, 2 already in your library, 1 couldn't be added", a line per file that wasn't added with its name and why (five, then "Show all"), "Try again" for the ones another try could help, on the same files, and Dismiss. Songs with no drum track are named together, once
- A batch picked after another has ended goes on in the same report while that one still lists files not added; they stay until Dismiss, "Try again" covers them, and one picked again is listed only as it ended last
- Songs join the list as they land; nothing above them moves while the run goes
- Leaving Songs stops nothing: the run carries on, and its progress or its report is there on the way back. Closing or reloading the app stops it, and the page says so
- A folder in a drop is refused by name ("Open it and pick the files inside"), and a .zip with "Unzip it and pick the files inside"

**Acceptance:** every fixture, a copy of one and several files that are no tab, picked together, leave one song and one stored file per fixture and one report that names each file not added with its reason, at every size; Cancel mid-run keeps what is in and leaves no stray file; files picked or dropped mid-run go up after the rest, in the same report; offline mid-run tries nothing more, and "Try again" finishes the job without picking again; Sign out waits from the first file to the last; the list is read again once.

**Not in this, and why**

- Getting tabs from Songsterr or anywhere else: the files are the user's to export, from their own account
- Reading a dropped folder: the picker and a select-all do the same, and a folder brings files that are no tab
- A run that survives closing the app: the files would have to be kept on the device first. Picking them all again is safe, since the ones already in are duplicates
- Uploading in parallel: each file is parsed on the page's thread, and a phone would stall
- Songs from a link, in bulk or not: Unit 18

**Decided by the agent**

- Three failures in a row stop the run even while the device says it is online
- A run carries on when Songs is left, and a report with files not added waits until it is dismissed
- "Try again" covers the files a Cancel or a stop left, not only the ones that failed
- A second batch joins the run under way rather than waiting for its own (from QA)
- A report with files not added isn't replaced by the next pick: the counts run on over both batches, as they do when the second joins mid-run (from Review)
- A file the device can't read any more isn't in "Try again": it has to be picked again, and its line says so

**Asked of Shane** (asked on 2026-12-31, not built)

- _Should the Songs list have an A to Z order?_ With some 70 songs it sorts by "Recently practised" and "Recently added", and a folder picked in order comes out reversed; search is the only quick way to a song. Recommendation: a "Title" order, as a small change of its own

**Carried forward**

None yet.

### After 23: song lists

Shane, 2027-01-01, of grouping by band or genre: "I don't want to build something too rigid though so let's be clever about what it would look like." Shown the design and its smaller options, he chose "Build the lists". Notes: `docs/units/songs-list.md`. Size Full (two tables).

**Goal:** songs can be grouped under any name the drummer likes ("Band set", "Want to learn", "Funk"), one tap from the songs.

**What it does for a drummer, and what it can't.** Practice is deliberate: "what's for the band this week" is a tap, not a search of sixty songs. The app can't fill a list or know when one is out of date.

**Scope**

- A list is a name and some songs. A song is in any number of lists, or none. No genre field, no folders, nothing asked at upload
- On Songs, under the heading: All, each list by name, "New list". A tap shows only that list's songs, in the same sections, orders and search (`?list=`). With no lists there is only "New list"
- "New list", and "Edit list" in the chosen list's More menu, open an editor in place of the songs: the name (three to tap for a new one), a search, and a tick box on every song by artist, with one on the artist for all of theirs on show. Save stays in the window. Only Save saves: Enter in a field leaves it
- A song's More menu has "Lists" once there is a list, to tick it in and out
- "Delete list" asks first, and keeps the songs
- Online only, every change; choosing a list works offline
- **Data:** `song_lists` and `song_list_items` (Data model), additive. They are read apart from the songs, so the Songs list still shows when that read fails

**Walk-throughs** (from Songs): a first list of three songs: New list (1), "Band set" (2), three ticks, Save (6). A song for tonight's rehearsal: Band set (1), the song (2). Never makes one: one quiet button.

**Acceptance:** a list made on one device is on another; it holds each song once; a save pressed again after a lost or half-done answer makes one list, whole; what another device changed while the editor was open is kept; deleting a list leaves its songs, and deleting a song takes it out of its lists; no user can read, fill or change another's.

**Decided by the agent:** alphabetical, not in an order to drag; a list's name once per user, case ignored; after Save, the list is on show; no songs are needed to save one. Uploading while a list is on show doesn't add the song to it, though the proposal said so: open PR 70 rewrites the upload, and the two would collide.

**Bet** (`docs/product-evidence.md`, bet 18): that someone with sixty songs keeps two or three lists up.

**Human check:** in a month, which lists are there, and has any changed since the day it was made?

**Carried forward**

- From this build: a song uploaded while a list is on show lands in the library only. To reach it: choose a list, upload a file; it isn't in the list. Once PR 70 has merged, its upload run can add each song to the list on show

### Running the practice roadmap

**The product goal.** Learn a cover accurately, hold a part when the band calls something unfamiliar and give a repeating riff somewhere to go. A drummer should be able to work on all three in a sitting, put down the sticks and know where to pick up. Only the player decides when a cover is ready. Jobs 8 and 9 in [product.md](product.md) and the 2026-12-31 entries in [product-evidence.md](product-evidence.md) explain why. The designs below are proposals to test at the kit.

**Planning a practice feature.** State the decision Shane needs to make and the work the feature saves him at the kit. Change the repertoire, time available or structure of practice. Write one observable check for each case. Keep an ordinary song and a plain click easy to start. See [the product test](product.md#general-purpose-built-for-shanes-needs) and [the review of all nine units](units/practice-flow.md#whole-stack-review).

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

- Real backing tracks: Unit 35 plays them from YouTube (Shane, 2027-01-01). The written grooves stay for what a video can't do: any tempo, a click locked to the band, a part to read, and no connection. No more are written until Shane has heard these eight; the ones that don't earn their place go
- User-made grooves, chord charts or a change of key
- Human-played drum parts from the Groove MIDI Dataset: in the backlog with what was found on 2027-01-01. That alphaTab doesn't import MIDI rules out nothing, since a script could convert the files once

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

### 33 Shuffle

Shane (2027-01-01): "I want a 'shuffle practice' that will let me play the youtube versions of songs. I used to practice from spotify and just shuffle a playlist, so i'm trying to simulate this type of practice. I'm also wondering if youtube links is wrong and if I should be doing some sort of mp3 thing?" Units 24 to 32 are the open January stack, so this is 33.

**Goal:** two taps from Songs, his own songs play one after another in a random order, as the real recordings, and the time counts under each song.

**For whom and when** (jobs 1 and 5): someone with a dozen songs or more, sitting down to play rather than to work on one thing; a warm-up, the end of a sitting, a day with no plan. Any song with a recording is in it, learned or not.

**What it does for a drummer, and what it can't.** Practice starts (nothing to choose) and is fun (the real songs, and not knowing what is next). It also brings round songs that would not have been picked, which is how a repertoire is kept. Over Spotify's shuffle it adds the record, and the song's tab and loops two taps away when one falls apart. It is not deliberate practice: nothing here slows a hard part down, and the app can't tell playing along from listening.

**YouTube, Spotify or audio files** (checked 2027-01-01 on the services' own pages unless marked)

| Source                                | For a shuffle                                                                                                                                                                                             | Against                                                                                                                                                                                                                                                                                                                                                                 |
| ------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **YouTube (chosen)**                  | Nearly every song is there, free, as a pasted link. The links, the player and the time under each song exist already (Units 14, 19, 21). The player API loads and plays the next video in the same player | The video has to stay on show (YouTube's policies forbid playing from a player that isn't displayed), so no locked phone. Adverts. Some owners refuse embedding (codes 101 and 150). Nothing offline. Loudness differs from video to video                                                                                                                              |
| **Audio files (MP3), a later source** | Works offline, no adverts, any speed, an exact seam for a loop on a recording. The better source at the kit for anyone who owns the files                                                                 | The drummer has to have them: Spotify gives no files, and YouTube's policies forbid storing copies of its videos. It would need an upload, storage (the free plan is 1 GB and 50 MB a file; a song is some 5 to 10 MB, from memory) and a third player. Playing on with an iPhone locked is not a given in an installed web app: reports are mixed, and it is unchecked |
| **Spotify**                           | Where the playlist already is                                                                                                                                                                             | Playing it inside the app needs Premium, and an app in development mode is held to five users. It can't be slowed. Shuffling in Spotify itself and "Add practice" (Unit 22) is the way to count it today                                                                                                                                                                |

So YouTube isn't wrong; it is the one that works for every song today. The queue knows only `RecordingPlayer`, so an audio file can join it later with no change here.

**Scope**

- **"Shuffle" on the Songs page,** one button above the list, once the library has a song. Not in the nav. Off with its `OfflineNote` when offline
- **The Shuffle screen (`/shuffle`),** one window at the kit: the video (the largest thing on it, never under 200 by 200 px), the song's title and artist, "Play / Pause", "Next song", and "Up next: …". Songs stays current in the nav
  - It opens with the first song loaded. The first Play is a tap on the video, as everywhere (YouTube's rule); every song after it starts by itself
  - **The order is random and plain:** every song with a YouTube Original once, no repeats until all have played, then "That's all 14 songs" with "Shuffle again". Made when the screen opens, and kept in memory for the visit
  - "Original / Drumless" is a switch on the screen only when some song has a Drumless on YouTube; Drumless plays the songs that have one. In the URL, `?source=drumless`
  - Space is play / pause; the right arrow and Page Down (a pedal) are the next song. Page Up does nothing: YouTube's own bar goes back in a song
  - **"Played"** under the controls: the songs so far, latest first, each a link to its overview, so the one that fell apart can be worked on. Coming back finds the same queue at the same song, paused (a new frame needs its tap)
  - "Not in the shuffle: 41 songs with no YouTube recording" opens the list, each a link to where its recording is added. Unit 34 makes that quick
- **One frame for the whole visit.** A new frame per song, as the play screen does, would lose the tap the browser wants before sound. `RecordingPlayer` gains `load(videoId, startSeconds)` over `loadVideoById`, says which video its state is about, and says `ended` apart from paused. `allow` gains `autoplay` on this screen's frame only
- **When the next song can't start:**
  - The browser refused it (`onAutoplayBlocked`, or not playing a few seconds after the load): "Tap the video to carry on", and nothing else changes
  - Its owner refuses embedding, or it is gone: on to the next, and the line under the video says "“Title” can't play here" with "Open in YouTube". It counts as no time. When none will play, it stops and says so
  - The connection went: it waits on that song and never runs through the queue refusing each one
  - The page is hidden when a song ends: the next waits until the page is on show (YouTube's rule)
- **An hour with no press** and the next song doesn't start: "Still playing? Next song". The song sounding is never cut off, and the hour is logged whole (principle 1, and Shane on the idle stop, 2026-12-07)
- **Recorded as it is today:** each song's time goes to `song_sessions` under its source, by the Unit 21 tracker unchanged, with its 30 seconds (a pause past that ends a session, so one song can be several rows); a song skipped sooner logs nothing. Each song that starts sets `last_played_at`. No new table, no migration
- The links are read for every song at once (`fetchAllPages`, a key under `songLinkKeys` that a save or a delete of a link also invalidates), through `usableLinks`

**To prove first, before the screen is built:** on a real iPhone and the iPad, a tap on the first video and then `loadVideoById` from its "ended": does the second start with sound? The API's reference says a browser may block it. If it does, the shuffle costs a tap a song, and the plan comes back to Shane before more is built. Also what the player reports while an advert runs, before a song and in the middle of one: no advert may count as practice, and that it doesn't is assumed today, not proved.

**Walk-throughs** (from the app open on Songs)

- _Twenty songs with recordings:_ Shuffle (1), Play on the video (2). Nothing more until "Next song" or the end
- _A song he can't play yet comes up:_ play through it badly, or "Next song" (1). Afterwards its name under "Played", then its loop
- _Day one, one song with no link:_ Shuffle (1) says no song has a YouTube recording yet, and lists the song with the way to add one
- _One song with a link:_ it plays, then the screen says that was the only one. Nothing hides the button for having too few
- _A link that is Spotify's:_ the song is under "Not in the shuffle", which says it needs a YouTube link
- _Offline at the jam space:_ Shuffle is off and says why. This is the case audio files would answer

**Acceptance:**

- From Songs, sound in two taps, and the songs after it start with no tap where the browser allows it
- Every song with a YouTube recording of the chosen source plays once before any plays twice
- Every session is under the song and source that sounded, by the rules the tracker has now: a pause or a change of song ends and logs one that has reached 30 seconds, so a song paused halfway may be two rows, and Stats adds them up. A skip, a refused video, a wait and an advert before the song add no time, and no second of one song is counted under the next
- A refused video is passed over and named; a dropped connection passes over nothing
- With no press for an hour the next song doesn't start
- Nothing is asked of YouTube until `/shuffle` is opened

**Test focus:** the queue as a pure module (no repeats, one song, none, every one refused, a link deleted mid-visit); the change of song in the tracker (a late "playing" from the video before, buffering, StrictMode); the idle hour. **QA focus:** try to log practice that didn't happen: songs left running, a locked phone, quick presses of "Next song". **Human check:** at the kit, twenty minutes of it on the iPad and the phone. Do the gaps and adverts spoil it? Is the jump in loudness a nuisance? Is a song he can't play a pleasure or a pain?

**Trade-offs.** Random, over the songs left alone longest: the drummer's plan (2) over the unfinished first (7), because the surprise is what he asked for. No tab under the video: calm at the kit (5), and a Spotify playlist never had one; the song's play screen does. A page of its own, against "a zone grows": a frame that outlives each song can't live on a song's screen.

**Not in this unit, and why**

- Picking which songs are in it, or saved playlists: setup before sound. A link on the song is the choice, and "Next song" is the way round one. See the open question
- Loops, tab synth or clicks in the mix: routines (Units 27 to 29) are the planned sitting, this is the unplanned one
- Evening out the loudness: YouTube gives the app no audio to measure

**Decided by the agent** (overrule any): the button on Songs rather than in the nav; plain random; all songs with a recording, learned or not; one pass and then a stop; the hour; Page Up doing nothing.

**Open question for Shane**

- _All songs with a recording, or only some?_ The Spotify playlist was picked by hand. Default: all of them. If songs not yet learned get in the way, a switch "Only songs I've started" (the Songs list's "Started" section) is the next step. If the named lists proposed in `docs/units/songs-list.md` are built, "shuffle this list" is the hand-picked playlist, with nothing more to make here

**What it bets on:** bet 17 in `docs/product-evidence.md` (12 to 16 are Units 24–32's).

**Size:** Standard. **When:** the proof on the iPhone comes first.

**Carried forward**

None yet.

### 34 Recordings for many songs at once

**Goal:** a library with few recordings becomes one worth shuffling in a sitting on the sofa. Today a first link is three taps and a paste on each song's own page.

- **"Add recordings",** a screen of its own, reached by a quiet link above the Songs list while a song has no YouTube Original, and from the Shuffle screen's "Not in the shuffle" list once Unit 33 is built: every song with no YouTube Original, most recently practised first, each with "Find on YouTube" (a search for its artist and title, in a new tab) and one field. A paste that is a YouTube link saves itself and the row says what was saved, with Undo; anything else is refused in the copy the form has now
- Online only. It saves through the song's own link save, and a song that has gained an Original on another device meanwhile is never overwritten
- **Not in it:** finding the video without the drummer (YouTube's search needs an API key kept on a server, which the app doesn't have, and a wrong live version or cover is worse than none); reading a whole YouTube playlist, whose videos would need matching to songs

It needs only Unit 14's links, so it can come before Unit 33 or after it. Planned after; if Shane says most of his songs have no link, it goes first. Detail it with `/design` then.

**Carried forward**

None yet.

### 35 Real backing tracks

Shane (2027-01-01), of the grooves written for Unit 25: "we should pull famous practice loops online, why are we inventing them?", and: "youtube has some great drumless backing tracks too". Planned in outline; detail it with `/design`.

**Goal:** on the Free practice page, play over real drumless tracks by real players, a few taps from Songs, and have the time count.

**What was found** (2027-01-01; licences read on the sources' own pages). "Online" splits in two: what the app may link to, and what it may ship.

- **YouTube drumless tracks: link, never copy.** They play in YouTube's player, as a song's recording does. YouTube's policies forbid storing copies, so they need a connection, and the metronome can't lock to them
- **Famous breaks ("Funky Drummer", the Purdie shuffle): link, and the drummer's own tab.** No openly licensed set was found, and the recordings belong to someone. It works today with nothing built: upload the song's Guitar Pro file, loop the break, add the Original. The app ships no transcription of its own
- **Wikiloops:** private, non-commercial use under its own licence, and what isn't explicitly allowed isn't allowed. Not bundled

**Scope, in outline**

- **"Backing" gains "From YouTube"** beside the written grooves: a short starter list by style (funk, blues, rock, jazz, reggae and so on, with the tempo where the title gives it), then the drummer's own, added by pasting a link. The starters are addresses in code, so a dead one is a one-line change
- Every starter is checked to play embedded, and Shane picks which stay: agents can't hear
- **Each track says whether it has a click, in the list, before it is pressed.** A click the drummer didn't want is the commonest complaint under these videos, and the app can't take it out. One whose click isn't known says nothing until someone has listened
- An advert can come in the middle of a track, and the app can't stop it
- Choosing one puts the video where the drum part would be, never under 200 by 200 px. The click stops, and its tempo and meter leave the page while the video is the backing, because they would act on nothing
- Its time counts as free practice, from the video's own playing and under the track's name, with no BPM claimed. `free_sessions` takes a BPM on every row today, so how that is stored is the unit's main design question, and it must stay additive
- Offline: the YouTube list is off with its note, and the written grooves and the click play

**The starter list** (Shane took the revised 20, 2027-01-01). Each was found by search and played in an embedded player, muted, in Chromium on a laptop. Tempos are from titles and descriptions. Nobody has listened to them for this list, so his ear at the kit still decides which stay. "Not stated" means no click is mentioned in the title, the description or the comments read, not that there is none.

| Style             | Track                                                                     | BPM | Click                | From the comments                                                              |
| ----------------- | ------------------------------------------------------------------------- | --- | -------------------- | ------------------------------------------------------------------------------ |
| Funk              | [Funky Soul Disco](https://www.youtube.com/watch?v=lZ6txfHQqfk)           | 110 | Not stated           | Song structure on screen, and a drum solo section. Played daily by several     |
| Funk              | [Funk 4/4](https://www.youtube.com/watch?v=4yI-rT5JtAc)                   | 100 | Click                | Asked for without the click                                                    |
| Neo soul          | [Hip-Hop Neo Soul](https://www.youtube.com/watch?v=sFrBTtbHrqA)           | 85  | Not stated           | Much loved; one finds it hard not to rush                                      |
| Neo soul          | [Neo Soul with Funky](https://www.youtube.com/watch?v=9Cz3RwAOBJQ)        | 100 | Percussion, no click | Two dislike the claps                                                          |
| Rock              | [Rock + Neo Soul](https://www.youtube.com/watch?v=t0Wq1ehgNHk)            | 92  | Not stated           | Called one of the best by several; one finds the lead guitar too much          |
| Rock              | [Alt Rock](https://www.youtube.com/watch?v=pKX8w3PMddM)                   | 137 | Click                | Click read from "without click track" being sold apart. Played again and again |
| Blues             | [Chicago Blues](https://www.youtube.com/watch?v=pOUjjdTR7rY)              | 100 | Not stated           | No comments to go on                                                           |
| Blues             | [Blues/Rock Shuffle](https://www.youtube.com/watch?v=eVYX-4wd48U)         | 120 | Not stated           | Good, short comments                                                           |
| Blues             | [Slow Blues in 6/8](https://www.youtube.com/watch?v=YglAxcL5mZ4)          | 74  | Not stated           | Has a guitar solo. No comments to go on                                        |
| Half-time shuffle | [Half-time Shuffle](https://www.youtube.com/watch?v=PBJGPbACQEs)          | 82  | Not stated           | No comments to go on                                                           |
| Half-time shuffle | [Half-time Shuffle, A and B](https://www.youtube.com/watch?v=bJquN1-8Uds) | 120 | Click                | Click known only from a comment that calls it awful                            |
| Jazz              | [Swing in F](https://www.youtube.com/watch?v=LpTYcnG5WYE)                 | 120 | Click                | Liked for brushes; asked for without the click                                 |
| Jazz              | [Uptempo swing blues](https://www.youtube.com/watch?v=9U9OTvYq9o8)        | 200 | Click                | Has trading. Loved, but at least seven of 44 comments object to the click      |
| Jazz              | [Take Five](https://www.youtube.com/watch?v=N9Rco_jdTDE)                  | 145 | Click                | 5/4. One comment, good                                                         |
| Reggae            | [Reggae](https://www.youtube.com/watch?v=03Ao1NUmyiw)                     | 85  | Not stated           | Four comments, good                                                            |
| Reggae            | [Bob Marley style](https://www.youtube.com/watch?v=LhiCm0p9ge8)           | 120 | Not stated           | Three comments, good                                                           |
| Bossa nova        | [Latin Jazz / Bossa Nova](https://www.youtube.com/watch?v=is8RPHitgqU)    | 120 | Not stated           | Seven comments, no complaint about the sound                                   |
| Bossa nova        | [Bossa Nova Jazz](https://www.youtube.com/watch?v=Lva7zMxpIIo)            | 120 | Click                | Two comments, good                                                             |
| Metal             | [Groove Metal](https://www.youtube.com/watch?v=9kAZLH5KyvQ)               | 92  | Not stated           | Syncopated sixteenths                                                          |
| Metal             | [Metalcore](https://www.youtube.com/watch?v=S8mdm1l3BdA)                  | 105 | Not stated           | One person's favourite after a dozen plays                                     |

Left out after reading the comments: "Bossa for Breakfast" (a metronome that gets in the way of a bossa, 14 likes on the complaint) and an AC/DC-style track (nothing but thank-yous). Missing styles: gospel (none found), and country, New Orleans and Afro-Cuban (not searched).

**Walk-through:** Free practice (1), Backing (2), "Funk 4/4, 100 BPM, click" (3), Play on the video (4). Opening on the last track used takes it to two.

**Order:** after Unit 33, whose player (`load`, `ended`, one frame kept) it reuses. Needs Unit 25 on `main`.

**Size:** Full (a migration, and a new way for time to count).

### 36 Drills and rudiments

Built as Unit 33, which is what its handoff note (`docs/units/33-drills.md`) and its commits call it. Shuffle took that number in the plan the same day.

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

### 37 A routine worth repeating

Shane (2027-01-01), from the kit: do "the same routine for like a week until you've gotten really solid at it", then the next. And: "make it really easy to sub things out… an easy swap that you can just do. And then it's like sort of saved going forward. So now I've established my own routine."

**Goal:** a routine is the drummer's own. It is played again and again, changed in the middle of playing it, and says how the work on it is going.

**What is there today.** A saved routine can be played any number of times, and its named click steps open at the tempo they were last played at. But a step can be changed only in the routine's editor, away from playing it. A replacement made while playing lasts for that pass. The list treats every routine alike, so a month imported as 16 sessions reads as 16 things to do once.

**37a, change a step while playing it.** Standard, no migration. First.

- **Change** is on the step being played. It opens, in the step's own card, the exercise's name, its instruction and its minutes, filled in. "One bar of singles, one of doubles" becomes "Just doubles" without leaving the kit
- **Swap for** lists the drummer's own named exercises and the drills, with a search. Choosing one fills the name and instruction, and nothing has to be typed. Another exercise brings its own last tempo; one that isn't named yet gets a name of its own, so its tempo is remembered from then on. Editing the words alone keeps the exercise and its tempo
- **Save to routine** is the main button: this routine has the change from now on. **Just this time** is beside it. A song, loop or recording step's Replace has the same two
- New words alone never stop the sound or restart the step's clock. Another exercise opens paused, as any step does
- The change is in this run at once, whatever the network does. Offline, or when the save is refused, the step says it is changed for this run and not saved, and offers the save again. A routine changed on another device is never overwritten
- It changes one step of one routine. The same exercise elsewhere is left alone

**37a also: going back.** Shane (2027-01-01), at the kit: "I need the ability to go back, like when doing routines."

- Back (the browser's, a phone's gesture) opens the step before, paused, as Previous does, and Forward the next. From the first step it leads to where the routine was started, which can be resumed
- The link above a song's title belongs to the routine while a step is open: the step before by name, or Routines
- Songs, Stats, Settings and a song's overview keep the run, and say "Back to routine" with its name and step. End, another routine or a reload ends it
- A step left is logged as Next logs it, and a step returned to starts a fresh clock
- Previous is as plain to see as Next

**37b, play it again.** Full: a migration, and something newly recorded. After 37a, 37c and 38.

- **What it does for a drummer, and what it can't:** practice starts (the routine being worked on is on top, one press from its first step) and is seen to work (the days it has had, and where each step's tempo began and is now). A list of plans or a diary has neither beside the thing that plays. It can't tell a day that went well from one that didn't, or a whole run from one step of it, and says only "Played on"
- The routine played last comes first with **Play again**, then the others that have been played, the last played first, then the rest. Each says "Played on 3 days · last on Tuesday"
- A day counts once practice from that routine has been logged on it, never for opening a routine and leaving. It is the same on every device, and a day played offline arrives later
- Its steps show where each tempo started and is now, from sessions already recorded
- The drummer decides when it is solid and moves on. No week is counted down, nothing is locked and no day is marked missed
- The import page and `docs/portable-plan.md` say that one routine can be played for a week, so a coach writes four to repeat, not 16 to do once

**37c, a drill as a step.** Full: a migration. Before 37b. Shane (2027-01-01), at the kit, on a step that was only words: "I just have a description here, and I don't really like that. Like, I want some tabs or something."

- **What it does for a drummer, and what it can't:** practice starts (a warm-up in a routine opens on its notation, at the tempo it was left at, with nothing to find) and is deliberate (the sticking is on the stand, not remembered). A metronome or a list of exercises has neither the notation nor the tempo. It can't hear whether the strokes were even, and says nothing of it
- A step can be a drill. It opens the drill's own screen, with the step above it, and Previous, Next, Back and "Back to routine" work through it
- It opens at the drill's last tempo, else the step's suggestion, else the drill's own start. It is recorded as the drill, as when opened by hand
- Swap for a drill makes the step that drill. No exercise is made for it any more. A draft has Add drill, and a plan file `"kind": "drill"`
- A drill the app no longer has leaves its step's name, to be replaced or skipped
- Two drills for three kicks in a row on one foot, in eighths and in sixteenths, and plain doubles in sixteenths
- A search for "doubles" finds every double, the plainest drills first

**Acceptance:** a month of four routines each played four times, and a second player with one homemade pad routine and nothing imported, each find and start the right one within two presses of Routines. Each can turn a singles-and-doubles step into doubles alone while playing, and find it so the next day on another device.

### 38 A backing under a drill

Shane (2027-01-01), of rudiments and doubles to the metronome: "it'd be nice to be able to just like quickly add a backing track as well". Size: Full if the exercise player changes, else Standard.

**Goal:** on a drill, pick a band to play along with, in time with the click, without losing the notation.

**What is there today.** The metronome's page has eight backings that follow its BPM. A drill plays its own written part and the click alone, so a backing means leaving the sticking behind.

**Scope**

- **Backing** on the drill's screen, beside the tempo as on the metronome's page: None by default, then the backings in the drill's meter. The one chosen is offered again on the next drill
- Band and click follow the drill's BPM and start on its bar one. The click stays on, since it is what shows an uneven stroke
- The backing's own drums can be taken out, as on the metronome's page
- Recorded as the drill, as now: no new column
- YouTube tracks (Unit 35) stay on the metronome's page: a video can't be locked to a BPM

**The main question:** the drill and the backings are two scores and the player holds one. A drill of one or two bars has to repeat under a backing of four to twelve, and keep the even seam `repeatRounds.ts` gives it.

**Acceptance:** every backing in the drill's meter plays with it at the lowest, starting and highest BPM with no gap heard at either's seam, offline too, and a drill with no backing sounds exactly as before.

## Open human checks

For Shane, on real devices; agents can't hear playback and ran only Chromium. Delete a line once it is done. The Tab page is `/songs/:id/play`, the practice screen `/songs/:id/loops/:loopId`.

**Sound**

- **First sound on iOS.** iPhone and iPad: the first Play tap sounds on the Tab page and the practice screen, count-in off and on, ringer on silent. The screen stays on. Lock the phone and switch apps mid-play
- **Drum sound.** Snare, hi-hat, toms and cymbals against the band. A song whose drum track uses another kit program falls back to the thinner kit
- **Loop seam.** At 50%, 100%, 200% and a typed BPM. With a count-in before every repeat, does each repeat land on the downbeat, and is the last bar clipped? On a short loop, is the first beat heard as late (11 to 20 ms, measured in Chromium)? `repeats.gp` bars 4 to 5. Start delay; memory and battery on a long loop
- **Live changes.** Speed, mutes, mixer and metronome sound mid-play with no click, gap or restart. Sound stops at once on leaving the page. 20 fast Play/Pause taps
- **Metronome.** Each sound over the kit, beat one, 2 and 4 per beat at 50% and 150%
- **Song volume** with a YouTube video beside the app: at 50% the tab sits under it, and the metronome and count-in are as loud as before. On a phone, can the two small sliders be told apart?

**At the kit**

- **Files on a phone:** `.gp` isn't greyed out in the iPhone or Android picker, and uploads, on the LAN dev server too. A real `.gp5` or `.gpx`
- **Several files at once:** a phone's picker with many files, the phone locked part way through, and a first real batch on the live app
- **Tab page on phone and tablet:** a tap seeks and a swipe never does; scrolling is smooth; the tab opens with the clef on show (20.3d); the sticky bar clears the status bar when installed
- **Making a loop:** picking two bars by thumb with the sheet open; on the practice screen "Show whole song", pick, hear, save. Dragging on a laptop
- **Count-in on screen:** the number is readable from the throne, upright and on its side, and doesn't cover the bars being read (13.33b). On the Tab page the sheet closes for it in time. Is a repeat's count-in behind an open sheet, only heard, enough (D9)? Blank under the score after a Pause (20.3c)
- **The score stays put,** in Safari: Pause while Play is still scrolling; turn the phone during a count-in and while playing. In airplane mode nothing jumps; on a phone, is it missed that nothing says the connection has gone (D11)?
- **The look:** dim room and bright room. Is the notation big enough (D6)? The installed icon and status bar colour
- **A real pedal** on a laptop and an iPad: switches loops with no gap and never restarts one by accident (D5). Space on a focused button in Safari; a Bluetooth keyboard on iOS
- **A week of practice,** with Stats and the overview's summary read against what was really practised. History after a sitting that ended with a try at full speed: does 80% read as right (D10), and can the speeds be read down the list (20.5a)?
- **Streaks** after a fortnight: is the flame clear at a glance, and is one day a week what a weekly streak should mean? Set the week to start on Sunday and read Stats again
- **Drills:** are the stickings and rhythms right on the ones you know, is the sticking readable from the throne, and do the flams, drags and buzz roll sound right with "Hear it"? Which drills are missing or filler?

**What gets recorded**

- **Loops:** a minute, then Pause: the summary and History are right. Mid-practice, lock the phone, switch apps, close the tab: one session each, with no pocket time. iOS Safari and the installed app especially
- **Whole songs:** the tab with no loop, then its YouTube Original. Lock an iPhone with the video playing. A video in a background tab on a laptop. A real stall. Does an advert's time count?
- **Free practice:** in time at 40 and 220 BPM and loud enough over a kit; the beat number agrees with the click. Laptop: ten minutes in another window all count; ten minutes with the lid closed don't. iPhone: a call or another app taking the sound adds no time, even while tapping the tempo. Tap never hits Pause. The page fits Safari's window, at larger text too. Is an eighth-note BPM in 6/8 what you expect?
- **Practice outside the app:** a real Drumeo session from the phone; the typed time stays in view above the keyboard

**Devices, connections and accounts**

- **Two devices:** a loop saved or changed on one is right on the other. Count the taps from opening the app to sound
- **Offline:** iPhone, add to Home Screen, sign in with the code, open a song, airplane mode: it plays, and a practice and a changed speed arrive once after reconnecting, also if the app was closed. Android's install prompt. "Reload to update" after a deploy
- **Recordings:** first tap and inline play on iOS, YouTube's speed menu, a video that blocks embedding, a Spotify link there and back. The tab under the video on a phone, upright and on its side (D7). Wi-Fi off for ten seconds mid-video, then until it runs out (20.7d, 20.7g). Then try `sandbox` on the frame (14.2)
- **The tab follows the video:** line one up by ear and while paused. Is a mark per bar, turning a line early, enough to read from? How far does a recording drift over a song? "Type a time" on a phone's keyboard. Turn the phone mid-song. A video with an advert
- **Sign out anyway** on a slow connection: is it clear what will be lost? Listen to the question with VoiceOver
- **A stale token:** "Loading…" and then the list, with no alert between. After a sign-out nobody pressed, does the sign-in page make it clear the practice is safe?

## Accepted

Known, real and not worth fixing now. Don't raise these again unless the "revisit" has come true; delete one that is fixed or no longer true. Evidence: `docs/loose-ends.md` (13 to 17), `docs/units/20-loose-ends.md`, and the notes of Units 19, 22 and 23.

**Data and sync**

- **13.02** `useUpdateSong` merges the whole server row. Safe while song edits are online only. Revisit if they are ever queued.
- **13.04** A device clock more than a day ahead has its sessions refused and dropped. Revisit if a real one is lost.
- **13.07a** Song files on the device have no size cap. Revisit at hundreds of songs.
- **13.07b** A stored file that can't be read stays stored. Revisit if a song fails to open from the device.
- **13.07c** A replayed loop edit can overwrite a newer one from another device. Revisit if a saved speed goes back.
- **13.15** A reload just after an upload, with reads failing, can show "No songs yet". Revisit if seen again.
- **13.22** Two tabs share one outbox, so an older loop edit can land last. The fix is Web Locks, a unit of its own. Revisit if two tabs are really used.
- **13.25** A loop deleted on another device fails here as "deleted", on the Tab page with no message. Revisit if it confuses anyone.
- **21.1** A whole-song or free session queued by this build is dropped if a build from before Unit 21 or 23 replays it. Revisit before any rollback that far, or before adding a kind to an existing outbox kind.

**Slow connections**

- **20.1a** A first load with nothing on the device waits as long as the browser does on a connection that hangs. Revisit if a screen sticks on "Loading…"; the fix is a time limit on every read.
- **20.1b** A linked recording whose links take over 2 s to read opens on the tab. Revisit if it happens at the kit.
- **20.1c** A loop opened from the cache after 2 s plays the cached speed, and the next change saves over a newer one. Revisit if a saved speed goes back.
- **20.1d** The upload's duplicate check and a re-read of a created loop aren't retried. Revisit if uploads often fail on flaky Wi-Fi.

**Queued writes**

- **20.2a** A queued write can still go out unsigned if the token ends in the few milliseconds after it is checked. Revisit if a signed-in user ever gets a 42501.
- **20.2b** Reads with no session in hand are refused; a first load says it couldn't load. Revisit if that is seen at the kit.
- **20.2c** A held-back write on a hidden page waits until the page is shown. Revisit if practice arrives minutes late elsewhere.
- **20.2d** An outbox row whose delete failed keeps Sign out off until the next start. Revisit if Sign out sticks with nothing waiting.

**Sign-in and sign-out**

- **20.6a** A write refused again with a fresh token fails for good, and the user is told. Revisit if a key rotation loses a save.
- **20.6b** With site storage blocked, a dead session isn't signed out by force. Revisit if the app is used that way.
- **20.6c** An unsent write kept for weeks can overwrite a newer one. Revisit with 13.07c.
- **20.6d** A write already sent when "Sign out and lose them" is pressed can still land. Revisit if "lost" must mean never.
- **20.6e** Another user's unsent writes stay on the device, unread. Revisit on a device several people share.
- **20.6f** After a forced sign-out a second user lands on "Song not found". Revisit with 20.6e.
- **20.6g** Why you were signed out is said only until a reload. Revisit if a bare sign-in page is taken for a crash.
- **20.6h** "Sign out anyway" is off while offline. One line to change if Shane wants it.
- **20.6i** Each refused queued write asks for its own refresh. Revisit if the auth rate limit is met.
- **20.6j** A song file refused for its token isn't recovered by itself. Revisit if a song fails to open while the lists load.
- **20.6l** While a refresh hangs, "Try again" does nothing new. Revisit if it is seen.
- **20.6m** For a moment the sign-out question names "Your latest practice or changes". Revisit if VoiceOver reads it.
- **20.6n** A write queued after the question was drawn is kept, not lost. Revisit if users expect nothing left.

**Playback and the score**

- **13.09a** The bar cursor is invisible in Safari before 16.2. Revisit if anyone reports it.
- **13.09b** The beat cursor glides under "reduce motion", because that is how it keeps time. Revisit if Shane would rather it stepped.
- **13.11** A tempo change inside a bar shows from the next bar. Revisit when a real file has one.
- **13.12** A bar with no tempo or meter would log a session each pass. No such bar is known. Revisit if History shows a row per pass.
- **13.13** A loop starting on a repeat's last bar and running past it plays the bar before too. Revisit if it sounds wrong.
- **13.24** A very late "playing" from alphaTab can read as a pause. Revisit if playback pauses itself after a count-in.
- **13.27b** After a turn or resize a paused loop's bars can be off screen. Revisit if seen at the kit.
- **13.33a** On the Tab page the score slides to the bar on the downbeat. Revisit if it gets in the way.
- **13.33b** On the Tab page in page layout, a loop in the last lines of the song sits under the count-in number (08 QA fix round 1, N3). Tab page only; whether the number covers the bars on the practice screen is in the same row. Revisit if that check says it does.
- **SV.2** In a song with two percussion tracks that both change to the same kit on the same beat after the start, the second keeps the kit it had: alphaTab writes a program once per channel, so the second change is never in the MIDI that `splitPercussion` divides (Copilot on #88). None of the 95 percussion tracks in 64 real exports changes kit mid-song, and the part still plays. Revisit if a real file does it; the changes would then be read from the score, at every repeat.

**The score stays put**

- **20.3a** At the top of a play screen on a phone, nothing says the connection has gone. Revisit if it is missed: the next step is "Offline" in the sticky bar (D11).
- **20.3b** The banner's empty box stays at the page's top once shown. Revisit with D11.
- **20.3c** Blank room can stay under the score after a Pause on a phone. Revisit if it looks broken.
- **20.3d** On a phone the tab opens on bar 1 alone, bar 2 a sliver. In the human checks.
- **20.3e** A tablet and a laptop open with the score's own title scrolled away. Revisit if Shane wants it seen.
- **20.3f** A banner change one frame after a Pause moves the score once. Revisit if `useStaysOnScreen` is opened again.
- **20.3g** A connection change just after Play leaves the score part way on. Revisit with 20.3f.
- **20.3h** A scroll in the frame after a Pause, or during a turn, can be put back. Revisit if a scroll sticks.
- **20.3i** On a 320 px phone on its side the count-in number overlaps the sticky bars. Revisit if one is used.
- **20.3j** A browser toolbar that resizes the page can move the score once. Revisit if it is seen.
- **20.3k** C while paused moves the score by a row. Revisit if a pedal is mapped to C.
- **20.3l** Back to start while paused doesn't scroll to bar 1. Revisit with the next change to `stop()`.
- **20.3m** "Practice logged" can lie over the score's lower edge. Revisit if it covers a bar being read.
- **20.3n** A tap on the clef before bar 1 does nothing. Revisit if people mean it for bar 1.

**The Tab page's loop sheet** (most go if D1 is ever answered "make it a list")

- **13.34a** "Mark finished?" for a loop opened at full speed is behind the closed sheet. Revisit if loops are mostly finished there.
- **13.34c** History opens inline and makes a long item longer. Revisit if it still feels long.
- **13.35b** Every loop is in one list. Revisit at far more than 30 in a song.
- **13.38a** On a phone with the sheet open, about 112 px of score shows. Revisit if picking bars is cramped.
- **13.38b** The same on a phone on its side. Same check.
- **20.4b** "Exit loop" is a scroll down in the reopened sheet. Revisit if leaving a loop is fumbled.
- **20.4c** Correcting a typed bar flashes the score elsewhere. Revisit if it is noticed.
- **20.4d** From the keyboard, a long list's first Tab goes to "New loop". Revisit if anyone works that way.
- **20.4e** With the loop form open, the count-in number is behind the sheet. Revisit if that is common.
- **20.4f** "Play loop" on a loop the score lacks does nothing and says nothing. No way to reach it is known. Revisit if one appears.

**A loop's History**

- **20.5a** Speeds don't line up down the rows. Revisit when Shane has read a week of them.
- **20.5b** A session dated ahead of today is "today" in History and tomorrow in Stats. Revisit if they are seen to disagree.
- **20.5c** The rule for a day's speed is written in two places, held together by a test. Revisit if the rule changes.
- **20.5d** A day's speed is worked out from one speed per session. Revisit if Shane's rows read wrong.

**Focus and small jumps**

- **20.8a** A refused "Mark finished" on the practice screen leaves focus on Play. Revisit if a screen reader user has to hunt.
- **20.8b** On a song's page "Dismiss" is two Tab stops on. Revisit when that row is laid out again.
- **20.8c** The loop list is drawn twice just after arriving from the Tab page, which can drop focus. Revisit if a keyboard user loses their place.
- **20.8d** An empty library's Upload moves once on the first visit. Revisit if a first run misses it.

**Recordings**

- **14.4a** A link to a recording saved elsewhere seconds ago opens on the tab. Revisit if the app ever shares such links.
- **14.4c** A link opened by middle click isn't marked as played. Revisit if that order matters more.
- **14.7** A look-alike address in another script is saved as a plain link and never embedded. Revisit if links come from other people.
- **14.8a** Songs with Other links push the loops down when they load. Revisit if those become common.
- **14.8b** A failed save of a form that was left loses what was typed. Revisit if the form grows.
- **14.8d** No "Paste" button by the link fields. Revisit if pasting is fiddly at the kit.
- **20.7b** A frame holding an error page can be kept offline. Revisit if one is seen.
- **20.7c** With "Type a time" open, nothing says the video may run out. Revisit if that form grows.
- **20.7d** Nothing is said at the moment a video's buffer runs out. Revisit if the check finds it confusing.
- **20.7e** With YouTube's script blocked, the video is still taken away offline. Revisit if Shane uses such a blocker.
- **20.7f** One video saved on two songs plays on between them. Revisit if frames are keyed by song.
- **20.7g** An error from YouTube as the buffer runs out takes the video away. Revisit if it could have resumed.
- From Unit 19: if a song's sounds fail to load, the video's bar is marked but the score box isn't scrolled to it. Revisit if `showBar` stops waiting for the sounds.
- From Unit 19: before YouTube's script arrives, "Bar 1 starts now" says to press Play though the video plays. Revisit if the script loads sooner.
- From Unit 19: on a phone on its side, Tab reaches "Line up again" before the nudges. Revisit if that layout is redrawn.
- From Unit 19: a link removed on another device drops focus. Revisit with any work on removed sources.

**Stats**

- **17.3c** Chart label widths are estimated. Revisit if the font changes.
- **17.5c** A capped "Other" bar looks equal to the top song's. Revisit if "Other" is often the biggest.
- **17.5d** Chart text is 9 to 11 px on the narrowest phones. Revisit if it is too small at 360 px.
- **20.9a** The practice-days map stays on its oldest week after a narrow phone is turned. Revisit if Shane misses today there.
- **20.9b** "Last practised today" can be a day late on a screen left open past midnight. Revisit if it is seen; the fix is `useToday()`.
- **20.10a** `db:sweep` can leave an orphan for a later run, never the reverse. Revisit if it ever lists a file that has its row.

**Practice outside the app**

- **22.1** The form's lines about a day move the fields below them. Revisit if a tap lands on the wrong length.
- **22.2** A delete that fails after its question has gone says nothing; the entry is still listed. Revisit if one is believed done that wasn't.

**Free practice**

- **23.1** Offline in a short window, the banner pushes the controls down. Revisit if Pause is out of reach at the jam space.
- **23.2** In the smallest windows the page scrolls, and its lines can be out of sight. Revisit if such a phone is used.
- **23.3** While the sounds load, Play is off with no reason given, and on a device's first visit a settings read that never answers holds the page on "Loading the metronome…" (20.1a). Revisit if Play is off for seconds.
- **23.4** On a phone on its side with the sounds open, the volume slider is 48 px. Revisit if it is often used so.
- **23.5** With larger text on a phone on its side, the pause's line can wrap. Revisit when those rows change.
- **23.6** Around a loss of sound, up to five seconds count after the last sound report, and up to five more for the first press after it. A stutter or a clock jump under five seconds counts too. It is the price of not dropping real practice. Revisit with Shane's answer on the five seconds, or after an alphaTab upgrade.
- **23.7** A press after the idle hour lets the click run on, uncounted, for up to a minute. Revisit if it seems to stop by itself.
- **23.8** If Safari went five seconds between sound reports, real practice would go uncounted. Revisit if a session comes out short.
- **23.9** A session not yet sent isn't in "Today", nor is it where the page reopens (its BPM and meter) after a reload. Revisit if Shane practises offline for whole sittings; the fix reads the outbox beside the list.
- **23.10** Loops, the whole song and recordings count time with the laptop asleep. Shane: "a nice to have". Revisit if such a session is seen, or when the tracker is next opened; free practice's proof of sound is the model.

**Several files at once** (from the change after Unit 23; evidence in `docs/units/multi-upload.md`, QA and "Build (fixes)")

- **MU.1** The same song exported twice goes in twice: "Song.gp" and "Song (1).gp" whose bytes differ give two rows that look the same, and the report says only "2 added" (QA issue 3). Duplicates are told by the file's hash, which can't be wrong about a file; title and artist can, since two versions of one tab carry the same ones and both may be wanted. A row too many is deleted in three taps. Revisit if two Songsterr exports of one tab turn out to differ byte for byte: then every export repeated is a second row, and the report should name songs whose title and artist are already in the library.
- **MU.2** Rows move down 83 px as each song lands, while the place new songs go in (above every song never practised) is on screen: at the top of the page, and until the first of those rows is scrolled away. A tap aimed at a row's "More" at that moment can open a neighbour's; a Delete names its song before anything goes (QA issue 4). Scrolled further down, Chromium keeps the rows where they are by itself (measured at 900 px down, at the three sizes); Safari wasn't checked. Holding them still at the top as well means scrolling the page for each song, and after a drop the pointer is always over the list, so the progress and its Cancel would be scrolled away in the first second; holding the new rows back would hide songs that are in. It lasts as long as the run: 9 s for 65 songs on the local stack. Revisit if a wrong row is ever tapped, or if real runs last minutes.
- **MU.3** Cancel on an upload that hangs says "Stopping…" for as long as the request lasts, with Sign out off; a reload is the only way out (QA issue 5; the same for one file since Unit 04). Storage's upload takes no abort, so the app can't tell a slow one from a dead one, and calling it over early could leave a file nothing names. Files picked meanwhile are listed, not lost. Revisit if it is met on a real connection: the fix is a time limit on the upload request, with the file taken back after it.
- **MU.4** On a connection where the page's first read of the list is slower than a whole run, the report can say "5 added" over "No songs yet." until the list is next read (coming back to the tab does it, or a reload) (QA issue 6; the same for one file before this change). The songs are in and the report says so. Revisit if it is seen outside a test that holds the read.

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
- Setlists built on jam mode: a song list (After 23) with an order
- An audio file (MP3) as a song's recording, beside its YouTube links: offline, no adverts, any speed. For a drummer who owns the files; the comparison is in Unit 33. Worth designing when Shane has files he would use, or when adverts, refused videos or no connection spoil the shuffle
- Grooves played by real drummers, to read and copy: Google's Groove MIDI Dataset, CC BY 4.0 (credit needed), 503 beats and 647 fills in 18 styles, drums only, none of them famous. A script would convert a chosen few to a readable part. PDMX, some 250,000 MuseScore scores offered as public domain in MusicXML, which alphaTab reads, may hold whole-band ones; whether it has drum kit parts worth playing was not checked, and each score's licence would need checking
- Full track mixer: volumes, and saving per song (per-track mute and Mute all shipped in Unit 16)
- Remember jam speed per song
- Notes per loop
- Custom shortcut and pedal mapping
- MIDI import (quantize drum MIDI into an alphaTab score), only if GP exports turn out to be a hassle
- E-kit input over Web MIDI to score timing (desktop and Android only)
