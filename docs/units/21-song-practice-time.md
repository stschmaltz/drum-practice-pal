# Unit 21: Practice time for the whole song

## Build

### Walk-through as the users in `docs/product.md`

- **Day one, a song and no loops.** Songs, the song, Tab under Play along, Play (3 taps, as before). The play screen with no loop set is now the whole song on `tab`: two run-throughs and Back, and the overview says "Whole song · 7 min"; Stats has the day, the minutes and the streak. Nothing to press, nothing appears while playing.
- **Missing a piece.** No loops: works (above). No recording: the tab counts. A Spotify or other link: opens outside the app, nothing timed and nothing claimed. **No tab:** every song has a tab today (Unit 18 isn't built), so a link-only song can't exist yet; the tracker lives in `SongPlayer`, inside `SongFileGate`, and a link-only song would log nothing. Carried forward to Unit 18 in `docs/plan.md`.
- **Offline at the jam space.** The tab's whole-song time is queued in the outbox like a loop's session and sent once on reconnect (same mutation, same `useOutboxReplay`). Videos don't play offline, so nothing to time.
- No forced order (whole song and loops are independent), no chore, no new control. Nothing in the unit failed a user; built as written.

### Summary

- New table `song_sessions` (`supabase/migrations/20261205000000_song_sessions.sql`): enum `song_session_source` (`tab`, `original`, `drumless`), `(song_id, user_id)` FK to songs cascading, duration 0 to 86400, speed 0.25 to 2.0, a before-insert trigger refusing a start more than a day ahead and setting `created_at`, a `security definer` after-insert trigger moving `songs.last_played_at` to the session's start when later (Unit 14's `songs_keep_last_played` still caps and never moves it back), RLS select/insert own, `revoke all` then `grant select` and a column insert grant. Types regenerated; `SONG_SESSION_SOURCES` in `src/lib/schema.ts` with a mirror test.
- The tracker's key widened from a loop id to a `PracticeTarget` (loop, or song + source). Records are `TrackedRecord = SessionRecord | SongSessionRecord`. Rules unchanged (30 s minimum, count-ins are gaps, change of target ends the session, main speed wins); `countRepeat` counts loops only; `recordingPhase(playing)` for a video.
- `trackerFeed.ts` (pure): `practiceTargetOf` (recording on show, else loop, else the play screen's tab) and `trackerFeed` (a recording's phase from the video alone, hidden page or not, speed = clamped rate; the tab keeps the hidden-page rule).
- `usePracticeTracker(player, snapshot, loopId, wholeSong?)`; `SongPage` passes `wholeSong` built from `useRecordingStatus(recording.player)` and the source switch (`playAlong`, a video still waited for included). The loop practice screen passes none, so "Show whole song" stays the loop's time.
- Writes: `logSession` / `logSessionOnExit` dispatch on the record's kind to `song_sessions`; everything else (mutation key, outbox entry kind `session`, keepalive count, retry, replay, unsent counting, "Sign out anyway") is shared. `sessionLogged` adds a song session to the every-sessions cache (with its song's title from the cached song row) and refreshes the Songs list when no song or "played" write is pending; a refused song session (`23503`, song deleted) refreshes the songs.
- Reads: `fetchAllSessions` reads both tables to the end (`fetchAllPages`, `uniqueById`), song rows marked `kind: 'song'` with `song:songs!song_sessions_song_fkey(title)`, merged by start with a stable sort.
- Sittings per target; the overview's summary has "Whole song · 12 min", "Original · 8 min" lines beside the loops'. A whole song's session shows no "Practice logged" (Unit 16's rule); its save failures show like a loop's.
- Stats: `StatsSession = LoopStatsSession | SongStatsSession`. Both kinds: totals' time and days, streak and flame (Songs header and the overview summary too), last two weeks, heatmap, where the time went (a whole song by its title; a just-logged one with no cached title falls back to a loop of the same song, else "Other"), most in one day, longest session ("Multi Track · Whole song, Dec 1"), hours badges. Loops only: loop progress (`dailySpeeds` skips), not practised lately (`latestSessionTimes` skips), passes. Empty state copy now says "open a song and play it, or practise a loop."
- Seed: demo user's Groove 120 played along to its YouTube Original (5 and 11 days ago), Multi Track (no loops) played through on the tab (4 and 16 days ago, the 14 minutes the longest session). Days kept clear of the 7, 14 and 30-day edges.
- `tests/e2e/stats.spec.ts` now works its expected numbers out from both tables and checks the longest session is named "Multi Track · Whole song".
- Fixed a date-dependent test on main: `StatsPage.test.tsx` expected today's month among the heatmap's month names, which fails from a month's 1st to its first Monday (it failed today, Dec 5). It now expects the month of this week's Monday, which is the rule.

