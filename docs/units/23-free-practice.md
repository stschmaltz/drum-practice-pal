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
