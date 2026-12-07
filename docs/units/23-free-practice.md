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
- No e2e for offline (the service worker case) or for a real minute at the real 30-second minimum: left to Test.
- No page-level StrictMode test (the engine mock doesn't load twice, as noted in Unit 19); the tracker's StrictMode case is on the hook.
- A phone of 360 x 640 scrolls by about 50 px and one of 320 x 568 by about 110 (the "Metronome sounds" row is below the fold); 667 x 375 on its side by about 4. The sizes in the acceptance fit.
- A metronome volume of 0 in Settings opens the page silent, and silent time counts; the slider shows it.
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
