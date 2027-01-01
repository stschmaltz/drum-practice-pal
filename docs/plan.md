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

Ten tables, all owned by `user_id` with row-level security (`song_sessions` from Unit 21, `outside_practice` from Unit 22, `free_sessions` from Unit 23, `free_practices` from Unit 24, `song_lists` and `song_list_items` from After 23; `song_links` from Unit 14 is described in its unit). Files live in Storage at `gp-files/{user_id}/{song_id}.gp`.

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
| 33  | Shuffle                                     | 19, 21     |
| 34  | Recordings for many songs at once           | 14         |
| 35  | Real backing tracks                         | 25, 33     |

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

- Real backing tracks: Unit 35 plays them from YouTube (Shane, 2027-01-01). The written grooves stay for what a video can't do: any tempo, a click locked to the band, a part to read, and no connection. No more are written until Shane has heard these eight; the ones that don't earn their place go
- User-made grooves, chord charts or a change of key
- Human-played drum parts from the Groove MIDI Dataset: in the backlog with what was found on 2027-01-01. That alphaTab doesn't import MIDI rules out nothing, since a script could convert the files once

**Carried forward**

- From 23 Build: `free_sessions.bpm` is checked 30 to 240, and so is the page's BPM. A groove written above 120 (swing at 140) and played at up to twice its home tempo is past 240: its session would be refused by the check and dropped, so the drummer sees "Couldn't save…" and that practice is lost. To reach it: a groove with a home tempo over 120, the tempo stepped past 240, Play for a minute, Pause. This unit's migration loosens the check, or the page stops a groove's BPM at 240
- From 23 Test: with the metronome's volume at 0 the Free practice page counts nothing and says "Volume is at 0, so this time isn't counted." (`FreePractice.silent`). With a groove sounding, a click at 0 is not silence: a drummer playing over the band with the click turned down would read that line and have nothing recorded. To reach it: a groove chosen, the metronome's volume at 0 (or its switch off), Play. `silent` must mean that nothing on the page sounds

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

**What it bets on:** bet 17 in `docs/product-evidence.md` (12 to 16 are the open January stack's).

**Size:** Standard. **When:** the proof on the iPhone can run now; the screen waits for the January stack, which changes the practice tracker, the Songs page and the routes it touches.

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

**Carried forward**

None yet.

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
- Setlists built on jam mode: a song list (After 23) with an order
- An audio file (MP3) as a song's recording, beside its YouTube links: offline, no adverts, any speed. For a drummer who owns the files; the comparison is in Unit 33. Worth designing when Shane has files he would use, or when adverts, refused videos or no connection spoil the shuffle
- Grooves played by real drummers, to read and copy: Google's Groove MIDI Dataset, CC BY 4.0 (credit needed), 503 beats and 647 fills in 18 styles, drums only, none of them famous. A script would convert a chosen few to a readable part. PDMX, some 250,000 MuseScore scores offered as public domain in MusicXML, which alphaTab reads, may hold whole-band ones; whether it has drum kit parts worth playing was not checked, and each score's licence would need checking
- Full track mixer: volumes, and saving per song (per-track mute and Mute all shipped in Unit 16)
- Remember jam speed per song
- Notes per loop
- Custom shortcut and pedal mapping
- MIDI import (quantize drum MIDI into an alphaTab score), only if GP exports turn out to be a hassle
- E-kit input over Web MIDI to score timing (desktop and Android only)
