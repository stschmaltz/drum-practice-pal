# Drum Practice App: Project Plan

Source doc: https://claude.ai/artifact/SAx3ua9hELu16AjJQcbPbo (Nov 22, 2026). This file is the in-repo copy agents read.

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

Eight tables, all owned by `user_id` with row-level security (`song_sessions` from Unit 21, `outside_practice` from Unit 22, `free_sessions` from Unit 23, `free_practices` from Unit 24; `song_links` from Unit 14 is described in its unit). Files live in Storage at `gp-files/{user_id}/{song_id}.gp`.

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

| Field                    | Type        | Notes                                                                                                            |
| ------------------------ | ----------- | ---------------------------------------------------------------------------------------------------------------- |
| id                       | uuid        | PK, generated client-side so offline writes are idempotent                                                       |
| user_id                  | uuid        | FK auth.users                                                                                                    |
| started_at               | timestamptz |                                                                                                                  |
| duration_seconds         | int         | Sounding time only                                                                                               |
| bpm                      | int         | The BPM most of the session was played at (the later on a tie); stored, since there is no song to derive it from |
| beats_per_bar, beat_unit | int         | The meter most of it was played in                                                                               |
| practice_id              | uuid, null  | Unit 24: FK; null for "Just practising", and set to null when the practice is deleted                            |
| groove                   | text, null  | Unit 25: the groove most of it was played to; null for the click alone                                           |

**free_practices** (Unit 24: something worked on in free practice)

| Field                  | Type                  | Notes                                                                                                                        |
| ---------------------- | --------------------- | ---------------------------------------------------------------------------------------------------------------------------- |
| id                     | uuid                  | PK, generated client-side so a save pressed again can't add it twice                                                         |
| user_id                | uuid                  | FK auth.users                                                                                                                |
| name                   | text                  | "Doubles (Jon Wooten)"; unique per user, case ignored. All a practice is: its tempo, meter and groove are its last session's |
| last_practiced_at      | timestamptz, nullable | Set by a trigger from its sessions                                                                                           |
| created_at, updated_at | timestamptz           |                                                                                                                              |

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
4. **Review** (Standard and Full; by hand at Small): reviews the full branch diff at PR-reviewer level (ignored errors, pagination, partial failures, test teardown), fixes what it confirms and tidies as it goes. There is no Readability stage (Shane, 2026-12-07).

If QA finds a blocker or a major, a Build agent fixes it from QA's notes and QA checks those issues again before Review. Merge after Review with all checks green.

**Repo conventions**

- `AGENTS.md` at the root: stack, commands, folder structure, naming and patterns. Later units update it when a pattern is set.
- `docs/units/NN-name.md`: one handoff note per unit. Each agent appends its own section, about a page: what it did, decisions, open issues, how to verify.
- One branch and one PR per unit; one commit per stage.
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
| 25  | Backing grooves                             | 23         |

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

**What it does for a drummer, and what it can't.** Any phone has a metronome. This one is worth having because the time counts (a warm-up holds the streak and shows in Stats, so the unglamorous practice is rewarded like a song is), it is where the last sitting left it, and it is the base the next two units build on (a name for what is being worked on, a band to play over). It can't hear the playing: it records that the click ran, not how well it was played to, and nothing on screen claims more. The tools that train time rather than keep it (a click that drops out, a tempo that climbs) are named in the backlog as the next ones for this page.

**Not in this unit, and why**

- Naming what is being worked on: Unit 24. Backing grooves: Unit 25
- A click that drops out, a tempo that climbs, a timer: the backlog's "Time tools", the recommended next tools for this page
- A subdivision of its own (triplets for one exercise, sixteenths for another): the account's metronome voice is used, as on songs. Revisit if changing it for a rudiment is seen to spoil it for songs
- Deleting a free session: sessions are never deleted by a client; the idle stop is what keeps a forgotten click from being recorded

**Carried forward**

None left.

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

### 24 Named practices

