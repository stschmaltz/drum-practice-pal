# Unit 23: Free practice

## Build

### Walk-through as the users in `docs/product.md`

- **Day one.** With a song: nothing about songs changes; one more item in the nav. With no songs at all (this unit's own day one): Songs' empty state has "Or start with free practice" beside the upload, or the nav's Free practice (1), Play (2): a click at 120 in 4/4 and the first day of a streak. Stats' empty state names it too. Two taps, as the plan counts.
- **Missing a piece.** No songs, no loops, no recordings: the page needs none. No earlier free session: 120 in 4/4. No settings on the device: the defaults, with a line saying so when the read failed. A drum track, a tab, a link: none is assumed anywhere.
- **Offline at the jam space.** The click score is inside the page's own code and the sounds are precached, so the page opens and plays with no request; the session is "saved on this device" and sent once on reconnect, through the same outbox and replay as a loop's. Offline with no settings cached, it opens on the defaults and keeps playing when they arrive.
- No forced order (nothing here waits on a song, a loop or a name), no chore (nothing to log, confirm or set up; the time is recorded by itself), no new step before sound. Nothing in the unit as written failed a user. Two places where what was built differs from the plan's wording are under "Choices for Shane" (one click score, and what a BPM is in 6/8); the unit was built, not stopped, because both follow the plan's intent.

### Summary

- **Table** `free_sessions` (`supabase/migrations/20261206010000_free_sessions.sql`): `id, user_id, started_at, duration_seconds (0 to 86400), bpm (30 to 240), beats_per_bar (1 to 32), beat_unit (1, 2, 4, 8, 16, 32), created_at`; a before-insert trigger refusing a start more than a day ahead and setting `created_at`; RLS select/insert own; `revoke all`, `grant select`, a column insert grant; no update or delete. Types regenerated; limits mirrored in `src/lib/schema.ts` with a test against the SQL.
- **Tracker.** `PracticeTarget` grows `{ kind: 'free' }`. Play time is banked per setting: a speed as the percent shown (unchanged), a click by its whole BPM and meter (`settingKey`), so 60 s at 105 then 10 s at 106 is 105 (both are "88%" of the click score's 120; the coordinator's correction from Copilot's plan review, built this way from the start and pinned by tests). `FreeSessionRecord` carries the BPM and meter most of it was played at, the later on a tie. `freePhase`: the player's status alone, hidden page or not.
- **One write for three kinds.** `logSession` / `logSessionOnExit` send a free record to `free_sessions` through the same mutation key, outbox kind, keepalive count and replay (`sessionWrite` picks the table). `sessionLogged` adds it to every-session's cache and touches no loop or song list.
- **The page** (`/practice`, lazy): `FreePracticePage` (settings gate, latched) and `MetronomePanel`: beat display, meter (`SegmentedControl`), BPM stepper (±5, ±1, tap to type), Tap, Play/Pause, metronome volume, "Metronome sounds", today's line, the idle line, session notices, shortcut list. `usePlayer` over the click score; BPM is the speed ratio, meter the range.
- **Idle stop:** an hour (Shane's call, via the coordinator mid-build; the plan had 45 minutes). `useIdleStop` pauses the click and the page says "Paused after an hour. Press Play to carry on."; the tracker counts nothing past the deadline.
- **Stats:** `kind: 'free'` in `useAllSessions()` and `StatsSession`; counted in everything about time; a "Free practice" row in "Where the time went"; the longest session can be "Free practice"; loop-only modules skip it. A test per module.
- **Elsewhere:** nav item, Songs' empty-state link, Stats' empty-state link and copy, shortcut overlay rows per screen, seed data, release note, AGENTS.md.

### What the platforms allow, checked

- **alphaTab plays a score whose element is hidden: yes.** In its source (`alphaTab.core.mjs`, 1.9): `_internalRenderTracks` generates and loads the MIDI whatever the renderer does; `playerReady` needs only the soundfont and the MIDI; cursor placement returns early when a bar has no bounds (`_cursorUpdateBeat`: `if (!cache) return`, `if (!beatBoundings) return`). The one thing it waits for is an element with no size (`container.isVisible` is `offsetWidth || offsetHeight || getClientRects().length`), so the score's element has a real width inside an `sr-only`, `aria-hidden`, `inert` box. Proved in Chromium by `tests/e2e/free-practice.spec.ts` at all three sizes: the player becomes ready, plays, and reports positions every 10 ms from which the beats 1, 2, 3, 4, 1 are shown in order. Only one bar is ever laid out (`initialVisibleBars`).
- **The synth keeps sounding in a background tab: by its source, yes; not seen on a real one.** Samples are pulled by the audio worklet (the audio thread) and answered by the synth's worker through messages; there is no timer in that path (the one `setInterval` in the file is the backing-track `<audio>` output, which the app doesn't use). Message handlers aren't throttled in a background tab, and a tab that is audible isn't frozen by Chrome. Earlier units say the same of loops ("the synth would keep sounding in a pocket"). Playwright can only emulate `visibilityState`, which the e2e does (time counts, nothing is logged at the hide, the pause while hidden goes with `keepalive`). A real background tab for ten minutes is in the plan's QA focus and in Open human checks.
- **A locked iPhone stops it: not checked** (no device). In Open human checks.
- **The click score is built at build time**, not from alphaTex in the browser. Why: the player has one way in for bytes (`loadScore`, Guitar Pro importers only; checklist 5, "a second entry point that skips validation"), and a committed `.gp` goes through it unchanged, where alphaTex in the browser would need a second entry point on the engine. The file is 30 kB (17 kB gzipped), inlined into the page's lazy chunk as a data URL, so it needs no request, no precache entry, no loading state and no load error of its own. `tests/unit/click-score.test.ts` reads the committed file back through alphaTab and fails if it and `clickScore.ts` drift (sections, meters, tempos, bar lengths, rests only, and "what `npm run click-score` would write today").
- **Start latency:** in headless Chromium the first sample is heard about 1.1 s after the status says "playing" (measured: first `position` at 1162 ms). The beat display stays empty until then, since it follows the sound; the tracker counts from "playing", as for songs.

### Files touched

- New: `supabase/migrations/20261206010000_free_sessions.sql`; `src/features/freePractice/` (`FreePracticePage.tsx`, `MetronomePanel.tsx`, `BeatDisplay.tsx`, `BpmStepper.tsx`, `clickScore.ts`, `click.gp`, `clickScoreFile.ts`, `freeTempo.ts`, `tapTempo.ts`, `clickBeat.ts`, `idleStop.ts`, `freeSetting.ts`, `freePlayer.ts`, `useClickBeat.ts`, `useIdleStop.ts`, `useFreePracticeShortcuts.ts`, and tests `FreePracticePage.test.tsx`, `freeTempo.test.ts`, `tapTempo.test.ts`, `freePracticeLogic.test.ts`, `seedData.test.ts`); `src/features/practice/freeSessions.ts` (+ test); `src/test/freeStatsSession.ts`; `scripts/generate-click-score.ts`; `tests/unit/click-score.test.ts`; `tests/db/free-sessions.test.ts`; `tests/e2e/free-practice.spec.ts`, `tests/e2e/freePracticePage.ts`; this note.
- Practice: `sessionTracker.ts`, `trackerFeed.ts`, `usePracticeTracker.ts`, `sessionsApi.ts`, `useSessions.ts`, `songSessions.ts` and their tests.
- Stats: `totals.ts`, `songTime.ts`, `SongTimeBars.tsx`, `records.ts`, `RecordsList.tsx`, `badges.ts`, `loopProgress.ts`, `StatsPage.tsx` and every module's test.
- Shell and shared: `App.tsx`, `lib/routes.ts`, `shell/navItems.ts`, `shell/AppShell.tsx`, `library/LibraryPage.tsx`, `shortcuts/shortcuts.ts`, `shortcuts/ShortcutOverlay.tsx`, `player/PlayerControls.tsx` (`VolumeSlider` and `MetronomeVoiceControls` exported, `PlayPauseButton` takes `onToggle`), `loops/PracticeSpeed.tsx` (`TapToType` exported), `components/styles.ts` (stepper classes moved there), `index.css` (`--text-beat`), `env.d.ts`, `loops/useLoops.ts`, `song/SongPage.tsx`, `song/sessionNotice.ts`, `song/playerScreen.tsx`, `lib/schema.ts`, `lib/database.types.ts`.
- Scripts, seed, tests, docs: `scripts/seed-data.ts`, `scripts/seed.ts`, `package.json` (`click-score`), `tests/db/helpers.ts` (`PG.NOT_NULL_VIOLATION`), `tests/e2e/practicePage.ts`, `tests/e2e/stats.spec.ts`, `tests/e2e/design.spec.ts`, `tests/unit/designTokens.test.ts`, page tests that serve the session tables, `AGENTS.md`, `docs/release.md`, `docs/plan.md` (the idle stop's hour, by the coordinator's script; Accepted 21.1; one Open human checks row).

### Decisions

- **One click score, a section per meter**, not a score per meter as the plan words it. A change of meter is then `setRange` (alphaTab moves to the new range's first bar by itself and playback never stops), where a score per meter is a load: a stop, a wait, a restart outside the tap, and a gap the tracker would have to treat specially. The plan's requirement ("carries on in the new meter with no stop to undo") is met more simply this way. Sections are 480 clicks long so the loop's seam comes once in four minutes at 120.
- **Play/Pause is start and stop**: Pause calls `player.stop()`, so Play always begins on beat one of a bar. A metronome that resumes on beat three of a bar nobody remembers is wrong for an exercise.
- **The setting is derived until touched**, then the page's own. No wait for a fresh sessions read before Play (two taps to sound must not hang on a read), and no switch under a drummer when a late read lands.
- **No "Practice logged" line**; today's line moves when a session is logged. A failed or waiting log is said by the shared `SessionNotice`.
- **The limit on what counts is a value the tracker reads** (`countsUntil`), not a session ended from a timer: a late timer can't over-count, and the tracker stays the one owner of the session.
- **The volume and the sounds change this player only**, as on a song's screens: Settings owns the saved ones.
- **The sidebar** got tighter gaps in a short window and scrolls itself. Four nav items made it 417 px tall, 27 more than a phone on its side, which made every page there scroll by 21 px, the practice screen included.
- **`isLoop…` helpers** replace every "not a song's, so a loop's" test (`isLoopSessionRecord`, `isLoopSession`, `isLoopStatsSession`): with three kinds that test is wrong, and the compiler found each place.

### Accessibility, by criterion (checklist 5, "requirements that come with the kind of feature")

- 2.1.4 Character Key Shortcuts: the page's only character key is `?`, through `resolveShortcut`, so the device's "Single-letter shortcuts" switch turns it off; Space and the arrows stay. Tested in `shortcuts.test.ts`.
- 1.4.1 Use of Color: beat one is a diamond, the others circles; the current beat is filled.
- 2.2.2 Pause, Stop, Hide: the beat display starts on the user's Play, stops with Pause, and never animates. It is `aria-hidden`: it changes several times a second.
- 2.2.1 Timing Adjustable: the idle stop ends nothing and loses nothing; one press of Play carries on, and it is said in a `role="status"` region that is on the page from the start.
- 4.1.3 Status Messages: a key's tempo change is said ("125 BPM") through `announcementText`.
- 2.5.8 / the app's 44 px rule and focus rings: `design.spec.ts` audits the page idle, playing, paused by itself and with its sounds open, at the three sizes, at 320 x 568 and at 844 x 390.

### Async windows and inputs

- **The player loading** (alphaTab's chunk, the score, the sounds). Play: off (`canPlay`), and Space does nothing. BPM, meter, Tap, volume: on (`canChangeOptions`); the service keeps the speed and range and applies them when the ticks are in. Leaving the page: the mount is aborted, the engine destroyed. A failure: the page's own alert, every control off.
- **Settings read before the player opens.** Offline with none cached: opens on the defaults at once. The read arriving after the player opened (reconnect): not applied (read once at mount) and never unmounts the player (`opened` latch; tested).
- **The sessions read that says where the page opens.** Lands before any touch: the BPM and meter move to the last session's. A change of BPM or meter, or Play, before it lands: the page's setting is its own from then; the late answer changes nothing (both tested with the read held).
- **Play pressed, the engine not yet "playing"** (and then about a second before sound). Pause: `stop()` with the halt latched, as on a song. BPM or meter: live properties. The beat display: empty until the first position.
- **A change of meter while playing.** `setRange` moves alphaTab to the new section. Positions posted before it are outside the new range and dropped by the service (`isOutsideRange`), so the beat display never shows a beat of the old meter's bars; the tracker banks the stretch so far under the old BPM and meter in the same effect run.
- **Two presses before a render** (step, arrow key held): each works from the setting as it stands (functional update; the keys from `shownBpm`); tested with two clicks in one `act` and a repeated keydown.
- **The idle timer.** A press: the deadline moves; the timer re-checks the clock when it fires and re-arms. Pause by hand: the timer is cleared, and a late one finds the click not running and does nothing. The page left: timer and listeners removed. The page frozen or the laptop asleep: the timer is late, `visibilitychange` / `pageshow` ask again, and the tracker's `now` is capped at the deadline (tested: five hours late is still an hour). The stop's "ready" arrives a render after `stop()`: `soundingSince` is kept until the next start, so the tracker's limit is still that run's.
- **A session being logged** (pending, offline, keepalive): the shared machinery of Units 09, 11, 20 and 21. Another session ending meanwhile, the page hidden, the page left, the route changed, sign-out: each as for a loop's session; `usePracticeTracker.test.tsx` has the free cases (hidden then paused, `pagehide`, unmount, offline then online, StrictMode, replay of a left-over entry).
- **A metronome sound changed mid-click** (the shared disclosure): the engine rebuilds its MIDI and restarts unseen, as on a song. Not exercised on this page in e2e (see gaps).
- **The typed BPM field open.** Space is a space (typing focus); a click on Play blurs the field, which commits, then toggles.

### Known gaps

- **Three test files can't run in this worktree** and fail before and after this unit's changes: `tests/unit/sweep-cli.test.ts`, `src/features/player/alphaTabEngine.metronome.test.ts`, `alphaTabEngine.cymbals.test.ts`. Each reads `node_modules/…` under the working directory (`tsx/dist/cli.mjs`, the Sonivox soundfont), and this worktree has no `node_modules` of its own (it resolves the repository root's). `npm ci` here was refused by the permission system, so they were not run. Everything else in `npm run check` is green.
- **The migration was applied to the shared local stack with `psql`**, not `supabase migration up`: that command refuses in this worktree because the stack already has Unit 22's migration (`20261206000000`, from another worktree), which this branch lacks. The version was not recorded in `schema_migrations`, so the other worktree's CLI is not disturbed. `database.types.ts` was regenerated from that stack and Unit 22's `outside_practice` table taken out by hand; CI regenerates from this branch's migrations alone and should agree.
- **Migration order with Unit 22:** this unit's version is `20261206010000`, later than Unit 22's. If Unit 23 merges first, Unit 22's migration needs a later version before it merges (written into `docs/release.md`).
- **The seed was not run** (the stack is shared). `tests/e2e/stats.spec.ts`'s seed-user test now expects free sessions and fails with "run npm run db:seed" until the stack is reseeded; `tests/db/seed.test.ts` was not run either. A throwaway-user spec covers the same sums with free sessions.
- No e2e for offline (the service worker case) or for a real minute at the real 30-second minimum: left to Test. (Both written there.)
- No page-level StrictMode test (the engine mock doesn't load twice, as noted in Unit 19); the tracker's StrictMode case is on the hook.
- A phone of 360 x 640 scrolls by about 50 px and one of 320 x 568 by about 110 (the "Metronome sounds" row is below the fold); 667 x 375 on its side by about 4. The sizes in the acceptance fit.
- A metronome volume of 0 in Settings opens the page silent, and silent time counts; the slider shows it. (No longer: fixed in Test, bug 1.)
- A real background tab, a sleeping laptop, an iPhone, Safari and how the click sounds are all unverified (Open human checks, row 23).
- `free_sessions.bpm` is checked 30 to 240. Unit 25's grooves at a home tempo over 120 could pass 240 at double speed; its migration would loosen the check.

### Manual verify

1. Apply the migration (`npm run db:reset` on a stack of your own), `npm run dev`, sign in, Free practice in the nav: 120, 4/4, four marks, Play enabled within a few seconds.
2. Play: the click, the number counting 1 to 4 with beat one a diamond in orange. −5, +1, type 96, Tap four times: the click follows at once. Choose 6/8: six marks, the click carries on.
3. Play a minute, Pause: "Today: 1 min of free practice". `select * from free_sessions` has one row with the BPM and meter most of it was played at. Reload: the page opens there.
4. Play, switch to another window for a minute, come back, Pause: one row with all of it.
5. In the console, `window.__drumPalFreeIdleMs = 10000`, reload, Play and touch nothing: after ten seconds it pauses and says "Paused after an hour. Press Play to carry on."
6. DevTools offline, Play 40 s, Pause: "Practice saved on this device…"; online again, one row.
7. Stats: the time, days and streak count it; "Where the time went" has "Free practice"; with only free practice there is no empty state.

### Results

- `npm run check`: typecheck, lint and format clean; Vitest 177 files and 7,559 tests pass, and the three environment-bound files above fail (2 suites that can't read the soundfont, 29 tests that can't start `tsx`), so the command itself exits 1 in this worktree.
- `npm run build` passes (the page's lazy chunk is 53 kB, 25.5 kB gzipped, the click score in it).
- `tests/db/free-sessions.test.ts`: 39 pass against the local stack (run alone; `npm run test:db` whole was not run, since its seed test replaces the seed users).
- `npm run e2e` on port 4323: 733 passed, 77 skipped (the specs' own size-bound skips), 3 failed: the seed-user Stats test at each size, on its new line "The seed user has no free practice sessions (Unit 23): run npm run db:seed". `free-practice.spec.ts` (6 tests) and the Free practice audit in `design.spec.ts` pass at phone, tablet and desktop.

### Choices for Shane (each built as the default; each can be overruled)

1. **What a BPM is in 6/8 and 7/8.** Built: clicks a minute, the click being an eighth note, so 120 in 6/8 is 120 clicks and Tap sets what you tap. Other ways: quarter notes a minute as a tab counts it (the click would be twice the number shown, and tapping along would double it), or a dotted-quarter pulse in 6/8 (two accents a bar). The stored `bpm` means the built one.
2. **One click score, and a change of meter starts the new bar at once.** Built: the meter changes on the press, from beat one of the new meter, mid-bar if need be. Other way: wait for the bar to end (later to react, more to build).
3. **Pause goes back to beat one.** Built: Play always starts a bar. Other way: resume where it stopped.
4. **Where the page opens is not waited for.** Built: it opens at once from what the device holds; a read that lands later moves the BPM only if nothing was touched. Other way: wait for a fresh read before showing the BPM (right on a second device, at the cost of a wait before Play).
5. **"Free practice" is ranked among the songs in "Where the time went"** by its time, and the bars scale to it when it is the longest. Other way: always the last row before "Other".
6. **The idle stop counts presses on the app's page only.** A drummer working from a lesson in another window for over an hour without touching the app is paused at the hour. The app can't see other windows; the other ways are a longer limit or none.
7. **Volume and sounds changed here are not saved to the account** (as on a song's screens). Other way: save them, which would also change them for songs.
8. **Small things:** beat one's number is orange; nothing is shown in the number's place while stopped; Tap averages the last five taps; Stats' empty state gained a "Free practice" link beside "Go to Songs"; the sidebar is tighter in a short window on every page.

## Test

### Summary

Tests for every acceptance criterion and for the checklist's classes, written from two lists: Build's "Async windows and inputs", and the ways the page could record practice that didn't happen (`docs/product.md`, The numbers have to be true; checklist 5, "Practice recorded that didn't happen"). Trying to make it record what didn't happen found two ways that worked, and the e2e Build left for this stage found a third bug, in the engine. All three were a few lines each and are fixed here, each with the test that failed first. A fourth is logged, not fixed.

**App code changed by this stage** (30 lines added and 7 taken out in six files, comments included; Review should read them as it reads Build's):

- `sessionTracker.ts` `freePhase(status, silent)`, `trackerFeed.ts` `FreePractice.silent`, `usePracticeTracker.ts` (`clickSilent`, in the feed and in the effect's dependencies), `MetronomePanel.tsx` (`silent: snapshot.metronomeVolume <= 0`): bug 1.
- `useIdleStop.ts`, `onInput`: bug 2.
- `alphaTabEngine.ts`, `setVoice`: bug 3.

No test ids were needed.

### Bugs found

1. **A silent click was recorded as practice. High. Fixed.** With the metronome's volume at 0 (from Settings, or the slider on the page) the click runs unheard, and every second of it was logged: ten silent minutes gave "Today: 10 min of free practice", a day on the streak and a BPM nobody heard. Build listed it under Known gaps ("silent time counts; the slider shows it"); the product rule added today says a volume at zero needs a guard. Now a click running at volume 0 is a gap, like a count-in: no time, no BPM's share, no end to what was heard before. A session opens when the click is first heard, and raising the volume carries the session on rather than splitting it in two. Repro before the fix: Settings, metronome volume 0, Free practice, Play, wait a minute, Pause: one row. Tests: "what is never recorded" (four cases) in `FreePracticePage.test.tsx`, `freePhase` and `trackerFeed`'s tables, three hook cases, and an e2e at each size.
   - A choice for Shane inside the fix: nothing on the page says "this isn't being counted" beyond the slider standing at 0. The other way is a line ("Turn the metronome up to count this as practice"), which is one more thing on a page that is meant to be one screen.
   - Only exactly 0 is silence. The slider's next step, 5%, counts (a channel gain of 0.0125: very quiet, not provably unheard).
2. **A press after the hour was up started a new hour, with everything since the deadline counted. High. Fixed.** The idle stop's limit moved with every press, including one made after the limit had passed and before the timer that enforces it had run. A laptop closed with the click on and opened eight hours later: if the first thing to happen was a press on the page (Pause, most likely, since the click starts again), the limit became "an hour from now" and the session was logged with all eight hours. Timers run late exactly then: on macOS and Linux a timer doesn't count time asleep, so the 60-second re-check can come up to a minute after waking. Build's "a timer that fires late ends the session at the hour" passed because its timer ran before any press. Now a press made once the hour is up moves nothing; the session ends at the hour, and the click is paused by that press or by the next check. Tests: "a press after the hour is up takes nothing back" and "nor does any other press after the hour" (`FreePracticePage.test.tsx`), "a press once the hour is up moves nothing" (`useIdleStop.test.tsx`).
3. **Two changes of the metronome's sounds about half a second apart stopped the click. Medium. Fixed.** Not Unit 23's code: the engine's live sound change (`createMetronomeTrack`), on every screen with "Metronome sounds". Found by the e2e this stage was asked for, three runs out of three at every size: choose a sound, then beat one's sound as soon as the first new MIDI has gone to the synth, and the click stops with the page showing Play. On this page that is a metronome that stops when its sound is changed; on a song's screens it ends the session and unfolds the controls. The second change landed after the engine had asked alphaTab to play again and before alphaTab had said it was playing: neither of the two things that mark "start again after this rebuild" was true, so the second rebuild stopped playback and nothing restarted it; the first restart's late "playing" then ended the hiding, and the stop was passed on as a pause. Now a change made while a rebuild is still under way starts the rebuild again, from the tick the first one kept. Tests: five cases in `alphaTabEngine.voiceReload.test.ts` (two failed before the fix), and the e2e.
4. **Offline on a phone the page is not one screen, and the line that says the practice is safe is behind the tab bar. Medium-low. Open** (a layout change, not a few lines). The page is as tall as the window (`max-md:min-h-[calc(100dvh-6rem-…)]`) and offline the app's banner is added above it, so at 390 x 844 the page scrolls by 122 px (the banner's 106 px and its gap). Play and the tempo's steps stay in the window (Play's lower edge at 706 px, the tab bar's top at 787), the volume slider ends at 784, "Metronome sounds" is under the tab bar, and after a session "Practice saved on this device. It's logged when you're back online." is drawn at 818 to 858 px: not seen without a scroll, at the one moment it matters. Also measured with that line on show: 41 px of scroll at 844 x 390, 11 px at 1440 x 900, none on the tablet. The acceptance ("the whole page fits a 390 x 844 window … without scrolling") holds online and fails offline, which is the jam space. Repro: open Free practice, go offline, reload. Pinned as it is today in the offline spec (the scroll is the banner's box and no more, and Play is in the window), with a `test.fixme` beside it for what should happen.
5. **A sound changed mid-click restarts the bar. Low. Open, for the Human check.** After a change the beats go 1 2 3, 1 2 3 4: the range is sent again once the new MIDI is in, and alphaTab goes to the range's first bar, so the bar being played is cut short. Every bar of the click is the same, so it is one short bar and then time again. Not measured on a song's loop, where the same code would go back to the loop's first bar. Left alone: by ear it may not matter, and it is the engine's.
6. **A test of Build's said something untrue. Fixed in the test.** "123 and 124 BPM … both 103%": 123 of 120 is 102.49999999999999% in floating point and shows as 102%. The test passed for the right reason all the same (clicks are told apart by BPM). It now uses 122 and 123 and asserts that premise before it uses it, and a table beside it covers every such pair.

### What is not guarded, and could not be tested here

Read from the code, not seen on a device. Each is bounded by the hour, now that bug 2 is fixed, and each is in the plan's Open human checks row for this unit.

- **A laptop that sleeps inside the hour.** Closed at minute 10 and opened at minute 40, then paused: 40 minutes are logged, 30 of them asleep. The page can't tell that it was asleep. A guard is possible (the 60-second re-check arriving many minutes late means the machine slept, and a background tab is never throttled past about a minute), but it is a rule of its own with its own cases, not a few lines. Medium: at most an hour of false time each time it happens.
- **A phone locked with the click on.** If iOS stops the sound without alphaTab reporting a stop, the time until the phone is opened again counts, up to the hour. Whether that happens needs an iPhone. The same guard would cover it; so would taking the player's `position` events, which stop when the audio does, as the evidence of sound.
- **A real background tab for ten minutes**, Safari, an installed PWA, and how any of it sounds.
- **A page-level StrictMode test**, for the reason Build gives. The tracker's and the idle stop's StrictMode cases are on the hooks.
- **The seed user's Stats** e2e, and `tests/db/seed.test.ts`: the stack is shared and was not reseeded.

### Tests added

**Vitest, pure** (`sessionTracker.test.ts`, `trackerFeed.test.ts`, `schema.test.ts`)

- The minimum to the millisecond (29.999 s is nothing though it rounds to 30; 30.000 s is a session; two goes that only reach 30 with the gap between them counted are nothing).
- What must not count: nothing sounding however long the page is open, a pause's time and the BPM shown during it, a gap, a gap by itself, a clock set back, the day's cap, a click at volume 0.
- A change of meter mid-session: the same BPM in two meters is two buckets; a meter gone back to adds to what it had; ties between meters; both numbers of the meter are the key (one case built so that keying on either alone logs another meter); the BPM logged is one that was played in the meter logged.
- The ends: a minute at 30 and at 240; a step in from each end is its own bucket; one BPM is one bucket whatever ratio came with it.
- **Every pair of neighbouring BPMs that one percent of the click score hides**, found from the app's own sums (35 pairs, from 33 and 34 up to 237 and 238, 105 and 106 among them): 60 s then 10 s logs the first, both ways round, and a tie logs the later. 105 cases.
- Loops and whole songs keep the percent rule: two ratios of one percent are one bucket at the later ratio, for a loop and for a whole song; the same times as clicks are three buckets with another winner; a loop's session ended by free practice takes neither the BPM nor the ratio that arrived with it.
- The migration is additive, by its text: every statement names `free_sessions`, none drops, renames, replaces or alters anything else, no other table is named, and a client gets no update or delete.

**Vitest, hooks** (`useIdleStop.test.tsx`, new, 16; `usePracticeTracker.test.tsx`, 13; `alphaTabEngine.voiceReload.test.ts`, 5)

- The idle stop alone over a real player: no limit before the first start; the limit set by the time the player says it plays; a press moves it, also one whose event a handler stopped; a press after the hour doesn't; the page shown again and a page back from the cache ask the clock at once; stopped by hand it never calls and the limit stays that run's; each start has its own hour; StrictMode; one `countsUntil` for the screen's life; a player handed over late; after unmount no timer and no listener is left.
- The tracker's free cases: silent mid-click, silent throughout (on show and hidden), a BPM set while silent; paused and hidden for hours then `pagehide`; the limit on every way out (pause, `pagehide`, unmount) and under the minimum, and a limit that a press moved; a keepalive that failed sent again by the page as the same row; a refusal kept for "Try again" though the click has changed since; a dropped request sent again by itself; a sign-out the server forces mid-click (kept on the device under its user, sent by nobody, logged once at their next sign-in, never for another user).

**Vitest, the page** (`FreePracticePage.test.tsx`, 35 tests to 85)

- The BPM and meter most played, through the page: stepped (the 105 and 106 case, and the tie), typed mid-click, tapped mid-click, a last few seconds of all three; typed 30, 240, 7 and 999; a step past 30 sends no slower speed and its key says nothing; a meter changed mid-click, and a last try in other meters; opened where it was left and played at once; where it was left with only the meter changed keeps its BPM, and the other way round.
- What is never recorded: before the sounds are in (Play and Space pressed, ten minutes, then loaded); between the press and the click starting; a press that never became sound; paused; hidden and paused; hidden and sounding (all of it, one session); a player that fails mid-click (the session ends there) and one that fails 20 seconds in; volume 0 (four cases); the page left, long and short.
- Left running: what is no press (mouse and pointer moves, wheel, scroll, key up, focus, hidden and shown, the click's own events) and what is one (a touch on nothing in particular, any key); the hour runs from the click starting, not from the press; a press while paused gives no extra time; hidden for the whole hour it still pauses itself and the hour goes with keepalive, once; a press after the hour (two cases); after it has paused itself nothing more is recorded; a press restarts the hour and not the session; the page left takes the timer with it.
- While something else is going on: a BPM and meter set while the sounds load are what plays; the page left while they load; a Space before the sounds are in is no touch (the last session's BPM still arrives); a position still on its way from the old meter marks no beat; with the BPM's field open Space is a space and Play takes what was typed; a sound changed mid-click; a failed player turns everything off and no key changes the tempo; a refused session and "Try again"; a second session ending while the first is still being sent.
- What a screen reader is told: the same tempo said twice is still a change; the idle line arrives in a region that was there, empty, from the start.

**Database** (`tests/db/free-sessions.test.ts`, 39 tests to 52): every meter the page offers at 30 and at 240 BPM, by the upsert and by the keepalive request, read back through the app's select; a session of the 30-second minimum and one of the idle stop's hour.

**Playwright** (each at phone, tablet and desktop)

- `offline.spec.ts`: offline from the start (the page, the click score and the sounds come from the device), the BPM and meter set and the click really playing (its beats come up), the session saved on the device, **the page closed** and the app opened again still offline, nothing even tried while offline, then one row after reconnecting with the BPM and meter played, the page counting it and opening there, and nothing sent twice on a later reload. Plus bug 4's pin (phone) and its `test.fixme`.
- `free-practice.spec.ts`: **a real minute at the real 30 seconds** (20 s logs nothing, sends nothing and claims nothing; 41 s more is one row of 60 to 63 s that began at the first go, sent once, not with keepalive); **typed to its ends** with the click's real rate measured from the beat display (250 ms a beat at 240, 2 s at 30, typed while playing, statuses never leaving "playing"); **a sound changed mid-click** (each change reaches the synth as a new MIDI, the synth is told to play again, the beats keep coming, no stop is seen, one row); **volume 0** (five silent seconds are nothing, then three heard seconds are a session without them).

### Break checks

Each new test was run against the code with its rule taken out, by scripts that copy the file, apply one edit, run the tests and put the file back. 28 edits to app code for the Vitest tests (bucket by percent, ties to the earlier, the meter left out of the key, the silent rule in each of the three places it lives, the press-after-the-hour guard, hidden stops free practice, a refused Play latching the setting, the minimum on rounded seconds, the old meter's beat carried over, the limit not applied, a failed player counting, a mouse move as a press, a key as no press, the hour from the press, each of the idle hook's listeners and timers, and more); the migration's test against two bad statements; the engine's two new cases against the code before bug 3's fix; and one broken build for three e2e (the replay skipping free sessions, a 10-second minimum, the page never saying it is silent), each of which failed at the line that names its rule. The sound-change e2e failed three times out of three before bug 3's fix.

Two tests did not fail when first broken and were rewritten until they did: "the hour runs from Play" passed with the rule gone because Play is itself a press (it now starts the click two minutes after the press), and "nothing listens" after unmount could not see the window's listeners (it now checks each one added was taken off).

Not broken, and why: the hook's sign-out, keepalive-fallback and retry cases run shared machinery from Units 09, 11 and 20, which has its own break checks; they are here to prove a free record goes through it whole.

### Results

- `npm run check`: typecheck, lint and format clean. Vitest: 178 files and 7,782 tests pass (7,559 after Build; 223 added), 2 skipped as before. The same three files fail as in Build's note, for the same reason and no other (this worktree has no `node_modules` of its own): `tests/unit/sweep-cli.test.ts` (29 tests that can't start `tsx`), `alphaTabEngine.metronome.test.ts` and `alphaTabEngine.cymbals.test.ts` (two suites that can't read the soundfont). So the command exits 1 here and is green otherwise.
- `tests/db/free-sessions.test.ts`, run alone against the shared local stack: 52 pass (39 after Build). `npm run test:db` whole was not run (its seed test replaces the seed users).
- `npm run e2e` on port 4323, after a rebuild: 746 passed, 80 skipped (the specs' own size-bound skips, and bug 4's `test.fixme` at each size), 5 failed. Three are the seed-user Stats test at each size, on "The seed user has no free practice sessions (Unit 23): run npm run db:seed": known, the stack was not reseeded. Two were `AuthRetryableFetchError: fetch failed` from the shared stack's auth server while a throwaway user was being made (tablet: `practice.spec.ts` "a loop’s History is a row per day…" and `recordings.spec.ts` "nothing of YouTube’s is asked for…"); neither reached the app, and both pass run again alone. The 15 new runs (five specs at three sizes) pass.
- Six screenshots under `docs/units/14-shots/` were rewritten by the run and put back.

### Docs

- `AGENTS.md`, Free practice: what the page must not record and the three guards; the test patterns of this stage. Metronome sounds: a second change during a rebuild.
- `docs/review-checklist.md`: a row for a limit enforced by a timer and moved by an input that came after it (bug 2), and a sentence in "Hand-overs" for work asked for again inside its own hidden restart (bug 3).
- `docs/plan.md`: the Open human checks row for this unit gained the lid closed inside the hour and the bar cut short by a change of sound.

### For QA and Review

- Bug 4 (the phone offline) is the one thing here that fails an acceptance criterion as written. Its fix takes the `test.fixme` off in `offline.spec.ts`.
- The three fixes are small, but two of them change shared code: the tracker's feed (`freePhase`, used only by free practice) and the engine's sound change (every screen). The engine's has unit tests for each window of two changes and one e2e on this page; a song's screens were not walked.
- By ear and on a device: everything in "What is not guarded", and whether a sound changed mid-click is heard as a hiccup (bug 5).

## QA

Run on the e2e build (`npm run build -- --mode development`, `vite preview` on port 4323, nothing else was listening) against the shared local stack, with a throwaway user per run. Playwright (Chromium) at 390 x 844, 820 x 1180 and 1440 x 900, and also 844 x 390 (a phone on its side) and 360 x 640 (a small phone). Screenshots are in `docs/units/23-shots/`, named `<width>x<height>-NN-what.png`. Nothing here was heard: every claim about sound is from the beat display, the player's own events and the rows in the database.

**Verdict: FAIL**, on one major issue (issue 1: time asleep is recorded as practice). Everything else found is minor, and one cosmetic issue was fixed.

### Acceptance criteria

| #   | Criterion                                                                                                                                                                                                               | Result                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                       |
| --- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 1   | From the nav, Play sounds a click at the shown BPM and meter at every size with the user's metronome sounds; the BPM changes live from 30 to 240 by ±5, ±1, typing and tapping; a meter change while playing carries on | **Pass**, as far as can be seen. At all five sizes the beats come up 1 2 3 4 1 from Play (first beat 160 to 200 ms after the press); ±5, ±1, a typed 96, four taps and the up arrow each move the BPM while the status stays "playing"; 4/4 to 6/8 to 7/8 mid-click shows "… 3, (blank), 1 2 3 4 5 …" with no stop. A click measures 500 ms at 120 in 4/4, 6/8 and 7/8. A user whose settings say cowbell, claves on beat one, 2 per beat, volume 40% gets exactly that on the page. How it sounds is a Human check          |
| 2   | The whole page fits a 390 x 844 window and a phone on its side without scrolling, every target 44 px                                                                                                                    | **Pass online** (no scroll at 390 x 844, 844 x 390, 820 x 1180, 1440 x 900, idle, playing, after a session and paused by itself; every button, field and segment at least 44 px). **Fails offline** (issue 2, Test's bug 4) and in a phone browser's own, shorter window (issue 3)                                                                                                                                                                                                                                           |
| 3   | A minute logs one row with the right duration, BPM and meter; 20 seconds logs nothing until added to; time keeps counting with the page hidden while it sounds                                                          | **Pass** (`free-practice.spec.ts` "a real minute…" and the hidden-page test run again here; at the real 30 seconds, 60 quick Play/Pause presses that held the click for 41 s logged one row of 30 s; 7 s at 100 in 3/4 then 2 s at 140 in 4/4 logged 100, 3/4). A real background tab could not be had: see "Not verified"                                                                                                                                                                                                   |
| 4   | Untouched for an hour, it pauses and says so, and the session's time ends there                                                                                                                                         | **Pass** with the real hour on a faked clock: Play, the clock run forward eight hours with its timers, and the page has paused itself, says "Paused after an hour. Press Play to carry on." and the row is 3,600 s. With the stop shortened to 5 s (`window.__drumPalFreeIdleMs`) at all five sizes, mouse moves over the page did not put it off and the row was 5 s. On a 360 x 640 phone the line is behind the tab bar (issue 3)                                                                                         |
| 5   | Offline, the metronome plays and its session reaches the server once after reconnecting, also after the page was closed offline                                                                                         | **Pass** (`offline.spec.ts`'s free practice test, run again; and by hand at five sizes without a reload: no row while offline, one after)                                                                                                                                                                                                                                                                                                                                                                                    |
| 6   | Stats, the streak and the Songs flame count free time; "Where the time went" adds up; every number can be checked against the seed user's rows                                                                          | **Pass for a throwaway user**: a loop for 10 min two days ago, free practice only for 20 min yesterday, 5 min free and 3 min of the loop today gave 38 min, 3 days, a 3-day streak (the free-only day holds it) on Stats and on Songs, "Free practice 25 min" above "Multi Track 13 min", most in one day 20 min, longest session "Free practice, Dec 5 · 20 min", "38 of 60 min" towards the hour badge, and Loop progress unchanged (13 min, 2 days). **Not checked for the seed user**: the shared stack was not reseeded |
| 7   | The migration is additive                                                                                                                                                                                               | **Pass** by reading it (one new table, its trigger function, grants and policies; nothing existing is touched) and by Test's test of its text. An older build on the new schema was not run                                                                                                                                                                                                                                                                                                                                  |

### Does it do its job

**Practice starts: yes.** From the app open on Songs it is two taps to sound, Free practice then Play, for a user with songs and for a brand-new one with none (who also has "Or start with free practice" on the empty Songs page and a link on the empty Stats page). On this machine Play is on 0.9 s after arriving and the first beat shows under 0.2 s after the press. Nothing is asked for first, and it works with no songs, no settings on the device (the defaults, with a line saying so, 3.5 s after a failed read) and no connection.

**The time counts: yes.** Thirty seconds of click is a row, a day on the streak and minutes on Stats, and "Today: 5 min of free practice" on the page. The page reopens at the BPM and meter most of the last session was played at, not the last touched: after 7 s at 100 in 3/4 and a 2 s try at 140 in 4/4 it keeps 140 while the page stays up, and opens at 100 in 3/4 after going to Stats and back and after a reload. A two-second go at 200 that was never logged does not move it.

**What it adds over the free metronome on any phone** is the record and nothing else: the minutes, the streak, the tempo brought back, and the same sounds as on songs. As a metronome it is plainer than the free ones (the subdivision is the account's and resets on each visit; the fastest click is 240, which in 6/8 is a dotted quarter of 80). That is the plan's intent, and it means the whole worth of the page rests on its numbers being believed. Nothing on screen claims more than that the click ran: there is no word about how it was played.

**Are its numbers true: not yet.** Each way tried to make it record practice that never happened:

| Tried                                 | How                                                                                                                                                       | What was recorded                                                                                                                |
| ------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------- |
| **A laptop asleep with the click on** | `page.clock.install()`, Play, 5 s, then `page.clock.setSystemTime()` 30 minutes on (the clock jumps and no timer runs, as on a machine that slept), Pause | **A row of 1,806 s and "Today: 30 min of free practice"** (`never-sleep-30min-logged.png`). Jumped eight hours: 3,600 s. Issue 1 |
| Left running, timers running          | The clock run forward eight hours                                                                                                                         | 3,600 s, paused by itself. As the plan has it; see issue 12                                                                      |
| A press after the hour was up         | The eight-hour jump above, then Pause as the first press                                                                                                  | 3,600 s, not eight hours: Test's fix holds                                                                                       |
| Volume at 0                           | The slider's Home key mid-click, 5 s more, Pause                                                                                                          | Only the 3 s before it. Nothing on the page says the silent time is not counted (issue 6)                                        |
| Volume at its lowest step, 5%         | 4 s                                                                                                                                                       | Counted: 4 s (issue 6)                                                                                                           |
| Sounds that never load                | The two soundfonts refused; Play pressed by force, Space                                                                                                  | Nothing. Play is off, the page says the sounds couldn't be loaded                                                                |
| Sounds still loading                  | The soundfonts held for 8 s                                                                                                                               | Nothing; a BPM set meanwhile is what plays (issue 5 for what the page says)                                                      |
| Paused, page hidden                   | Hidden for 4 s                                                                                                                                            | Nothing                                                                                                                          |
| Hidden and sounding                   | Test's e2e                                                                                                                                                | All of it, as designed                                                                                                           |
| Play and Pause quickly, many times    | 60 presses 650 ms apart at the real 30 s minimum                                                                                                          | One row of 30 s for 41 s held, with 120 beats shown: less than was played                                                        |
| A change of BPM and meter mid-session | Above                                                                                                                                                     | The ones most played                                                                                                             |
| Leaving or reloading mid-click        | 4 s, then the nav; 4 s, then a reload                                                                                                                     | One row of 4 s each time                                                                                                         |
| Two tabs both playing                 | Two pages of one browser, Play in each, 6.1 s                                                                                                             | **Two rows of 6 s: 12 s for 6 s** (issue 7)                                                                                      |
| A typed tempo that isn't one          | abc, empty, -50, 0, full-width digits                                                                                                                     | Nothing changes; 7 and 29 go to 30, 999 and 241 to 240, 120.6 to 121                                                             |

What the page cannot know and nothing can guard: a tab muted in the browser, the device's own volume at zero, headphones on the desk.

### As a drummer at arm's length

- **The beat is readable.** The number is 117 px tall on a phone (108 at 360 wide) and 208 px on a tablet and a laptop, orange on beat one and white on the rest, over marks 20 px across with beat one a diamond. The BPM is 36 px, directly above Play.
- **Play is in reach.** On a 390 x 844 phone it is a 64 px circle whose middle is 65% of the way down the window, with the tempo's steps just above it at 56%. On a tablet it is 80 px at 46%. The meter is in the top third of a phone, a reach, but it is rarely changed.
- **The choice that decides what a press does is in sight**: the BPM, the meter and the sound's name ("Cowbell, beat one Claves, 2 per beat") are on the page before Play.
- **No control acts on nothing.** There is no metronome switch, count-in, drum toggle or song volume. With the player failed, everything is off.
- **Nothing has to be typed.** Typing the BPM is offered and never needed.
- **Awkward:** "Tap" is 57 x 44 px and 16 px from Play, for a control that is hit over and over in time (issue 8); Play and the tempo move when a line arrives under them (issue 4).

### Issues

**1. Time asleep is recorded as practice. Major.** Free practice counts while the page is hidden, and its time is the clock's from start to stop, so any stretch in which the machine was not running at all is counted, up to the hour. Repro as run: Free practice, Play, wait 5 s, move the system clock on 30 minutes without running timers, Pause: one `free_sessions` row of 1,806 s and "Today: 30 min of free practice". On a real laptop that is closing the lid with the click on and opening it later (the click starts again, Pause is pressed); every such time is up to an hour of practice that never happened, a day on the streak, and a "Longest session" that can never be deleted. Test listed it under "not guarded". The same shape would cover a phone locked with the click on if the system stops the sound while the player still says it plays; that needs a device. The real lid was not closed here: the clock was moved. A guard seems small: the player reports its position some 90 times a second while it sounds, so a gap of more than a few seconds between two positions (or between two looks at the clock) is time nothing sounded, and can be left out the way a count-in is.

**2. Offline on a phone the page is not one screen (Test's bug 4). Minor.** Measured at 390 x 844 with the connection taken away: the banner (106 px and its gap) makes the page scroll by 122 px and moves the tempo and Play down by 122 px at the moment the connection drops (Play from 520 to 642 px); "Metronome sounds" is half under the tab bar (806 to 850 px against the bar's top at 787); after a session "Practice saved on this device. It's logged when you're back online." is at 818 to 858 px, behind the bar, and its arrival moves Play up 48 px (`390x844-21-offline-after-session.png`). At 844 x 390 it scrolls 13 px, 41 px with the line; at 1440 x 900, 11 px with the line; the tablet fits. Play and the tempo stay in the window throughout, the session is kept and sent, and the banner itself says "your practice… sent when you're back online", so what is lost is the page's own line and the one-screen promise, at the jam space. It fails criterion 2 offline. Minor, not major, because nothing is lost and nothing is untrue.

**3. In a phone browser's own window the page is not one screen. Minor.** The page needs about 700 px of height. In a 390 x 664 window (an iPhone of 390 x 844 in Safari with its bars showing) it scrolls 36 px and today's line is behind the tab bar, and the idle line and any session notice would be too (`390x664-40-browser-window.png`); at 360 x 640 it scrolls 51 px (63 with a long sound name) and after the idle stop the click has paused with nothing in the window to say why (`360x640-14-idle-paused.png`); at 375 x 553 it scrolls 143 px and the volume and the sounds are under the bar. 412 x 778 and 667 x 375 fit. Play and the tempo stay in the window at every size. The acceptance names 390 x 844, which only an installed app has.

**4. On a phone, Play and the tempo move when something arrives under them. Minor.** They are pinned to the foot of the window (`max-md:mt-auto`), so they rise by the height of whatever is added below: 28 px for "Paused after an hour…", 48 px for a two-line session notice, about 130 to 150 px when "Metronome sounds" is opened. Build's note says what comes and goes is last "so nothing above it moves"; that holds from 768 px, not on a phone. A tap aimed at where Play was can miss after the 48 px move.

**5. Nothing says the sounds are still loading, and a settings read that hangs holds the page. Minor.** While the sounds load, Play is drawn off with no words (`1440x900-16-sounds-loading.png`); a song's screens say so in their status line. And on a device's first visit, with the settings read never answered, the page stays on "Loading the metronome…" (seen for 8 s, `…-17-settings-hang.png`) though it could play on the defaults, as it does 3.5 s after a read that fails. The second is the plan's Accepted 20.1a on a page that needs nothing from the server.

**6. A silent click is not counted, and nothing says so; a barely audible one is. Minor.** At volume 0 the beat display runs and no time is recorded (right). Someone using the display alone, on a pad at night, plays for ten minutes and "Today" never moves, with no reason given. Today's line already keeps its room while empty, so one muted line there ("Volume is at 0, so this isn't counted") would cost no space. At 5%, the next step, the channel gain is 0.0125 (the default 80% is 3.2) and the time counts.

**7. Two tabs playing at once are counted twice. Minor.** Two pages of the app in one browser, Play on Free practice in each: 6 s of wall time gave two rows of 6 s. It takes two clicks sounding against each other, which nobody would practise to, so it is rated minor; but the hidden tab counts here where a loop's would not, so a click left on in one tab while another tab is used adds its time to whatever is practised there. Starting the click in one tab could stop it in the others (a `BroadcastChannel`), as players of music do.

**8. "Tap" is a small target for what it is. Minor.** 57 x 44 px, 16 px left of Play. Tap tempo is pressed four or five times in rhythm with a stick hand; a miss to the right starts or stops the click.

**9. A metronome sound changed mid-click restarts the bar, and on a loop the pass (Test's bug 5). Minor.** On this page: one short bar, then time again. Measured on a loop's practice screen (bars 3 to 4): bar 4 began at 7.4 s, the sound was changed at about 9.0 s, and bar 3 began again at 9.2 s with no pass counted for the one cut short; passes were counted as usual after it (three in 20 s). The range is sent again after every new MIDI, which is older than this unit and not part of Test's fix. Whether it is heard as a hiccup is a Human check.

**10. In 6/8 and 7/8 the fastest click is slow. Minor, a consequence of Build's choice 1.** The BPM is eighth-note clicks, and the ceiling is 240: a dotted quarter of 80 in 6/8, a quarter of 120 in 7/8. A medium 6/8 can't be clicked.

**11. In a phone on its side the volume slider is about 45 to 107 px wide, by the length of the sound's name. Minor.** A 5% step is 2 to 5 px of travel (`844x390-08-sounds-open.png`).

**12. A click forgotten and left sounding is recorded as an hour. By the plan, a question for Shane.** The walk-through says so ("it pauses after an hour and that is where the session ends") and the build does exactly that: 3,600 s. As a product it is the one number the page knows is probably false when it writes it: a session that the idle stop ended is one nobody came back to, sessions can't be deleted, and it will stand as "Most in one day" and "Longest session". Recommendation: a session ended by the idle stop is logged only up to a short while after the last press (ten minutes, say), since a drummer who really played the hour presses Pause. Other ways: leave it, or shorten the limit.

**Cosmetic, fixed.** In a phone on its side, opening "Metronome sounds" dropped the volume slider to the middle of the opened panel, 140 px down. The row now aligns to its top (`short:items-start` in `MetronomePanel.tsx`, one class); the slider stays at 231 px open or closed, checked at five sizes, and the unit's e2e passes on the new build.

### Test's engine fix, on a song's screens

Walked at phone, tablet and desktop, on the Tab page and on a loop's practice screen, with the metronome's sound and then beat one's sound changed while playing, twice: once waiting only for the first change's new MIDI to reach the synth (the window Test's bug 3 was in) and once with no wait at all. Each time every change reached the synth as a new MIDI, the player's statuses were "ready, playing" and nothing else, the bar went on, no session was ended by a change, and Pause then logged one session (a 9 s whole-song row, a 12 s loop row). Also on the Tab page at phone and desktop: two changes during a two-bar count-in (the song starts on the downbeat and plays on: "ready, countingIn, playing"), two changes while paused (nothing starts by itself), and a change with Pause pressed straight after (it stays paused, the bar stays put). Nothing broken was found.

### Build's choices, as a user

1. **BPM in 6/8 and 7/8 as eighth-note clicks.** Right for 7/8 and for tapping (what is tapped is what is set, measured at 500 ms a click at 120 in each). In 6/8 many drummers think in the dotted quarter, and the 240 ceiling tops out at a slow 6/8 (issue 10). Keep it; raise the ceiling for x/8 if Shane practises in 6/8.
2. **A change of meter starts the new bar at once.** Feels right: the press is deliberate and the answer is immediate.
3. **Pause goes back to beat one.** Right for a metronome.
4. **Where the page opens is not waited for.** Right. Play is never held up, and a setting that arrives late moves only an untouched page.
5. **Free practice ranked among the songs in "Where the time went".** Right: it is where the time went, and at the top when it is the most (`390x844-31-stats-mixed.png`).
6. **The idle stop sees presses on the app's page only.** Fair, with an hour. See issue 12 for what the hour then records.
7. **Volume and sounds changed here are not saved.** The one default that grates: "where the last sitting left it" covers the BPM and meter but not "4 per beat" for a rudiment, which is two taps and, on a phone, a moved Play (issue 4) at every sitting. Consistent with a song's screens, so keep it for this unit; the plan already says to revisit a subdivision of the page's own.
8. **Small things.** Beat one's number in orange: good, it backs up the diamond. Nothing in the number's place while stopped: fine. Tap over five taps: fine (taps 1.9 s apart give 31, taps 40 ms apart give 240, one tap alone gives nothing). The link on Stats' empty state: good. The sidebar's tighter gaps in a short window: unnoticed, which is the point.

And the two inside Test's fix for a silent click: say on the page that silent time isn't counted (issue 6), and "only exactly 0 is silence" is acceptable.

### Not verified

- **A real background tab for ten minutes** (the QA focus). Playwright keeps every page "visible": in headless Chromium, in headed Chromium with its window minimised through CDP, with focus emulation turned off, and with Chromium's own background throttling left on and another tab in front, `document.visibilityState` stayed "visible". A page frozen through CDP (`Page.setWebLifecycleState`) went on posting positions, so that proves nothing either. Only the emulated hidden page (Test's e2e) was run.
- Anything heard; Safari, Firefox, an iPhone, an installed app; a real lid closed (issue 1 was shown with a moved clock).
- The seed user's Stats, since the shared stack was not reseeded.

### Human checks for Shane

From the plan's row for this unit, with what QA adds:

- At the kit and on a pad: does the click sit in time at 40 and 220 BPM, and is it loud enough over a kit. Does the beat number change with the click heard or lag it.
- Is the loop's seam heard, once every 480 clicks. Does a change of meter or BPM mid-click carry on with no gap.
- In 6/8 and 7/8 the BPM is eighth-note clicks a minute: is that what is expected, and is 240 fast enough (issue 10).
- Laptop: Play, another window for ten minutes, come back: one session has all of it (not verifiable here).
- Laptop: close the lid mid-click for ten minutes, open, Pause: today that time is counted (issue 1). After a fix it should not be.
- iPhone, and an Android phone: lock the phone mid-click, and switch to another app mid-click. Does the click stop, and does its time. Safari and an installed app were not run.
- A sound changed mid-click cuts its bar short, and on a loop goes back to the loop's first bar: heard as a hiccup? (issue 9)
- A phone on a stand at arm's length: the beat number and the BPM read from the throne; "Tap" hit four times with a stick hand (issue 8).
- In Safari on the phone, not installed: how much of the page is under the tab bar (issue 3).

### Results

- `npm run check`: typecheck, lint and format clean. Vitest: the three files that need a `node_modules` folder in the worktree fail as before (`tests/unit/sweep-cli.test.ts`, `alphaTabEngine.metronome.test.ts`, `alphaTabEngine.cymbals.test.ts`). In the one full run two more tests failed, one each in `src/features/auth/forcedSignOut.test.tsx` and `src/features/song/SongOverviewPage.test.tsx` (the second on its 5-second timeout, in a file that took 63 s on a machine other sessions were using); neither is near this unit's code, and both files pass run again alone with the free practice folder's tests (8 files, 344 tests).
- The unit's own e2e on the build with the cosmetic fix (`free-practice.spec.ts`, and the free practice tests of `design.spec.ts`, `offline.spec.ts` and `stats.spec.ts`, three sizes): 37 passed, 5 skipped (bug 4's `test.fixme` at each size, and the phone-only test on the other two). The whole suite was not run again.
- No screenshot of another unit was rewritten. The preview server was stopped, and the throwaway users were deleted by the fixture.

### Files

- `docs/units/23-shots/` (117 screenshots).
- `src/features/freePractice/MetronomePanel.tsx`: one class, the cosmetic fix.
- `AGENTS.md`, Free practice: how QA emulated a sleeping machine, and that Playwright can't hide a page.

## Build (fixes, round 1)

Fixes for QA's issue 1 (major), the layout issues 2, 3, 4 and 8 in one pass, and issue 6. Nothing else was changed: issues 5, 7, 9, 10, 11 and question 12 are as QA left them, for Review. No migration. The screenshots of the new layout are `docs/units/23-shots/fix1-<width>x<height>-NN-what.png` (22; QA's own are the layout before).

### Issue 1: time asleep was recorded as practice. Fixed, in the tracker's rules

**The rule** (`sessionTracker.ts`, pure, with its tests): free practice's time counts only while the player goes on proving that it sounds.

- The feed marks free practice `needsProof` (`trackerFeed`). A stretch of such a session carries `provenAt`, the last moment the player proved it sounded. Its start is its first proof (the player has just said it plays; or the BPM or meter changed, or the volume came up from 0).
- `proveSounding(state, now)` is called for every `position` the player reports (`usePracticeTracker` listens to the player itself, not through a render, since a hidden page may draw nothing). Within the tolerance it only moves `provenAt`. After a silence longer than the tolerance it ends the stretch at the proof before the silence and starts a new one at this proof: the silence is a gap in the session, like a count-in. The session carries on with its id, its start and everything banked.
- Every place that banks a stretch (a stop, a change of BPM or meter, the page left, the target changed) and `playedMsAt` go through `countedUntil`: `now` while the last proof is no older than the tolerance, the last proof itself once it is older. So a gap followed by Pause as the first event counts only what was proven before the gap, and the tolerance itself is not added: when unsure, less.
- The idle stop's limit still caps the clock, for proofs too (`trackerNow`), so the two guards compose: 50 minutes heard, asleep across the end of the hour, is 50 minutes.
- Loops, the tab's whole song and recordings are not marked and behave exactly as before.

**The tolerance: `SOUND_PROOF_GAP_MS`, 5 seconds.** Why five: the synth reports about every 10 ms while it plays, so anything near a second is already unusual; the longest silences measured with the click really going are about a second (from "playing" to the first sample, 1.1 s in headless Chromium in Build's note; a metronome sound change's rebuild, during which the engine hides positions); a slow phone's main thread held up for a second or two has to keep its time; and a closed lid or a locked phone is minutes. Five seconds sits between the two groups with room on both sides, is under the 30 seconds a session needs (a silence can never make a session by itself), and bounds the worst case: the most that can ever be counted with nothing sounding is five seconds per silence. A silence of exactly 5.000 s keeps its time; 5.001 s loses all of it.

**What I found about positions in a background tab** (the claim I was asked to check, read in alphaTab 1.9's source, `alphaTab.core.mjs`): they do not come from a timer anywhere on the way.

1. The audio worklet's `process()` (the audio rendering thread) counts the frames it really filled from the synth's buffer (`PlayedFramesAccumulator.add(left.length, samplesFromBuffer / 2)`) and posts `alphaSynth.output.samplesPlayed` on its port. A quantum with nothing in the buffer reports nothing played.
2. The page's output object hears that message and fires `samplesPlayed`; `AlphaSynthWebWorkerApi.onOutputSamplesPlayed` posts it on to the synth's worker.
3. The worker's `_onSamplesPlayed` moves its time on by the samples played and `updateTimePosition` fires `positionChanged`, posted back to the page as `alphaSynth.positionChanged`, which the API hands on synchronously as `playerPositionChanged` (`_onPlayerPositionChanged` → `uiFacade.triggerEvent`; only its own cursor update is deferred).
4. The app's engine forwards it unless a sound-change rebuild is hiding playback; the service drops it only outside the range or just after a seek, then emits `position`.

The only timers in that file are the intersection-observer polyfill, the backing-track `<audio>` output's 50 ms poll (not used by the app) and the worklet's set-up fail counter. So a background tab's timer throttling doesn't touch the proofs, and a position is evidence in a strong sense: it is sent only for samples the audio output has played. The same path carries the sample requests (worklet → page → worker and back), so a page that is really frozen starves the audio and the reports together. A slept machine runs none of it.

What that reading can't settle, and is not verified: a real hidden tab. Playwright can't hide a page (QA). What I could show instead is in the e2e "with every timer of the page held back for eight seconds…": the page's `setTimeout` and `setInterval` are held for longer than the tolerance while the click plays (a probe timer of the test's own proves the hold held), the beats keep coming up, and the session has all of it. The worker's and the worklet's own globals are not held by that script; the source says they use no timer on this path.

**Cases covered** (each with a test named for it, in `sessionTracker.test.ts`, `usePracticeTracker.test.tsx` and `FreePracticePage.test.tsx`):

- QA's repro: 5 s of click, the clock half an hour on with nothing run, Pause: no session at the real minimum and nothing claimed on today's line; with 40 s heard, a session of 40 s. In e2e (`page.clock.setSystemTime`): a row of about 5 s, where the build before logs 1,805.
- The gap, then the sound carrying on: one session of both stretches with its first start, none of the sleep (unit and e2e).
- The gap, then Pause as the first event; then the page left (`pagehide`), the screen unmounted, the page shown again, a BPM step, a meter change as the first event: none takes any of the gap.
- The gap straddling the idle hour: 50 minutes heard, asleep to 1 h 20: 3,000 s. Asleep inside the hour and heard again up to it: both stretches, capped at the hour. Asleep for five hours with the idle stop's timer as the first thing to run on waking: what was heard, and the page says it paused.
- A gap while the page is visible (the page tests' default) and while hidden (the keepalive row has no sleep in it).
- The BPM's share: a minute at 100, ten seconds at 140, a night with 140 on show: 100, 70 s. A BPM or meter chosen after the gap and never proven has no time at all.
- A background tab is not asleep: ten hidden minutes with the synth reporting are ten minutes (unit); timers held back (e2e).
- A player that says it plays and never proves it has played nothing (a start the system never let sound).
- Silent time through and after a sleep proves nothing; proofs while paused start nothing; several gaps in one session; a clock set back between proofs; StrictMode; a loop's screen asks for no proof.

**Tests that changed meaning.** Free practice now counts nothing without positions, so the fakes had to say what a real synth says. `FakePlayerEngine` has `sounding` (the last `stateChanged` fired, false again at `pause()` / `stop()`) and `runFor(ms, advance?)`, which moves the clock in one-second steps and fires a `position` at the start and at each step while it sounds. The page test's `seconds(n)` and "left running"'s `minutes(n)`, and the hook test's free `seconds(n)`, go through it; a machine asleep is the clock moved by hand (`asleep(n)`). Three of Test's cases used a bare clock jump to mean "a timer that ran late" and expected an hour to be logged for it; a bare jump is now a sleep, so:

- "a timer that fires late ends the session at the hour" sounds through its five hours (a throttled tab at its worst) and still logs 3,600 s.
- "a press after the hour is up takes nothing back" is the lid closed after ten minutes for eight hours, then Pause: 600 s, where it expected 3,600 before. Both guards now cover it.
- "nor does any other press after the hour" sounds through eight hours with no timer run, steps the tempo, sounds on, and is paused at the next check with 3,600 s. This is the one that still fails without Test's press-after-the-hour guard.

**Should the same guard apply to a recording's hidden-page time (Unit 21)?** Yes, and it is not built: it is more than a few lines. See "Choices for Shane", 1.

### Layout: one pass for issues 2, 3, 4 and 8

**How the page is laid out now.** It is a window, not a document.

- `fillsWindow(pathname)` (`routes.ts`, true for `/practice`) has `AppShell` make `main` a column as tall as the window. The app's banner takes what it needs at the top and the page (`flex-1`) has the rest.
- The panel is a column. Its spare height goes above the beat display (`flex-1`, `justify-end`), so the beat, the meter, the tempo, Tap and Play, the volume and "Metronome sounds" sit at the window's foot. When the connection drops the banner takes its room from that spare height: the heading and the rows under it move down, nothing a hand is on moves.
- **Every line has its row from the first render** (`statusRowsClass` in `freeLayout.ts`): a block of fixed grid tracks at the top of the panel, 20 px for today's line, 20 px for the pause nobody pressed, 40 px for the session's notice (two lines on a phone). A line that is longer than its track overflows downward into the spare room and pushes nothing; the notice is last because a refusal with "Try again" is the tallest (about 54 px). At the top, not under the controls: under them the rows would cost Play 80 px of reach, or sit behind the tab bar as they did.
- **"Metronome sounds" is the last thing in the column, in a cell as tall closed as open** (`h-11`). Opened, its fields run on below the page's foot and the document scrolls to them; padding on the open `<details>` lifts them clear of the tab bar. In a bottom-anchored column a row that grew would have pushed everything above it up; this way nothing above it moves.
- **The heading and the gaps follow the window's height**: a new `tall` variant (`index.css`, over 46rem). Without height to spare the heading is `sr-only` (the nav says where this is) and the gaps are 8 px; with it, 12 px on a phone and 16 px from 768 px.
- **Tap** is 56 px tall and fills its side of the row up to 160 px (115 x 56 at 390 wide, 100 x 56 at 360), at the row's near edge, 32 px from Play (it was 57 x 44 and 16 px away).
- The volume slider's `flex-[1_1_5rem]` is a width in a row and was 80 px of height in the column it sat in; it has a row of its own now, which gave 36 px back.
- In a `short` window (a phone on its side) the panel is still the two-column grid laid out from the top; the rows sit under the controls, today's line and the pause sharing one (they are never both long: the silent line is only said while the click runs, when nothing has paused).

**Measured** (Chromium, the e2e build; "scroll" is how far the page can scroll):

| Window                             | Scroll | Play (top to bottom) | Notes                                                                                         |
| ---------------------------------- | ------ | -------------------- | --------------------------------------------------------------------------------------------- |
| 390 x 844                          | 0      | 596 to 660           | Play's middle at 74% of the window                                                            |
| 390 x 844, offline                 | 0      | 596 to 660           | No control moved when the connection dropped; the rows moved down 122 px with the banner      |
| 390 x 664                          | 0      | 420 to 484           | 68%; 28 px to spare                                                                           |
| 360 x 640                          | 0      | 396 to 460           | 67%; 13 px to spare                                                                           |
| 844 x 390                          | 0      | 96 to 152            | The rows end at 321                                                                           |
| 820 x 1180, 1440 x 900             | 0      |                      | Also 1280 x 720                                                                               |
| 375 x 553                          | 79     | 388 to 452           | Tab bar's top at 496: Play, Tap and the tempo are in the window before any scroll             |
| 320 x 568                          | 47     | 371 to 435           | Tab bar's top at 511: the same                                                                |
| 667 x 375                          | 18     | 90 to 146            | Not asked for. Everything is above the tab bar; what scrolls is the page's own bottom padding |
| 390 x 664, "Metronome sounds" open | 158    | 420 to 484           | Nothing above the sounds moved; scrolled to the end, the last field is above the tab bar      |

The beat's number (117 px on a 390 px phone) and the BPM (36 px) are the two largest pieces of text at every size, asserted from computed font sizes. Every target is at least 44 px (the audit in `design.spec.ts` runs at every size above).

**What the layout pass does not hold**, each said here so nobody takes it for covered:

- **Offline in a window with no height to spare, the banner still pushes the page.** At 390 x 664 the banner's 122 px meets 28 px of spare room: the page scrolls 94 px and the controls move down by that when the connection drops (Play ends at 578, the tab bar's top is 607, so it is still in the window). The same in a phone on its side. The brief asks for offline at 390 x 844, which holds. The other way is a one-line banner on this page (Choices, 4).
- **A refused session's "Try again" card** is taller than its row and runs 14 px over the gap under it. On a phone it clears the beat's marks (asserted) but can lie over the top of the beat's number's line box at 360 x 640, where the spare room is 13 px. It is the rarest line.
- **The player's own failure and "Couldn't load your settings…"** are drawn in flow above the beat and take their height from the spare room; in a window without that room (360 x 640) they push the controls down. Both are failure states with the controls off or on defaults.
- **Tablet and laptop look different**: the controls sit at the window's foot there too, with the spare room above the beat, where they used to sit under the heading. That is what makes the banner's coming move nothing at every size (Choices, 3).
- 667 x 375 scrolled 0 px for QA and scrolls 18 px now (the reserved rows).

### Issue 6: time that isn't counted is said

With the volume at 0 while the click plays, the page says "Volume is at 0, so this time isn't counted." (`SILENT_UNCOUNTED_COPY`, fixed copy) in today's row, and today's line is hidden for as long. It is in a `role="status"` region that is on the page, empty, from the first render, so a screen reader hears it when it arrives; its text does not change while it stands, so it is heard once (tested with a `MutationObserver` over a minute of changes). Said only while the click runs: paused time was never going to count. `silent` is worked out once in `MetronomePanel` and handed both to the tracker and to the line, so what is said and what is counted can't disagree (a test raises the volume to the quietest step, which counts, and the line goes).

### Files

- Rules: `src/features/practice/sessionTracker.ts` (`SOUND_PROOF_GAP_MS`, `provenAt`, `needsProof`, `countedUntil`, `proveSounding`, `withStretchStarted`), `trackerFeed.ts` (`needsProof` for free practice), `usePracticeTracker.ts` (`trackerNow`, the position listener).
- Page: `src/features/freePractice/MetronomePanel.tsx`, `FreePracticePage.tsx`, new `freeLayout.ts` (the two class strings and the sizes they were measured at), `freeSetting.ts` (`SILENT_UNCOUNTED_COPY`).
- Shell and shared: `src/lib/routes.ts` (`fillsWindow`), `src/features/shell/AppShell.tsx`, `src/index.css` (`tall`), `src/features/player/PlayerControls.tsx` (`MetronomeVoiceControls` takes a `className`).
- Tests: `sessionTracker.test.ts` (+26), `trackerFeed.test.ts` (+2, 2 updated), `usePracticeTracker.test.tsx` (+15), `FreePracticePage.test.tsx` (+20, 3 rewritten), `routes.test.ts` (+9 rows), `src/test/fakePlayerEngine.ts` (`sounding`, `runFor`, `SOUND_STEP_MS`).
- e2e: `tests/e2e/free-practice.spec.ts` (+3), `design.spec.ts` (+4, and the audit's sizes), `offline.spec.ts` (the `test.fixme` is a passing test; the first offline test asserts one window at every size where it pinned the overflow), `freePracticePage.ts` (`placedParts`, `only`, `FREE_CONTROLS` / `FREE_ROWS` / `FREE_PARTS`, `ONE_WINDOW_SIZES`, `SMALL_WINDOW_SIZES`, `uncountedLine`, `volumeSlider`, `soundsToggle`).
- Docs: `AGENTS.md` (Free practice: the proof of sound, the layout's rules and sizes, the silent line, the fake synth and the e2e patterns), `docs/plan.md` (Unit 23's scope, walk-throughs and acceptance for the sizes, the rows, the proof of sound and the silent line; the Open human checks row), `docs/review-checklist.md` (a sentence and an example on the "Practice recorded that didn't happen" row).

### Async windows and inputs (added in this round)

- **Between two positions while it sounds.** Any input (a BPM step, a meter change, the volume to 0, Pause, the page hidden or shown, `pagehide`, unmount): each banks the stretch up to `countedUntil`, which is now unless the last position is over 5 s old. A late position after any of them: after a stop or with the click silent it is ignored (nothing sounding); after a BPM or meter change it proves the new stretch.
- **Between the engine's "playing" and the effect that opens the session.** Positions arrive first: ignored, there is no session yet. The session then opens with its own start as its first proof.
- **Between the engine's "stopped" and the effect that hears it.** A position already on its way from the worker arrives: it moves `provenAt` by milliseconds; the stop then banks to now. alphaTab also reports a position for the seek back to the bar's start at a stop: the same.
- **A silence longer than the tolerance**, then: a position (the gap is cut, a new stretch starts); a stop, `pagehide`, unmount (banked to the last proof); `visibilitychange` (proves nothing; the state is unchanged); a change of BPM or meter (banked to the last proof, the new stretch starts unproven beyond its own start); the idle stop's timer (the same as a stop).
- **The page hidden.** The listener is on the player, so proofs go on with no render. Unmount removes the listener before the last sync ends the session.
- **A metronome sound change** hides positions while the engine rebuilds (about a second): inside the tolerance, so the stretch keeps its time. If a rebuild ever took over 5 s, that silence would be left out, which is true: nothing sounded.

### Break checks

Each new test was run against the code with its rule taken out (a script that copies the file, applies one edit, runs the tests and puts the file back):

- The tolerance set to infinity: 18 of the reducer's new cases fail.
- No position listener in the hook: 81 fail (every free case that counts time). The feed not asking for proof: 23 fail (every "asleep" case, at the hook and on the page).
- A late proof that doesn't cut the gap: 13 fail. A stop that counts to now whatever the last proof: 39 fail. The tolerance added on after a gap: 15 fail. A new stretch that keeps the old proof: 3 fail (the BPM's share).
- The silent line said while paused too: 2 fail. Never said: 4 fail. Today's line left beside it: 1 fails.
- One broken build for the e2e (the tolerance infinite, the rows' fixed tracks removed, the page not given the window): "a machine asleep…" fails with 1,805 s, "awake again…" with 1,810 s, and the three layout tests fail at the lines that name their rules ("said in today's row", "Play is in the lower half", the controls' boxes after the banner).

### Results

- `npm run check`: typecheck, lint and format clean. Vitest: 178 files and 7,855 tests pass (7,782 after Test; 73 added), 2 skipped as before. The same three files fail as in every stage's note, for the same reason and no other (this worktree has no `node_modules` of its own): `tests/unit/sweep-cli.test.ts` (29 tests that can't start `tsx`), `alphaTabEngine.metronome.test.ts` and `alphaTabEngine.cymbals.test.ts` (two suites that can't read the soundfont). So the command exits 1 here and is green otherwise.
- **One test outside this unit is on the edge of its wait**, and Review should know: `src/features/auth/forcedSignOut.test.tsx`, "keeps the practice being played…", waits Testing Library's default second for the play screen's lazily imported chunk. While the e2e's preview server was up and other work was running it failed in one full run and in 5 of 7 runs of its file alone; with nothing else running it passed 3 of 3 with this round's changes, 5 of 5 on the commit before them, 3 of 3 with each changed file it loads put back one at a time, and in the last full run. With the wait lengthened in a scratch copy it passed 4 of 4 under the same load. QA saw the same file fail once under load. Not changed here.
- `npm run build -- --mode development` passes.
- e2e on port 4323 (nothing was listening; rebuilt first; the server was stopped after): the unit's own at phone, tablet and desktop, which is `free-practice.spec.ts` (13 tests) and the free practice tests of `design.spec.ts` (5), `offline.spec.ts` (2) and `stats.spec.ts` (the throwaway user's): **59 passed, 4 skipped** (the two phone-only tests on the other two sizes). The whole suite was not run again, and the seed user's Stats test was not run (it fails until the shared stack is reseeded, as before).
- `tests/db` was not run: nothing in the schema changed.
- No other unit's screenshots were rewritten.

### Not verified

- **A real closed lid, a real locked phone, a real background tab.** Sleep was a moved clock (unit tests and `page.clock`), a background tab was held timers. All three are in the plan's Open human checks row for this unit, rewritten for what should happen now.
- **Safari, Firefox, an iPhone, an installed app.** Everything ran in Chromium. On iOS in particular: whether positions arrive at all within five seconds of each other on a slow phone (if they did not, real practice would go uncounted, which errs on the right side but would be a bug).
- **Whether `provenAt` can be faked by something that isn't sound.** alphaTab also fires a position for a seek. Every seek on this page comes from a press (a stop, a meter change), so it can only prove the moment of that press, and the silence before it is already cut. Read from the code, not attacked further.
- The seed user's Stats e2e and `tests/db/seed.test.ts`, as before: the stack is shared and was not reseeded.
- Anything heard.

### Choices for Shane (each built as the default unless it says not built)

1. **A recording's hidden-page time (Unit 21) has the same hole, and it is not built.** A YouTube recording counts while the page is hidden for as long as the video says it plays. Close the lid mid-video and open it later with the video still "playing", and the time asleep is logged; there is no idle stop there, so it is bounded only by the day's cap. It is not a few lines, because the proof has to be a different one: a recording's only clock is the video's own, read by polling on timers, and a background tab throttles those to a second and then to a minute, so "a proof every five seconds" would call a throttled tab a gap and lose real practice. The right rule there is to count, between two readings, no more than the video's own time moved (over its rate): a sleep moves the wall clock and not the video. That is a rule of its own in the reducer, with seeks, rate changes, a video that ends and adverts to decide. **Recommendation: build it next, as a small change of its own.** Other ways: leave it (it needs the video to still say it plays on waking), or cap a recording's session at the video's length.
2. **Loops and the tab are not given the guard either** (not asked for). Their time stops when the page is hidden, but a lid closed with the page on show isn't always reported as hidden. Marking them `needsProof` is one line (the positions are the same ones), but every player test that moves the clock without the synth reporting would have to say which it means, some hundreds of them. Recommendation: do it with 1.
3. **The controls sit at the window's foot at every size**, tablet and laptop included, so that the banner's coming moves nothing anywhere. The other way: keep the old layout from 768 px (controls under the heading) and accept that Play moves by the banner's height (62 px) when a laptop's connection drops.
4. **Offline in a short window the banner still pushes the page** (a phone's browser at 390 x 664, a phone on its side). Built: nothing, it is as it was there. The other way: a one-line banner on this page, which is a change to a shared component.
5. **The lines are at the top of the page**, under the heading, not under the controls. Today's line reads as a subtitle there. The other way (under the controls) costs Play 80 px of reach or puts the lines behind the tab bar.
6. **The heading is hidden in a window under 736 px tall** (it is still there for a screen reader). A phone's browser has no room for it; the tab bar and the sidebar say "Free practice".
7. **Five seconds of tolerance.** Two seconds would count less in the worst case and risk dropping real time on a slow phone; ten would forgive longer stalls and allow ten uncounted-for seconds per silence.
8. **The silent line is said only while the click runs.** The other way: say it whenever the volume is at 0, before Play is pressed ("what a press will do is on the page before the press"). Built as the brief words it; one condition to change.

## Build (merge of main, Units 22 and 23 together)

`origin/main` (19 commits: Unit 22 "Practice outside the app", weekly streaks, the forced sign-out test fix, the product principles with `docs/product-evidence.md`) merged into `unit-23`, with no change to what Unit 23 does. Unit 22 was built and merged first, so this unit's `free` is the fourth kind in the list of every session, beside the loop's, the whole song's and Unit 22's `outside`.

### What conflicted

31 files: `AGENTS.md`, `docs/plan.md`, `docs/release.md`, `scripts/seed-data.ts`, `scripts/seed.ts`, `src/features/loops/useLoops.ts`, `src/features/practice/` (`sessionsApi.ts` and its test, `songSessions.ts`), two page tests (`LoopPracticePage.test.tsx`, `SongOverviewPage.test.tsx`), `src/features/stats/` (`totals`, `records`, `badges`, `songTime`, `loopProgress`, `StatsPage`, `RecordsList`, `SongTimeBars` and the tests of those, and the tests of `heatmap`, `neglected`, `streak`, `visitSummary`), `src/lib/schema.ts` and `tests/e2e/stats.spec.ts`. Most were the same shape: each unit had added its kind in the same place (a union member, a branch, a describe at the end of a test file). Every test of both sides is kept: in each test file git had interleaved the two units' describes, so main's was taken whole and this unit's appended whole from `HEAD`, and each file was then compared with both sides (only additions against each, bar import lines).

### Judgement calls (where both sides were not simply kept)

1. **One predicate for "a loop's session".** Unit 22 has `isLoopPractice` (`src/features/stats/sessionDay.ts`); this unit had `isLoopSession` (`songSessions.ts`) and `isLoopStatsSession` (`totals.ts`) for the same question. `isLoopPractice` is kept, widened to leave out `free` too, and this unit's two are gone; their test ("is told apart from a loop's session, which may carry no mark") stays in `totals.test.ts` and calls `isLoopPractice`. `isLoopSessionRecord` (tracker records) is unchanged. `TimedPractice.kind` gained `'free'`, so `sessionDay`, `compareSessions`, the ranges, the daily and weekly streaks, the heatmap and the records take a free session with no code of their own.
2. **`uniqueById`** is main's, in `src/lib/fetchAllPages.ts`; this unit's copy in `sessionsApi.ts` is gone and the free read uses the shared one.
3. **`fetchAllSessions`** reads four tables and sorts with Unit 22's `compareSessions` (by day, an entry added by hand first in its day, then by start), not by start alone as this unit had it. For timed sessions the order is the same.
4. **"Where the time went".** `TimeBySong` has both `free` and `outside`. The bars' scale is the longest named row, a song or "Free practice" (this unit's rule); with neither, the larger of "Other" and "Outside the app" (Unit 22's). The rows are the songs and "Free practice" by their time, then "Other", then "Outside the app" (`timeRows` gained the `outside` row; `SongTimeBars` draws from it alone). The outside row keeps Unit 22's test id (`song-time`), the free row this unit's (`free-time`), since each unit's tests and e2e count by them.
5. **The longest session's shape** is Unit 22's (`day`, local midnight, for every kind), not this unit's `startedAt`; this unit's test of a free longest session now expects `day`. `LongestSessionOf` has `outside` and `free`.
6. **Stats' empty state** has all three ways on: "Add practice", "Go to Songs", "Free practice", and one sentence naming both ("…practise a loop, play to the metronome in Free practice, or add practice you did away from the app.").
7. **"In the app that day"** in Unit 22's "Add practice" form counts free practice (it is the app's own time; `appSecondsOnDay` is "everything not added by hand"). Nothing was coded for it; the comment says so and a test pins it.
8. **Each unit's test mocks answer the other's table.** `StatsPage.test.tsx`'s `serve` takes `outside` and `freeSessions`; `isOtherSessionTable` names both; Unit 22's `serveWithOutside` answers `free_sessions` with no rows and this unit's "fails whole" mock answers `outside_practice` with none (without that, a mock's fallback rows, the loops, were read as the other kind). The two page tests serve all four tables.
9. **`tests/e2e/stats.spec.ts`.** The oracle's `Session` carries both flags. Two fits, both in this unit's own expectations. The expected place of the "Free practice" row with no song under it was `rows.length`, which is after "Outside the app" now that Unit 22 pushes that row last; it is `songs.length`. And this unit's test of the Songs flame expected "Practice streak: 6 days": with weekly streaks the flame adds the weeks, and the free days count in them, so it now takes main's own oracle (`headerStreakText`) and expects "6 days, 2 weeks" or "3 weeks" by the weekday it runs on. It failed at all three sizes before that change, which is the proof that free practice days keep a week on the real page.
10. **`freeSetting.ts`**: the type the page's two sums take (`MaybeFree`) accepts an entry added by hand (a type only; such an entry is skipped as every other kind is). Two tests added: an entry never moves where the page opens, and is never "free practice today".
11. **The seed** has both (`outside` on days 18, 23 and 45 with nothing else on them; `freeSessions` on days 12, 5 and 1, days already practised), so neither moves the other's days or the longest session.
12. **Docs.** `AGENTS.md` keeps both sections, Unit 22's first; what each said that is no longer true was rewritten (a "third kind", the three predicates, the bars' scale, which tables a component test serves). `docs/plan.md`: Unit 23's "whichever is built second" now says Unit 22 was first; the Open human checks table is main's with this unit's row after Unit 22's. `docs/release.md`: both units' rows, and the note on the order of the two migrations says what is true now (Unit 22's `20261206000000` is merged and earlier, this unit's `20261206010000` later, so neither needs a new version).

### Tests added for the two units together

- `streak.test.ts`: a week of only free practice keeps the weekly streak (and without it the run breaks); a weekly streak from free practice alone; a day counted once with an entry added by hand on it. `records.test.ts`: the longest weekly streak through a week of only free practice; a tie between a free session and an entry on one day.
- `sessionDay.test.ts`: a free session's day, kind and place in a day's order. `totals.test.ts`: free time is the app's own on its day, and both kinds count in a period. `songTime.test.ts`: the four parts add up, the order of the rows, the scale with both. `sessionsApi.test.ts`: "fails whole" for each of the four tables. `freePracticeLogic.test.ts`: the two above.

### Database

- The shared local stack was not reset or reseeded. It already had Unit 22's migration. This unit's (`20261206010000`), applied by `psql` in Build and never recorded, is now recorded: `npx supabase migration repair --status applied 20261206010000 --local`, after checking the table on the stack is the migration's (columns, both policies, the trigger; the file has not changed since it was applied) and that the CLI's list matched this branch's folder but for that one line. Main added no other migration. A checkout without this unit's migration file (main's, until this merges) will now be told by `supabase migration up` that the stack has a version it lacks, as this worktree was about Unit 22's.
- `npm run db:types` gives exactly the file git merged: `outside_practice` and `free_sessions` both, no hand edit.
- `package.json` and `package-lock.json` did not change on main: nothing to install.

### Runs

- `npm run check`: typecheck, lint and format clean. Vitest: 184 files and 8,121 tests pass, 2 skipped as before. The same three files fail as in every stage's note, for the worktree's reason and no other (no `node_modules` of its own): `tests/unit/sweep-cli.test.ts` (29 tests), `alphaTabEngine.metronome.test.ts` and `alphaTabEngine.cymbals.test.ts` (two suites that can't read the soundfont). So the command exits 1 here.
- `npm run build`: passes (the Free practice chunk is 53.6 kB, 25.8 kB gzipped).
- `tests/db/free-sessions.test.ts`: 52 pass. `tests/db/outside-practice.test.ts`: 25 pass. Each run alone against the shared stack; `npm run test:db` whole was not run (its seed test replaces the seed users).
- e2e on port 4347 (nothing was listening before; Playwright built with `--mode development` and started the preview itself, and nothing listens there now), at phone, tablet and desktop:
  - `free-practice.spec.ts`, `stats.spec.ts`, `outside-practice.spec.ts`: 86 passed, 4 skipped (their own size-bound skips), **3 failed**: the seed user's Stats test at each size, at "The seed user has no free practice sessions (Unit 23): run npm run db:seed". The stack's seed user has Unit 22's entries and not this unit's sessions, and the stack was not reseeded. It passes that line only after a reseed; nothing past it has been run against a seed with both.
  - The free practice and Stats tests of `design.spec.ts` (the five free practice tests, "before any song" and "the library, the song page…", which audits Stats with "Add practice" and "Added by you"), the two free practice tests of `offline.spec.ts`, and this unit's Stats test again after its fix: 28 passed, 2 skipped (the phone-only offline test at the other two sizes).
  - The rest of the e2e suite was not run.
- No screenshot of any unit was rewritten by a run.

### Held to the new `docs/product.md`

Nothing in the app was changed for it. What it says that Unit 23 as built does not meet, for the orchestrator:

- **"A screen used at the kit fits one window without scrolling"** (Rules for a design, principle 5). The Free practice page scrolls in windows smaller than the unit's acceptance names (375 x 553, 320 x 568; "Metronome sounds" is below the fold there), and offline in a window with no height to spare (a phone's browser at 390 x 664, a phone on its side) the banner pushes the page. Both are in this note as choices for Shane.
- **"When in doubt count less"** (principle 1). Two places count where there is doubt: a click at the slider's lowest step above 0 (5%) counts as heard, and up to five seconds of each silence between two proofs of sound are counted. Both were decided in Test and QA fix round 1 with their reasons.
- **"What a unit's section says"** asks for the trade-offs with the principle that decided each, and for what the unit bets on. Unit 23's section in `docs/plan.md` has "Decided by the agent" and no principle named beside a choice, and does not name bet 8 of `docs/product-evidence.md` ("Free practice and songs from a link are enough for a first day"), which it leans on. A docs gap only.
- Not a contradiction, but new with the merge: Stats' empty state now offers three ways on ("Add practice", "Go to Songs", "Free practice"). It is a screen read between sittings, so principle 5's "one main action" doesn't bind it; said here because neither unit designed the three together.

## Test (round 2)

A second pass over what changed since the first Test and QA: the fix round (`36ea64d`: the proof of sound, the layout pass, the silent line) and the merge of `origin/main` (`2f1c5b4`: Unit 22's practice outside the app and the weekly streaks beside this unit's fourth kind). Nothing else was tested again.

### Summary

The proof of sound was written before its tests, so it was attacked from both sides: every way a silence could still be counted, and every way real practice could be lost. The first side found two ways that worked, which are one hole seen at two levels; both are fixed here, each with the test that failed first. The second side found none, and the room the five seconds have was measured. The layout pass holds at every window the unit names; one bug at a larger text size is logged and pinned. The merge's sums agree with each other and with sums made by hand, with all four kinds in one table.

**App code changed by this stage** (20 lines of code and their comments, in five files; Review should read them as it reads Build's):

- `src/features/practice/sessionTracker.ts`: `OpenSession.unheard`, `countedUntil`, `withStretchStarted`, `proveSounding` (bug 1).
- `src/features/player/playerEngine.ts` (`EngineEvents.position` gains `seek?`), `alphaTabEngine.ts` (passes alphaTab's `isSeek` on), `PlayerService.ts` (passes it on to `position` listeners), `src/features/practice/usePracticeTracker.ts` (the proof listener leaves a seek out) (bug 2).

No test ids were needed.

### Bugs found

1. **Silences added up to a session. Medium. Fixed** (`sessionTracker.ts`). The start of every stretch (the player saying it plays, a change of BPM or meter, the volume raised from 0) stood as that stretch's first proof, and a stretch counts to "now" while its last proof is under five seconds old. So with nothing sounding at all, anything that starts a stretch bought up to five seconds: Play and Pause ten times, four seconds each, with not one report from the synth, was a session of 40 seconds; a tempo stepped every four seconds for a minute after a sleep added the minute; so did tapping the tempo. The code's own comment said "a silence can never make a session by itself", which held for one silence and not for several. Now a stretch is `unheard` until the player reports in it and counts nothing until then; its first report still makes it count from its start (the first sample can be a second after "playing"), so nothing real is lost: a tempo step while it really sounds is followed by a report within 30 ms. Tests that failed first: six in `sessionTracker.test.ts` ("silences never add up to a session"), and two of the made-up sittings' properties.
2. **A move reported by the synth stood as proof of sound. Medium. Fixed** (engine, service, hook). Found by taking the sound away in a real browser (the audio contexts suspended, alphaTab still saying it plays): with nothing played, alphaTab still reports a position for every move it makes, a change of speed and a new range and a stop's return to the start (`isSeek` on its event), and each one reached the tracker as a proof. So fix 1 alone would not have held in a browser: the press starts an unheard stretch, and the move's own report "hears" it a few milliseconds later. Measured before the fixes: 3 s of click, the sound taken, 7.5 s of nothing, then a tempo step, a meter change and Pause two seconds apart logged 7 s. The engine now marks such a position `seek` (one optional field, so every other listener reads positions as before), the service passes it on, and the tracker's listener leaves it out. Tests that failed first: two in `usePracticeTracker.test.tsx` ("a change of tempo is reported by the synth as a move…", "nor is the move back to the start that a stop reports…"), one each for the engine and the service, and the e2e below (a row of 15 s where 8 is the most allowed).
   - What is left, inside the stated tolerance and pinned in the e2e: alphaTab's audio output reports frames it had played and not yet reported when it is next reset (`resetSamples` flushes its accumulator; read in the built worklet), so the first press after the sound is taken shakes out one late, genuine report, and that press's stretch can count up to five seconds, once. Every press after it counts nothing. With both fixes the same sequence as above logs 5 s (3 heard, 2 on trust after the first press), and Play and Pause with the sound still gone log nothing.
3. **With text at 125%, the pause nobody pressed is drawn over the session's line. Low. Open** (a layout change, not a few lines). The rows are fixed tracks, which hold their words at the size they were tried at (checklist 6, "Words in a box that can't grow"). At 125% "Paused after an hour. Press Play to carry on." wraps to two lines in a 360 px window and in a phone on its side, and its second line lies over whatever the session's row holds: "Practice saved on this device…" after an idle stop offline, or the "Couldn't save…" card. Measured at 360 x 640 offline: the pause's line at 222 to 272 px, the kept session's at 247 to 297. At 390 px wide it fits. No control moves at any size. Repro: text size 125%, a 360 px phone, offline, Play, leave it for the hour. Pinned as it is in `free-practice-layout.spec.ts` ("…every row full" expects the overlap in exactly those two windows), with a `test.fixme` beside it for what should happen; its body was run once without the marker and fails at "at 360 x 640, text at 125%".
4. **Two of this stage's own e2e bounds were loose and are tightened**: "real practice is not lost" measured from the first report, which left the stretch before it out of the comparison, and it passed once on a build with a two-second tolerance; it now measures from the moment the player says "playing", and failed three runs of three on that build.

Not bugs, measured and written down so nobody takes them for covered:

- In a phone on its side offline, "Practice saved on this device…" is drawn at 383 to 403 px in a 390 px window: cut by the window's foot until scrolled to (the page scrolls 33 px there). This is the layout pass's stated limit "offline in a window with no height to spare", with its consequence said. Pinned.
- In a phone on its side, opening "Metronome sounds" takes its width from the volume slider, which goes from 107 to 48 px (23 QA issue 11, left as it was). Pinned at "still 44 px".
- In a phone on its side today's cell is as wide as its words (`whitespace-nowrap` in an `fr` column), so the silent line and a very long today's line move the boundary between it and the pause's cell. Nothing visible moves: the two lines are never both long. The spec compares the rows' tops and bottoms.
- A clock set back under a stretch still counts as nothing until it passes the stretch's start again (the rule every kind has had since Unit 09), so a clock put back an hour mid-click loses the practice after it. A clock set forward by under five seconds counts those seconds; by more, it is a gap.
- The refused session's card runs 14 px over its row; at the unit's windows it is clear of everything (7 px above the beat at 360 x 640), and at 375 x 553 and 320 x 568 its last 6 px lie over the top of the beat display's box, clear of the marks.
- Unit 22's tests never said that Sign out waits for practice being added by hand (`unsentWrites.ts` does wait; no test named `outsideKeys`). It does, and now a test says so.

### Does five seconds have room

Yes, on both sides, by a wide margin; it should stay.

**How long reports are really held back while the click sounds** (Chromium, the e2e build, this machine; reports of samples played, seeks left out):

| While                                                                       | Longest silence                                                                                                 |
| --------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------- |
| Simply playing                                                              | 30 to 60 ms; about 93 reports a second                                                                          |
| From "playing" to the first report                                          | 57 ms after "playing", 102 ms after the press (warm); 1.1 s cold in Build's note; the spec holds it under 2.5 s |
| Around a step of the tempo                                                  | 28 ms                                                                                                           |
| Around a change of meter                                                    | 22 ms                                                                                                           |
| Around a change of the metronome's sound (the rebuild that hides positions) | 51 ms                                                                                                           |
| The same with the page's main thread six times slower                       | 285 ms; 30 ms while simply playing                                                                              |
| The same twenty times slower                                                | 2.6 s and 3.2 s (two runs)                                                                                      |
| The main thread held for 3 s, and for 7 s                                   | 3.0 s and 7.0 s: a report is a message, and waits for the thread                                                |

So the tolerance is fifty times the longest silence seen at normal speed and seventeen times the longest at a sixth of the speed. The one thing that reaches it is the page's own main thread held for over five seconds, and then the audio starves too (the samples are asked for through the same thread), so little that sounded is lost. Two seconds would have been wrong: a build with a two-second tolerance drops the three-second hold (the e2e fails on it) and would drop a sound change on a very slow device.

On the other side, what can be counted with nothing sounding is now bounded by one tolerance per loss of sound, not per press: the last five seconds before a stop or a change are taken on trust once a stretch has been heard, and the first press after the sound goes can count up to five more (bug 2's remainder). Neither can be repeated without real sound in between, so they can't make a session.

Not measured, because Playwright can't make them: a real hidden tab, Safari, a phone. They are in the plan's Open human checks row for this unit, which gained "take a call mid-click, then press the tempo's steps and Tap".

### Tests added

**Vitest, pure** (`sessionTracker.test.ts`, 31): silences never adding up (starts, tempo steps, taps, meters, the volume down and up, and 29 heard seconds never made up to 30); a stretch that is heard counting from its start (a first sample at 4.9 s, at exactly the tolerance, a millisecond over, a minute late; a report in the start's own millisecond; a tempo step mid-click losing nothing; ten four-second stalls keeping their time); each further kind of first event after a gap (another target, the volume to 0, a stop reported twice, a late report after a stop, reports before any session); the clock (set forward by 3 s and by an hour, set back, set back and then asleep); the proof with the 30-second minimum; and 400 made-up sittings from a seeded generator, checked against the rule restated as intervals and against three bounds that need no oracle.

**Vitest, the merge** (`src/features/stats/allKinds.test.ts`, new, 40): one month with a loop's sessions, a whole song's, free practice and entries added by hand, through `statsTotals`, `previousTotals`, `secondsByDay`, `appSecondsOnDay` / `addedSecondsOnDay`, `dailyPractice`, the heatmap, both streaks, `visitSummaryExtras`, `timeBySong` / `timeRows` / `songBarScale` / `barShare`, `practiceRecords`, `badgeProgress`, `loopProgress`, `dailySpeeds`, `latestSessionTimes` and `neglectedLoops`. The seconds agree across all of them (12,400 in the totals, the rows, the days and the map); each streak is cut by taking away the one session that held it (a day or a week of only free practice, of only an entry, of both); the rows of "Where the time went" are in order with free practice, "Other" and "Outside the app" together and scale to the longest named row; the longest session is named for each kind; the loop-only readers give the same answer with the other three kinds there or not.

**Vitest, hooks and components**: `usePracticeTracker.test.tsx` (18: the sound gone from the first Play, after a sleep, with the synth's move reports, at a stop, under StrictMode; the volume down and up; stalls inside and outside the tolerance; three goes across two sleeps and a pause; hidden then left; a forced sign-out as the first thing after a sleep; a player handed over late; loops, the tab and a recording exactly as before; and a loop's, a whole song's and a free session replayed from one outbox, StrictMode too). `FreePracticePage.test.tsx` (11: the sound gone through the page, tapped tempo included; the silent line said anew each time and never twice, not before the player plays, gone at a pause, agreeing with the count at every step of a walk, giving way to the idle stop's line; every row full at once; the heading). `StatsPage.test.tsx` (13: the empty state's three ways on; each kind alone as history; every kind at once in the totals, the streak, the rows and bars, the records, "In the app that day" and "Added by you"). `SignOutButton.test.tsx` (7) and `unsentSummary.test.ts` (1): every kind of session waiting is named and deleted only when named, and Sign out waits for an entry being added. `PlayerService.test.ts` and `alphaTabEngine.voiceReload.test.ts` (1 each): the seek mark.

**Playwright**

- `free-practice.spec.ts`, three, each at phone, tablet and desktop: **the sound taken away** (four seconds heard, the audio suspended, six tempo steps and a meter change, then four goes of Play and Pause: a row of what was heard and at most the first press's second and a half, nothing sent again); **real practice is not lost** (the main thread held three seconds, two sound changes, a tempo step and a meter change mid-click: the row is within a second and a half of the time from "playing" to Pause); **the tolerance's room** (the table above, held to under a second, and under half the tolerance at a sixth of the speed).
- `free-practice-layout.spec.ts`, new, phone project, five tests and one `test.fixme`: every window a phone gives the page (390 x 844, 390 x 664, 360 x 640, 844 x 390), the two smaller ones and text at 125%, in four states (nothing said; the longest today's line there can be, "Today: 23 h 59 min of free practice"; silent time; and every row full at once, with the refused card), asserting no control and no row moves, each line is one line in its row, no line lies over another, a control or the tab bar, Tap is 56 px and a miss from Play, and the heading is a heading everywhere and drawn only at 390 x 844; "Metronome sounds" opened and closed in each window; and the four stated limits pinned (offline in a short window, the sounds refused, settings unread, the sounds opened on a phone's side).

### Break checks

Every new test was run against the code with its rule taken out, by scripts that copy the file, apply one edit, run the tests and move the copy back (and check the files' hashes after).

- 32 edits for Vitest. The tracker and its feed: a start is proof again (17 fail), a report in the start's millisecond is none (1), a seek is proof (3), the service or the engine drops the mark (1 each), the listener not set up again when the player arrives (1), a loop given the guard (5), a recording given it (1), no silence a gap (29), a late proof not cutting the gap (8), the tolerance added on (22), a clock set back counted (1), silent time counted (2). Stats: free practice left out of the totals (14), drawn after the songs (6), the bars scaled to the songs alone (5), a free-only day or an outside-only day no practice day (21 and 18), free practice left out of "In the app that day" (2), read as a loop's (4), a free longest session named a loop's (2), folded into "Other" (9), the empty state without its link (1). Sign-out and the outbox: not waiting for an entry being added (3), not naming it (2), only a loop's session counted (5), a free session replayed into the loops' table (2). The page: the silent line said while paused (4), today's line left beside it (1), the tracker not told the click is silent (2), the heading hidden from everyone (1), the pause's line said in another row (2).
- Five broken builds for the e2e: this round's two fixes out, a two-second tolerance and a 44 px Tap (the sound-taken-away spec fails with 15 s where 8 is allowed, real practice with 10 s where 11.6 is the least, the layout spec at Tap's height; three runs of three); the heading `hidden` (fails at "a screen reader's heading at 390 x 664"); the rows as tall as their words (fails at "no row moved up or down"); the page not given the window (the offline pin fails at "no control moved at 390 x 844"); the sounds' cell left to grow and the two failure lines padded (the sounds spec and both failure pins fail).
- One test was dropped because no edit could fail it ("reports after the screen has gone are heard by nobody": with the screen gone there is no session for a report to touch). "The tolerance's room" can't be failed by the app's code: it measures alphaTab, and fails if its reports slow down.

### Results

- `npm run check`: typecheck, lint and format clean. Vitest: 185 files and 8,244 tests pass (184 and 8,121 after the merge; 123 added, in eight files and one new one), 2 skipped as before. The same three files fail as in every stage's note, for the worktree's reason and no other (no `node_modules` of its own): `tests/unit/sweep-cli.test.ts` (29 tests), `alphaTabEngine.metronome.test.ts` and `alphaTabEngine.cymbals.test.ts`. So the command exits 1 here and is green otherwise.
- `tests/db/free-sessions.test.ts`: 52 pass. `tests/db/outside-practice.test.ts`: 25 pass. Each run alone against the shared stack; `npm run test:db` whole was not run (its seed test replaces the seed users), and the stack was not reset or reseeded.
- `npm run e2e`, the whole suite once, on port 4391 (nothing was listening; rebuilt first with `npm run build -- --mode development`; the server was this checkout's and was stopped after): **793 passed, 94 skipped, 4 failed.**
  - Three are the seed user's Stats test at each size, at "The seed user has no free practice sessions (Unit 23): run npm run db:seed": known, the shared stack was not reseeded.
  - One was the environment: `stats.spec.ts`, "in a browser set to de-DE › every sentence on the Stats page is English…" on the desktop project, `net::ERR_ADDRESS_IN_USE` on the way to the shared stack's auth server (`page.goto` of the magic link, before the app was reached) near the end of the run. It passed at phone and tablet in the same run, and passes run again alone.
  - This round's e2e in that run: the three new specs of `free-practice.spec.ts` at each size (9 runs) and the five of `free-practice-layout.spec.ts` on the phone project all pass; its `test.fixme` (bug 3) and the layout spec at the other two sizes are among the skipped.
- Six screenshots under `docs/units/14-shots/` were rewritten by the run and put back. No scratch spec is left in `tests/e2e/`.

### Docs

- `AGENTS.md`, Free practice: what a proof is after this round (a stretch unheard until reported in, a seek no proof, the one late report), and the patterns: the sound taken away in a real browser, a guard tested from both sides with its room measured, a rule restated over made-up sittings, every kind at once, lines measured as words, and a script's line endings on Windows.
- `docs/review-checklist.md`: the "Practice recorded that didn't happen" row gained the attack on the evidence itself (what else produces it, and what counts before the first of it).
- `docs/plan.md`, Unit 23: the "Only while the click is known to sound" bullet and its acceptance line say the rule as it is now; the Open human checks row gained a call taken mid-click.

### For Readability and Review

- The two fixes change shared code in a small way: `EngineEvents.position` and `PlayerEvents.position` gained an optional `seek`. Nothing else reads it: `useClickBeat` and the service's own bar tracking take positions as before, a position that is no seek has exactly the payload it had, and `PlayerService.test.ts`'s exact-payload assertions still pass.
- Bug 3 (125% text) is the one open item of this round. The fix is a layout choice: let the pause's row grow, or give the pause and the session one row with the session's notice second.
- Build's choice 1 and 2 of the fix round (a recording's hidden time, and loops and the tab, have no proof of sound) are untouched; tests here pin that those three count by the clock exactly as before.