### Files touched

- New: `supabase/migrations/20261205000000_song_sessions.sql`, `src/features/practice/songSessions.ts` (+ test), `src/features/practice/trackerFeed.ts` (+ test), `src/test/songStatsSession.ts`, this note.
- Practice: `sessionTracker.ts`, `sittings.ts`, `sessionsApi.ts`, `useSessions.ts`, `usePracticeTracker.ts`, `useVisitSittings.ts`, `VisitSummary.tsx` and their tests.
- Song: `SongPage.tsx`, `LoopPracticePage.tsx`, `sessionNotice.ts`, `playerScreen.tsx`; tests `SongPage`, `LoopPracticePage`, `SongOverviewPage`.
- Stats: `totals.ts`, `statsData.ts`, `badges.ts`, `records.ts`, `RecordsList.tsx`, `songTime.ts`, `loopProgress.ts`, `neglected.ts`, `StatsPage.tsx` and tests.
- Other: `src/features/offline/offlineDb.ts` (record type), `src/features/loops/useLoops.ts` (loop delete keeps song sessions in the cache), `src/features/recordings/youTubePlayer.test.ts`, `src/lib/schema.ts` (+ test), `src/lib/database.types.ts`, `scripts/seed.ts`, `scripts/seed-data.ts`, `tests/e2e/stats.spec.ts`, `AGENTS.md` (Whole-song practice), `docs/release.md`, `docs/plan.md` (Unit 18 carried forward).

### Decisions

- **One write path, dispatched on the record.** A new outbox kind or a second mutation would have needed new unsent counting, replay and sign-out handling; the existing `session` kind with a record union needed none. Loop records keep no `kind` so entries queued by earlier builds still read as loops.
- **One tracker per play screen**, not one per source: a change of source is a change of target, and the tab under a recording can never count at the same time (`practiceTargetOf` puts the recording first, a loop left set up on the tab included).
- **No "Practice logged" for a whole song.** The plan says nothing appears while playing; the notice names a loop. Failure and "saved on this device" notices still cover whole-song sessions.
- **The song's title is read with the session** (an embed), not from a third query on Stats, so "Where the time went" and the longest session can name a song with no loops without another wait or error state.
- **Speed of a whole song isn't shown** in the overview's line ("Whole song · 12 min", as the plan writes it), though it is stored.
- **`last_played_at` from the session's start**, as the plan says (a loop's `last_practiced_at` uses the end).
- **Release:** additive; push the migration before the build (docs/release.md), since every session read (the Songs header's streak, Stats, the overview summary) reads the new table, and a whole-song session sent to a missing table is refused and dropped.

### YouTube IFrame API, checked

- The reference (developers.google.com/youtube/iframe_api_reference, read 2026-12-05) has no ad state and no ad event; `onStateChange` "fires whenever the player's state changes" with -1, 0, 1, 2, 3, 5. So whether an ad reports `playing` is not documented. The tracker counts the video's own `playing`; if an ad reports it, an ad's 15 to 30 seconds count. Not filtered (nothing to filter on).
- Nothing in the reference on background tabs or throttling. In the code, `youTubePlayer.ts` passes every state change on whatever the page's visibility (only the clock's poll stops while hidden), and a test now proves a pause, a play and an end are heard while hidden. The events come by `postMessage` from YouTube's frame, driven by the video's own events rather than a timer, and a tab playing audio isn't put under Chrome's intensive timer throttling; unverified on a real background tab (QA focus and Human check).