Shane (2026-12-06): "We probably need some way to save or keep track of practices we're doing, like so I know to roll up and I'm doing oh doubles with Jon Wooten or oh I'm doing funk style practice."

**Goal:** what is being worked on in free practice has a name, chosen in one tap, so the app brings back the tempo it was worked at and shows that tempo changing over days.

**For whom and when** (job 7, and job 6, pick up where they left off): someone months in who rolls up and carries on with "Double strokes" where yesterday ended. This is the unit that helps a drummer get better rather than only show up: a sitting with a named aim is more focused than noodling, and "100 → 112 BPM over a fortnight" is the reason to come back to a dull exercise.

**What it does for a drummer, and what it can't.** Practice is deliberate (a name chosen before Play) and seen to work (the tempo over days). Over a free metronome it adds memory: the tempo comes back and its history is kept. It can't tell clean doubles from sloppy ones: the tempo shown is the tempo the click was set to, and a drummer who pushes the click faster than their hands is told nothing by the app.

**Scope**

- **"Working on", the first thing on the Free practice page:** a row of the practices practised most recently (as many as fit one line: about three on a phone), the chosen one marked (the `selected` tokens), then "Just practising", "All" when there are more than fit, and "New". One tap switches. It is on the page, not behind a menu, so what the time is about to be counted under is read before Play is pressed. The page opens on the practice practised last, or "Just practising"
- **A practice is a name and nothing else.** "New" opens a form in the page: one field, and a fixed list of suggestions as one-tap choices ("Single strokes", "Double strokes", "Paradiddles", "Flams", "Grooves", "Fills", "Time") that save at once, because typing with sticks in hand is the slowest step on the page. A name that matches an existing practice (case ignored) chooses that one. Online only, as a new loop is; the id comes from the form and a 23505 on it is "already saved"
- **Its tempo comes back by itself.** Choosing a practice sets the BPM and meter to those of its last session, which are the ones most of that session was played at: tomorrow opens at the tempo that was worked at, not the one tried for ten seconds at the end. Nothing is stored on the practice for this and there is no settings write to queue. A practice with no session yet keeps what the page has
- **"Last time"**, one line under the BPM for the chosen practice: "Last time: 100 BPM · 12 min · 3 days ago". Its History opens under it: one row per day with the time and the BPM most of the day was played at (`historyDays`' rule, by whole BPM as the tracker banks a free session, never by percent), ten rows and then "Show all"
- **Naming after starting:** "New" while "Just practising" is playing makes the new practice current and carries the open session over to it (one rule in the tracker, with a test), so the minutes already played go with the name. Switching between two named practices ends one session and opens the next, as changing loop does; the click carries on at the new practice's tempo
- **Recorded:** a session carries its practice (`free_sessions.practice_id`, null for "Just practising"); a trigger moves the practice's `last_practiced_at`
- **Stats:** "Where the time went" has a row per practice by name and one "Free practice" for unnamed time. A "Practice tempo" section under Loop progress, in its shape: each practice with the BPM of its first and latest practice day ("100 → 112 BPM"), its time, days and a sparkline, six and then "Show all". Stated without judgement: a tempo that went down is written the same way, since slower is sometimes the exercise
- **Rename and delete** in the chosen practice's More menu. Delete confirms inline and keeps the time: its sessions stay and count as "Free practice". That holds for a session still on its way too: one queued offline and sent after its practice was deleted on another device is refused for its practice (23503), and is then sent again under the same id with no practice, never dropped as a loop's session is when its loop is gone (Copilot on #56)
- **Data:** `free_practices` (Data model), with a unique index on the user and the lower-cased name; `free_sessions.practice_id` references `free_practices (id, user_id)`, set to null on delete (`on delete set null (practice_id)`). RLS, revokes and column grants per AGENTS.md (insert `id, user_id, name`; update `name`; delete). Additive, pushed by hand before the build is live. Types regenerated; `tests/db` covers RLS, grants, the unique name, the set-null and the trigger

**Walk-throughs** (from the app open on Songs)

- _Rolling up to yesterday's doubles:_ Free practice (1), "Double strokes" is already chosen at 100 BPM with "Last time: 100 BPM · 12 min · yesterday", Play (2)
- _Something else today:_ Free practice (1), "Funk grooves" in the row (2), Play (3)
- _A first practice, sticks in hand:_ New (1), "Paradiddles" (2): saved and chosen, no typing. Play (3)
- _Started without thinking, five minutes in:_ New, "Fills": the five minutes go with it
- _A lesson's own name:_ New, type "Doubles (Jon Wooten)", Save
- _Offline:_ every saved practice is in the row and plays; "New" is off with its note, and time played meanwhile counts as free practice
- _Never names anything:_ "Just practising" is a whole way to use the page, and nothing ever asks for a name

**Acceptance:**

- A practice is made in two taps from a suggestion, or by a typed name, and is in the row on every device; the same name twice chooses the first
- Choosing a practice sets the BPM and meter of its last session; after a session of 8 minutes at 100 and 1 minute at 130, it next opens at 100
- A session is logged under the chosen practice; naming while "Just practising" plays carries the open session over; deleting a practice keeps its time in Stats as "Free practice", for sessions already saved and for one replayed from the outbox after the delete
- "Last time", History and Stats' "Practice tempo" agree with the practice's sessions in the database (the seed gains practices)
- "Just practising" works exactly as Unit 23 and nothing prompts for a name

**Test focus:** the tracker (switching practice, naming while playing); which settings a practice opens at (ties, one short session, none); the name match; each stats module; `tests/db`; e2e for make, choose, practise and read back at each size. **QA focus:** thirty practices; a 60-character name in the row on a phone; switching mid-click; two devices. **Human check:** a fortnight of warm-ups: is the row's order right, does opening at the most-played tempo feel right, are the suggestions the right ones.

**Not in this unit, and why**

- A lesson's link or video on a practice ("Jon Wooten" is likely a YouTube or Drumeo lesson): useful, and the parser and `LinkOut` exist, but it is a tool of its own (backlog)
- Notes, tags or folders on a practice: the name is enough until thirty practices say otherwise
- A target tempo, or "Mark finished": a rudiment is never finished, and a goal to set is a chore until someone asks for it
- "Not practised lately" for practices: a rudiment dropped on purpose would nag
- Making a practice offline: its sessions reference it, so the two queued writes would need an order; time played offline counts unnamed. Revisit if Shane names things at the jam space
- A practice tied to a song: songs have loops for that

**Carried forward**

None yet.

### 25 Backing grooves

Part of Shane's free practice request (2026-12-06): "with this metronome I'd love to include 'backing tracks' where you can choose something in the background… like 'basic funk backing'… with guitar pro tabs it sounds fun with the midi so we just need that… Whatever grooves you can get."

**Goal:** on the Free practice page, a band to play over: pick a groove ("Funk in E", "12-bar shuffle") and bass, keys and guitar loop under the metronome, with the groove's drum part on screen to read and, if wanted, to hear.

**For whom and when** (job 7, and job 4, read along): jamming in a style, working a feel, or keeping time with something musical rather than a click. This is the fun in the zone, and time at the kit is what it buys; it also gives what a click can't: a form to keep (twelve bars, a turnaround to set up with a fill) and a part to lock in with.

**What it does for a drummer, and what it can't.** Practice is fun, and it starts: a band in two or three taps with no tab to find. Over a jam track on YouTube it adds the tempo under the drummer's hand, the drum part to read, a click locked to the band, and time that counts. It can't say whether the playing sat in the pocket, and a synth band is not a real one: whether a groove is worth playing over is the Human check's to say, not a test's.

**Where the grooves come from** (searched 2026-12-06): no library of drumless backing tracks in a format alphaTab reads (Guitar Pro, MusicXML, alphaTex) under a licence that allows bundling was found. Drumeo, Buster Birch, Karaoke-Version and Bandcamp's drumless packs are MP3s for personal practice. MMA (Musical MIDI Accompaniment) generates MIDI from chord charts, but it is GPL with no word on its output's licence, and alphaTab doesn't import MIDI. Google's Groove MIDI Dataset is CC BY 4.0 but drums only. So **the app's grooves are written for it, in alphaTex**: chord progressions and generic grooves are not anyone's (from memory, not legal advice), and a groove written here is ours to commit. Real songs stay out, as the fixtures do.

**The limit, in the open:** agents can't hear. A test can prove a groove loads, loops and has the bars it says; only Shane's ear can say whether it grooves. So the first set is small and each has to earn its place in the Human check; a groove that sounds cheesy is deleted, not tuned for ever.

**Scope**

- **A catalogue in code** (`src/features/freePractice/grooves/`, pure; each groove a name, a style, a meter, its home tempo, its length in bars and its alphaTex). Eight to start, one per feel a drummer practises: straight-eighths rock, sixteenth-note funk (a one-chord vamp), a 12-bar shuffle, a slow 12/8 blues, pop (I–V–vi–IV), a reggae one-drop, a bossa nova, jazz swing with a walking bass. Each has a form, not one bar repeated: eight to sixteen bars with a change and a turnaround in the last bar, so there is somewhere to put a fill. Each has bass and one or two of keys, organ and guitar, and a reference drum part. More is a data change: a new entry and nothing else. A test loads every groove through alphaTab and fails on any warning (as `npm run fixtures` does), on a length or meter that differs from its entry, or on one with no drum track
- **On the page:** a "Backing" panel under the metronome: "None" (the click alone, Unit 23's page exactly) or a groove from a list grouped by style. Choosing one while playing carries on from its first bar with no stop to undo
- **Tempo:** a groove is written at its home tempo (a slow blues at 60, swing at 140) and plays from a quarter to twice that; choosing a groove with "Just practising", or on a practice that has never used it, sets the BPM to its home tempo. The meter is the groove's: the meter control shows it and is off
- **What a band brings back:** the count-in (so the band comes in on one), the metronome's on/off switch and M (the band alone is still sound), and the controls bar's Mute drums, Drums only and Song volume, which is the band against the click
- **The drum part** is drawn as the score, in the layout for the width, and muted on open: you are the drummer. "Drums in" to hear it first is Mute drums off
- **Remembered and recorded:** a session records the groove most of it was played to (`free_sessions.groove`, null for the click alone; the BPM's rule), and a practice opens with its last session's groove as it does its tempo (Unit 24). An additive text column with a length check, not an enum, so a new groove needs no migration; a key the app no longer has plays the click and, wherever a session's groove is named, reads "A groove no longer in the app" (only the key is stored, so there is no name to show)
- Offline: the grooves ship with the app, so all of them play at the jam space

**Walk-throughs**

- _"Funk grooves", months in:_ Free practice (1), the practice already chosen with the funk vamp at 96, Play (2)
- _Trying styles:_ Backing (1), "Reggae one-drop" (2): the band carries on in the new groove and the drum part on screen shows the one-drop
- _Learning a groove first:_ Mute drums off to hear it, then on to play it
- _The click alone:_ Backing stays "None"; nothing about Unit 23 changes
- _Day one:_ Free practice, Backing, "Straight-eighths rock", Play: a band, before any tab is uploaded

**Acceptance:**

- Every groove in the catalogue loads, loops without a gap or a stray bar, and plays from a quarter to twice its home tempo with the metronome over it, at every size
- The groove's drums are muted on open, and Mute drums, Drums only, Song volume, the count-in and the metronome switch act on it as on a song
- A session records the groove most played; a practice opens with its last session's groove and tempo
- Switching groove while playing carries on in the new one; with "None" the page is Unit 23's

**Test focus:** the catalogue test above; the tracker's groove rule (two grooves, a tie); the settings a practice opens at. **QA focus:** every groove at half, home and double tempo; switching groove fast; a phone in portrait reading the drum part. **Human check:** by ear at the kit, each groove: does it sit right, which are dropped, which styles are missing.

**Not in this unit, and why**

- Audio backing tracks (an MP3, a YouTube jam track): Shane asked for the synth, and none found can be bundled. A YouTube jam track as a link on a practice is the lesson-link tool's job (backlog)
- User-made grooves, chord charts or a change of key: write more grooves first
- Human-played drum parts from the Groove MIDI Dataset: alphaTab doesn't import MIDI, and written parts read cleaner

**Carried forward**

- From 23 Build: `free_sessions.bpm` is checked 30 to 240, and so is the page's BPM. A groove written above 120 (swing at 140) and played at up to twice its home tempo is past 240: its session would be refused by the check and dropped, so the drummer sees "Couldn't save…" and that practice is lost. To reach it: a groove with a home tempo over 120, the tempo stepped past 240, Play for a minute, Pause. This unit's migration loosens the check, or the page stops a groove's BPM at 240
- From 23 Test: with the metronome's volume at 0 the Free practice page counts nothing and says "Volume is at 0, so this time isn't counted." (`FreePractice.silent`). With a groove sounding, a click at 0 is not silence: a drummer playing over the band with the click turned down would read that line and have nothing recorded. To reach it: a groove chosen, the metronome's volume at 0 (or its switch off), Play. `silent` must mean that nothing on the page sounds

## Open human checks

For Shane, on real devices; agents can't hear playback and ran only Chromium. Delete a line once it is done. The Tab page is `/songs/:id/play`, the practice screen `/songs/:id/loops/:loopId`.

**Sound**

- **First sound on iOS.** iPhone and iPad: the first Play tap sounds on the Tab page and the practice screen, count-in off and on, ringer on silent. The screen stays on. Lock the phone and switch apps mid-play
- **Drum sound.** Snare, hi-hat, toms and cymbals against the band. A song whose drum track uses another kit program falls back to the thinner kit
- **Loop seam.** At 50%, 100%, 200% and a typed BPM. With a count-in before every repeat, does each repeat land on the downbeat, and is the last bar clipped? `repeats.gp` bars 4 to 5. Start delay; memory and battery on a long loop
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
- **SV.1** A file with two percussion tracks has both on the drum channel (alphaTab puts every percussion track on channel 9), and alphaTab's track mute is a channel mute, so muting the second one (track mixer, Drums only) mutes the drum track too, the last mute sent deciding (song volume Review; older than the slider, from Unit 07's mixer). Found on 2027-01-01 to be common: 20 of 64 Songsterr exports have two or more percussion tracks (`percussion-first.gp` is the fixture), so this is due a fix: keep one mute per channel as `applyTrackVolumes` keeps one level.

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
| Agent drift from earlier patterns                                  | `AGENTS.md`, handoff notes, one PR per unit, Review tidies every unit  |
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

- Time tools for the Free practice page (Unit 23), the recommended next tools there because they train time where a plain click only keeps it: a click that drops out (two bars on, two bars silent, to find out whether the time was the drummer's or the click's) and a tempo that climbs by itself (the auto speed trainer, for loops too). Both are patterns in the metronome the app already writes
- More Free practice tools: a lesson link or video on a practice, a timer or intervals, a rudiment chart
- Practice routines (sequence of loops)
- ~~Stats: speed over time, weekly practice time, streaks~~ (shipped in Units 16 and 17)
- Setlists built on jam mode
- Full track mixer: volumes, and saving per song (per-track mute and Mute all shipped in Unit 16)
- Remember jam speed per song
- Notes per loop
- Custom shortcut and pedal mapping
- MIDI import (quantize drum MIDI into an alphaTab score), only if GP exports turn out to be a hassle
- E-kit input over Web MIDI to score timing (desktop and Android only)
