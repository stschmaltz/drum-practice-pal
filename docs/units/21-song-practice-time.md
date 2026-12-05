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