### Async windows and inputs

- **A recording playing while the page is hidden.** Inputs: the video pauses or ends (state change, heard while hidden) ends the session, sent with `keepalive` since the page is hidden; the page shown again changes nothing (phase stays `sounding`); `pagehide` ends it with `keepalive`; a rate change banks the stretch at the old rate; a `visibilitychange` alone does nothing.
- **A whole-song tab session while hidden.** As loops (D3): hiding stops it and logs with `keepalive` if long enough.
- **Source switch mid-session** (Original to Drumless, recording to Tab): the target changes in the render the switch draws; the old session ends (logged or dropped), the sitting is recorded under its source's name. The recording player is disposed with its frame; `useRecordingValue` unsubscribes, so a late event from the old frame changes nothing.
- **Loop set or left on the play screen while playing:** target change in the same render as the speed (one effect), so the loop's session ends at its own speed and the whole song's opens at the tab's.
- **Screen unmount / another song** (`SongPlayer` keyed by song id): the open session goes through `logSessionUnobserved`; the sitting through `useSittingRecorder`'s layout cleanup.
- **The video started before `SongPlayer` mounts** (the tab's file still downloading): that time isn't counted; the session opens on the first render with the player. Known gap below.
- **A whole-song log in flight with the song deleted elsewhere:** `23503` is `loopGone`; the Songs list is read again.
- **A song session logged before the every-sessions cache has the song's title:** shown under "Other" in Stats until the refetch that `sessionLogged` starts lands.

### Known gaps

- A link-only song (Unit 18) would log nothing: the tracker is inside `SongFileGate` (carried forward).
- Video time before the tab's file and settings are in, or after the file failed to load, isn't timed (same cause).
- An ad inside or before a video may count (see above).
- The tab's whole song used to log nothing on the play screen; now a stop of 30 seconds there is a session, so the Stats numbers of anyone who jammed will grow from this build on (intended).
- No `tests/db` for the new table yet (RLS, grants, checks, cascade, trigger): left to Test, per the unit's Test focus. The migration was applied with `db:reset` and the seed's inserts went through the trigger.
- No e2e for a whole-song session or the overview's line at each size, nor for a recording session against the stub page: left to Test.

### Manual verify

1. `npm run db:reset`; sign in as `demo@drumpal.test`. Stats, All time: Multi Track is in "Where the time went", and Records' longest session reads "Multi Track · Whole song, …".
2. Open a song, Tab, play a minute with no loop set, pause, Back: the overview says "Whole song · 1 min". `select * from song_sessions` has one `tab` row; the song is first in Songs (recently practised).
3. Play a loop for 40 s, Exit loop, let the song play 40 s more, pause: one `practice_sessions` row and one `song_sessions` row.
4. Groove 120, Original: play the video a minute, switch the browser to another tab for a minute while it plays, pause it from the other tab's audio control or come back and pause: one `original` row of about two minutes (sent with keepalive if paused while hidden).
5. DevTools offline, play the tab's whole song 40 s, pause: "Practice saved on this device"; back online, one row.

## Test

### Added

- **`tests/db/song-sessions.test.ts`** (new, 32 tests): the app's upsert for each source with `created_at` from the server; a retry under one id adds nothing; the keepalive request as `keepaliveInsert` builds it logs once and moves the song; a deleted song answers 23503 (upsert, and in the keepalive response's body). Grants: `created_at` refused (42501), server clock for the service role too, no update, no delete, `anon` gets nothing. RLS: another user reads nothing and no error says the song exists; logging to another user's song is refused as yourself (the `(song_id, user_id)` key) and as its owner (the policy); another user's session id changes nothing of theirs. Checks: a day exactly and a second more, a negative duration, speed 0.25 / 2 / 0.24 / 2.01, a source that isn't one of the three (`spotify`, 22P02), 23 hours ahead and long past accepted, more than a day ahead refused for the user and the service role. The `last_played_at` trigger: an unplayed song moves to the start; an older session logged later (a replay) never moves it back; an "opened the recording" stamp later than the session is kept; a later session moves on from an earlier stamp; a start ahead of the clock moves it to now at most; only the session's own song moves. The cascade with the song (and nobody else's), and Stats' read (`SONG_SESSION_WITH_SONG_SELECT`) with the song's title, owner only, in start order.
- **`tests/e2e/song-practice.spec.ts`** (new, 3 tests x phone, tablet, desktop):
  - The tab's whole song with a one-bar count-in: 3 s logs nothing (minimum lowered to 5 s), 3 s more logs one `tab` session of the two together at 100%, with no count-in time in it; no loop session, no "Practice logged"; `last_played_at` is the session's start, while opening the tab moved nothing; the overview says "Whole song · N s" and "Streak: 1 day"; the Songs list has the song first, also after a reload.
  - Loop to whole song and back while playing (Exit loop with the song playing on; "Play loop" over the whole song): one session of each kind at each switch, the whole song's starting where the loop's ended; the overview has "Verse: …" and "Whole song · …" lines; "Show whole song" on the loop's practice screen counts to the loop only.
  - Against the stub YouTube page: a half-speed play paused on the video's own control is one `original` session at 0.5; played on with the page hidden, hiding logs nothing and the pause logs the whole stretch (hidden time in it) with `keepalive`; a switch to Drumless while the Original plays ends the Original's; the Drumless's own time ends at the switch to Tab; the tab's whole song keeps the hidden-page rule (hiding logs it with `keepalive`, five seconds hidden count nothing, the time after coming back is its own); the overview has a line per source in order. `recordSentSessions(page, table)` in `practicePage.ts` now takes the table (`song_sessions` here; loops' by default).
- **`tests/e2e/offline.spec.ts`** (1 test x 3): offline, the tab's whole song is "saved on this device" with one outbox entry, survives a reload offline, and reaches the server once on reconnect as one `tab` session; a reload online sends nothing again.
- `practicePage.ts`: `songSessionsOf(user)`, `songSessionCount(user)`.
- **`SongPage.test.tsx`**, "practice time on a recording (21 Test)" (4): a minute of the Original through `FakeRecordingPlayer`, 40 s at half speed then 20 s at full, is one `original` session at 50% and shows no notice; a video only made ready, or played under the minimum, logs nothing; a switch to Drumless ends the Original's session, the old player is let go of (no listeners), its late play and pause log nothing, and the Drumless's time is its own; leaving the screen with the video playing logs it once and the player's later events log nothing.
- **`usePracticeTracker.test.tsx`**, "the whole song (Unit 21)" (+6): under StrictMode a minute of the tab and of a video are each one session sent once; a video playing through hidden and shown again is one session sent by the page (no keepalive); `pagehide` while a video plays hidden sends it with keepalive, once, and the unmount after sends nothing; a loop left set up on the tab under a playing video counts nothing to the loop; the tab playing on as the switch goes to a video ends the tab's session there.
- **`useSessions.test.tsx`**, "a whole song's session (Unit 21)" (7): `sessionLogged` adds it to every session once, named by the cached song row (or `song: null` with none cached), refreshes the songs and leaves the loops and loop histories alone, and leaves the songs alone while a song write or a "recording opened" write is pending; `sessionLoopGone` for a song reads the songs again, not the loops; `useLogSession` sends it to `song_sessions` and takes 23503 as "gone" with nothing added.
- `practice.spec.ts`: "a short go is not logged, and jam mode never is" renamed "… on a loop or on the whole song" (the play screen's whole song is logged now; the test still holds, 3 s being under 30).

### Each fails without its code

Broken briefly and restored: dropping both `song_sessions` triggers (7 db tests fail: last_played_at, created_at, the start-time check); a recording's phase following the hidden page (the e2e recording test, 3 hook tests); `practiceTargetOf` with no tab target (the three e2e tests about the whole song, the offline one included); a loop put before a recording in `practiceTargetOf` (the hook test for a loop under a video); `useRecordingValue` not unsubscribing (the page's switch test); `sessionLogged` / `sessionLoopGone` without the song's title and the songs refresh (3 `useSessions` tests).

### Checklist rows covered

- Interleavings: a source switch, Exit loop, "Play loop", leaving the screen and `pagehide` each during an open session; late events from a disposed recording player after a switch and after unmount; StrictMode's double mount; a song write or a "recording opened" write pending as a session is logged; a song deleted with its session in flight (`loopGone`, db and hook).
- Gates: the unit adds no control. Round trips: the video's rate is stored as sent (0.5, 0.75) and the tab's as its ratio.
- Not tested at page level under StrictMode: `SongPage.test.tsx`'s engine mock doesn't load under it (noted there before), and the tracker lives with the tab's player; the hook's StrictMode tests stand for it.

### Bugs found

None.

### Results

`npm run check` green (174 files, 7310 tests). `npm run test:db` green (345). `npm run e2e` green: 714 passed, 75 skipped (the specs' own size-bound skips), 0 failed.

## QA

Run against local Supabase (`db:reset`, seed) and a `--mode development` build on 4173, at 390x844, 820x1180 and 1440x900 (Chromium). The Unit 21 specs (`song-practice.spec.ts`, `stats.spec.ts`) were run first, 48 passed. Then a temporary QA spec (deleted afterwards) ran seven scenarios at each size, 21 passed. Recordings used the stub YouTube page and player API from `recordingsPage.ts`. Screenshots are in `docs/units/21-shots/` (`<scene>-<phone|tablet|desktop>.png`).

### Acceptance criteria

| Criterion                                                                                                                                                      | Result            | Evidence                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                       |
| -------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| The tab's whole song for a minute logs one `tab` session of the right duration and speed. A short go is kept and added to. A count-in adds no time             | Pass              | Q3 used the real 30 s minimum: Groove 120 played to its end logged one `tab` row of 32 to 33 s at 1.0, and a second run-through logged a second row. The overview read "Whole song · 1 min 4 s" (phone 1 min 5 s). The short-go and count-in cases are in `song-practice.spec.ts`, green at all three sizes                                                                                                                                                                                                                                    |
| A YouTube Original or Drumless logs its source. A pause or a source switch stops its time. A hidden page doesn't stop it. A Spotify or other link logs nothing | Pass              | The spec covers rate, pause, switch and hidden page. QA added two cases. An ended video (state 0) logged its 3 s and nothing more, even though the stub kept posting "playing" ticks with no event. A Spotify Original opened `open.spotify.com` in a new tab and logged no row                                                                                                                                                                                                                                                                |
| A loop and the whole song each log under their own kind. "Show whole song" counts to the loop                                                                  | Pass              | Spec, plus Q7: Verse 3 s as a loop row, then Exit loop and 3 s more as a `tab` row starting after it, then an `original` row                                                                                                                                                                                                                                                                                                                                                                                                                   |
| Offline, a session queues and reaches the server once, also after the page was closed offline                                                                  | Pass              | Q6: offline, play, pause showed "Practice saved on this device. It's logged when you're back online." The page was then closed, the connection came back and a new page opened: exactly one row arrived, and nothing more after 3 s                                                                                                                                                                                                                                                                                                            |
| Stats, the streak and the overview count whole-song time. Loop-only sections are unchanged. Every number checks against the seed rows                          | Pass              | I totalled the demo user's rows independently (a script over both tables, local days). All time: 2 h 47 min, 23 days, Groove 120 2 h 2 min, Multi Track 23 min, Tempo Change 22 min. The last two weeks' daily minutes match. Most in one day is Dec 1, 14 min, which is a whole-song-only day. Longest session is "Multi Track · Whole song, Dec 1" at 14 min. The 7-day streak Nov 29 to Dec 5 runs through Dec 1, a day with only whole-song play. Loop progress and "Not practised lately" list loops only. All of it agrees with the page |
| Logging a whole-song session moves the song up "recently practised"                                                                                            | Pass              | Spec, plus the seed: Multi Track's `last_played_at` is its Dec 1 session, and the list order (Groove 120, Tempo Change, Multi Track) matches the latest times                                                                                                                                                                                                                                                                                                                                                                                  |
| The migration is additive                                                                                                                                      | Pass (by reading) | A new enum and a new table only. Nothing existing is altered                                                                                                                                                                                                                                                                                                                                                                                                                                                                                   |

### QA focus

- **A video played on with the tab in the background, then paused or ended:** the spec covers a pause while hidden, which sends with keepalive and includes the hidden time. An ended video stops time (Q2).
- **The switches:** Q4 switched rapidly between Original, Drumless and Tab, seven switches 250 ms apart with the video playing. No stray rows were logged (all were under the minimum) and the console stayed clean. The tab's time ended cleanly at a switch to Original. Space with the Original on show left the tab's player `ready`: it didn't start the synth under the video.
- **A long run-through:** Q3 above, at the real minimum.
- **A phone locked mid-song:** this is the spec's hidden-page case. Tab time stops and is sent with keepalive. A video's time stops only on its pause, which iOS makes at lock.
- **Offline then online:** Q6. Also a slow network: song_sessions POSTs were delayed 4 s and Back was pressed straight after the pause. The overview summary still showed the sitting, and exactly one row landed.
- **The song deleted on another device mid-session:** Q5. The insert was refused (409/23503, one console line for the failed resource), and the page then showed "Song not found … Go to Songs". The outbox was empty and Sign out stayed enabled. Nothing is left hanging, and the session is lost along with its song, which is right.

### Product walk

- Day one, a tab and no loops: Songs, the song, Tab, Play, the same 3 taps as before. Coming back shows "Whole song · …" and the streak (shot `overview-after-two-run-throughs`). Nothing appears while playing. No chore was added.
- A song with only a Spotify link: it opens Spotify, nothing is recorded and nothing on screen claims otherwise (`overview-spotify-original`).
- Twenty songs kept and no loops: the seed's Multi Track (no loops) shows in "Where the time went" and "Longest session". Its Songs card still says "No loops yet", and its overview says nothing about the 23 min it was played. That matches the plan (question 3: Stats answers it), so it is not logged as an issue.
- The overview summary covers the last play-screen visit only. After a loop and the whole song, and then a separate visit to the Original, it shows just "Original · 3 s". This is Unit 16's per-visit rule, and the earlier visit's lines were shown when the user came back from it.

### Issues

1. **Minor: "Whole song" is now two different things.** Users can name a loop "Whole song", and the seed has one on Groove 120, marked mastered. Unit 21 uses the same words for the tab's whole-song sessions. On Stats, Loop progress lists the loop "Whole song" (Groove 120, mastered) while Records says "Multi Track · Whole song" for a whole-song session. On an overview, a sitting with both would show "Whole song: 21 min, 100%" for the loop and "Whole song · 7 min" for the tab. Repro: seed, Stats, All time; then on Groove 120, play its "Whole song" loop and then the tab with no loop, and press Back. Suggestion: a distinct label for the tab's time (for example "Tab · whole song" or "Played through"), or rename the seed loop. This is a naming decision for Build/Shane rather than a cosmetic fix, so I left it.
2. **Minor: a video that buffers splits the session.** Buffering (state 3) is "not playing", so a stall after 30 s or more of play logs the stretch so far, and the rest becomes a new row. Repro: Original, play, post state 3 for 2 s mid-play, then state 1, then pause. This gives two rows where there was one sitting (Q2 at every size). The time is right, since buffering isn't counted. Only the row count and "Longest session" are affected, and on flaky jam-space Wi-Fi a 4-minute song can become several rows. It follows the tracker's rule that a stop logs, as a loop's Pause does (the 09 open question on grouping sittings). Possible fix: treat buffering as a gap, like a count-in, rather than a stop.

No blockers, no majors, no cosmetic fixes made.

### Human check (from the plan)

- At the kit: play a song through on the tab and along to its Original, then check that the overview and Stats read right.
- On an iPhone: lock the phone with the video playing. The video should stop, and one session should be logged with no time after the lock.
- On a laptop: a real YouTube video in a background tab, then paused from the browser's media control or left to end. One `original` row should include the background time (only stubbed here). Also whether an advert reports "playing".

### Results

`npm run check` green (174 files, 7310 tests). The temporary QA spec was removed. Nothing committed.

**Verdict: PASS.**

## Readability

No behaviour change. The unit's code already followed the loop-session code it extends closely; the changes are small.

### Changes

- `sessionTracker.ts`: `recordRepeats(record)` (0 for a whole song). `tallySitting` in `sittings.ts` used it in place of a `'repeats' in record` test, so passes are read by the record's kind like everything else.
- `useVisitSittings.ts`: `songPractised(songId, source)` beside `loopPractised`, so the "what is practised and its name" pair is built in one module; `SongPage`'s `practisedOn` calls it and no longer imports `songSourceName`. The ref's comment says "what is being left", not "the loop".
- `useSessions.ts`: `sessionLoopGone` renamed `sessionTargetGone`: it now reads the songs or the loops by the record's kind (callers, tests and a `SongPage.test.tsx` comment follow). The result value stays `loopGone`, the name AGENTS.md and earlier notes use.
- `usePracticeTracker.ts`: the comment over the tracker's effect says why `wholeSong` is taken apart into its fields and built again (a new object at every render of the screen).
- `records.ts`: the longest session's `of` comes from a small `sessionOf(session)` rather than a ternary nested in the returned object.
- `totals.ts` / `badges.ts`: `LoopDated` and `BadgeInput.sessions` are `Pick`s of `LoopStatsSession` and `SongStatsSession` rather than hand-written object types, so they follow the session types.
- `RecordsList.tsx`: the `@/` import before the relative ones, as elsewhere.
- Prettier on this note (QA's table had left `npm run check` red at the start of this stage).
- `AGENTS.md`, Whole-song practice: `recordRepeats`, `songPractised` and `sessionTargetGone`.

### Left as is

- `logSession` / `logSessionOnExit` branch on the record's kind twice each; a shared `{ table, row }` helper would lose supabase-js's per-table typing of the row.
- QA's two minor issues (the words "Whole song", and buffering splitting a video's session) are naming and behaviour decisions for Review and Shane.

### Results

`npm run check` green before (after formatting this note) and after: 174 files, 7310 tests. `npm run e2e` after, on a fresh build (`E2E_PORT=4183`, since a preview server from an earlier session was up on 4173): 711 passed, 75 skipped, 3 failed in specs this stage doesn't touch (`count-in.spec.ts` twice, `auth.spec.ts` once, one an `AuthRetryableFetchError` creating the test user under load); `count-in.spec.ts` and `auth.spec.ts` run again alone: 77 passed, 4 skipped, 0 failed.
