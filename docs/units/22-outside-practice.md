# Unit 22: Practice outside the app

## Build

### Walk-through as the users in `docs/product.md`

- **On day one with a song.** Nothing changes on any screen they use to play: the only new control is one quiet "Add practice" on Stats, beside the Period choice. A first-day user with no practice yet sees Stats' empty state, which now offers "Add practice" beside "Go to Songs" and says practice done away from the app counts too. Nothing prompts for it.
- **Missing a piece the unit assumes.** The unit assumes nothing: an entry has no song, no tab, no link, no loop. A user with no songs at all can add practice from the empty state and has a streak and a total the moment it is saved (tested: component and e2e).
- **Offline.** "Add practice" is off with "Adding practice needs a connection."; an open form's Save is off with its note and the handler refuses an Enter too; a delete's confirm is off the same way. Entries already added are in the persisted cache with every session, and count offline like the rest (their day is a date, so nothing about the device's zone moves them).
- No forced order, no chore (it is only ever added by choice, as the plan says when it breaks "don't invent chores"), no piece a song may lack. Built as written.

### Summary

- **Migration** `supabase/migrations/20261206000000_outside_practice.sql`: `outside_practice (id, user_id, practised_on date, minutes 1..1440, note 1..80 chars or null, created_at)`; a before-insert trigger refusing a day after the server's `current_date + 1` (23514, constraint `outside_practice_practised_on_not_future`) and setting `created_at`; RLS select / insert / delete own; `revoke all`, then `grant select, delete` and a column insert grant (`id, user_id, practised_on, minutes, note`); no update. Additive. Applied locally with `npx supabase migration up --local`, then `npm run db:reset` once to reseed (the stack is shared with other worktrees: the reset replaced the seed users there too, and the new table is now on that stack). Types regenerated. `OUTSIDE_MINUTES_MIN/MAX` and `OUTSIDE_NOTE_MAX_LENGTH` in `src/lib/schema.ts` with a mirror test.
- **One day function.** `src/features/stats/sessionDay.ts`: `sessionDay` (a timed session's local day from `started_at`, an entry's `practised_on` itself), `isOutsidePractice`, `isLoopPractice`, `compareSessions`. Every stats helper that buckets or ranges by day asks it: `practiceDayKeys`, `secondsByDay`, the totals' ranges (`practiceInRange`, by day key; `inRange` is kept for instants, the loops' `finished_at`), `heatmapWeekCount`, the records (the longest session now carries `day`, not `startedAt`), `timeBySong`. Loop-only readers (`dailySpeeds`, `latestSessionTimes`, passes in the badges, the loop-delete cache filter) ask `isLoopPractice`.
- **The third kind.** `AnySession = LoopSession | SongSession | OutsideSession`; `fetchAllSessions` reads all three tables to the end (the outside read dedupes by id across pages) and sorts with `compareSessions`. `StatsSession` gains `OutsideStatsSession`.
- **Each stats module, and whether it counts the kind** (each with tests in its own file, "practice added by hand (Unit 22)"): totals and the comparison with the period before, yes; days, yes; streak (Stats line, Songs flame, overview summary), yes; last two weeks, yes; heatmap and its span, yes; records (best day, longest session named "Outside the app · <note>", the streak), yes; hours badges and streak badges, yes; passes, no; loop progress, no; "Not practised lately", no; mastered badges, unaffected (loops only); "Where the time went", as its own muted row `outside`, never in "Other", and never the bars' scale while a song is named. `visitSummaryExtras` counts an entry in the streak and never as something a sitting earned.
- **Data hooks** (`src/features/outside/`): `outsideApi.ts` (`fetchAllOutsidePractice`, `addOutsidePractice` with the 23505 read-back, `deleteOutsidePractice`), `useOutsidePractice.ts` (`useAddOutsidePractice`, `useDeleteOutsidePractice`: `networkMode: 'always'`, one mutation key `outsideKeys.writes`, not optimistic; on success each cancels any read of every session already on its way, puts the cache right, then invalidates). `outsideKeys.writes` is in both `unsentFilters` and `unqueuedFilters`, so Sign out waits for an add or delete in flight and the "still on its way" list says "A save that is still in progress".
- **The form** (`AddPracticeForm.tsx`): in the page, focusing itself (`tabIndex={-1}`, not its first field), in place of its opener. When: `SegmentedControl` Today / Yesterday / Another day, the last showing a date field (`max` today). "In the app that day: 23 min" under the day, from the sessions already read (`appSecondsOnDay`), nothing when none. How long: 15 / 30 / 45 / 60 min, or "Or type a time" (the whole keyboard, as "Type a time" asks: `inputMode="text"`, no autocorrect or capitals, `enterKeyHint="done"`); a choice clears the typed text and typing clears the choice, so what is saved is what shows. What (optional), `maxLength` 80. Save / Cancel. Refusals are fixed copy under their field (`aria-invalid`, `aria-describedby`), and nothing is sent. While the save is out every field is read-only, the radios are off, Save and Cancel are `aria-disabled` and refuse, and a ref set at the press stops a second press in the same moment from sending again. A failed save says "Couldn't add the practice." with `failureCopy`.
- **"Added by you"** (`AddedByYou.tsx`), under the totals and the streak line: newest first (day, then when added), "Today · 30 min · Drumeo", three then `ExpandButton` ("Show all n entries"), each row's Delete (`quietButtonClass`, its words `max-md:sr-only`, named "Delete Today · 30 min · Drumeo") asking inline in a `dangerPanelClass` group that focuses itself; "Keep it" hands focus back to that Delete; a confirmed delete hands it, from the page, to the next entry's Delete or, with none left, to "Add practice" (also when the page goes back to its empty state).
- **Stats page.** `StatsPage` owns whether the form is open and one `useFocusWhenReady`, so a save or Cancel hands focus to "Add practice" whichever of the empty state and the full page is drawn after it. `useToday()` moved up from `Stats` to the page, so the form gets the same `now`. The empty state's copy now ends "…practise a loop, or add practice you did away from the app."
- **Seed.** The demo user gains three entries (`seedOutsideRows` in `scripts/seed-data.ts`): 18 days ago (10 min, "Practice pad"), 23 (12 min, "Drumeo: paradiddles"), 45 (13 min, no note). Each shorter than Multi Track's 14-minute session, which `stats.spec.ts` names as the longest, and on days with nothing else, clear of the 7, 14 and 30-day edges. Day 18 joins days 14 to 21 into an eight-day run, so the demo user now has the 7-day streak badge.
- **Tests.** Pure: `sessionDay.test.ts` (including the same rows read in UTC-7 and UTC+7: the entry stays on its day, a timed session moves), `practiceDuration.test.ts` (the parser as a table), `outsideForm.test.ts`, `seedOutside.test.ts`, and a describe in each stats module's test file. API: `outsideApi.test.ts`; `sessionsApi.test.ts` (three tables, ordering, dedupe, each table failing). Component: `StatsPage.test.tsx`, "practice outside the app (Unit 22)" (add with the payload sent, "In the app that day", refusals, a day after today, a save pressed twice, delete with focus, "Keep it", "Show all", offline, the empty state). DB: `tests/db/outside-practice.test.ts` (25: the app's insert, 23505, no `created_at` grant and the trigger's own, the checks' edges, a day ahead by one and two, owner-only reads, inserts and deletes, anon, no update, the cascade with the user). e2e: `tests/e2e/outside-practice.spec.ts` (3 x 3 sizes: add from the empty state, add yesterday typed, the Songs flame, delete; refusals; offline), `stats.spec.ts`'s oracle reads the new table, and `design.spec.ts` audits the open form and "Added by you" with its question.

### Files touched

- New: `supabase/migrations/20261206000000_outside_practice.sql`; `src/features/outside/` (`outsideForm.ts`, `practiceDuration.ts`, `outsideKeys.ts`, `outsideApi.ts`, `useOutsidePractice.ts`, `outsideFocus.ts`, `AddPracticeButton.tsx`, `AddPracticeForm.tsx`, `AddedByYou.tsx`, tests); `src/features/stats/sessionDay.ts` (+ test); `src/test/outsideStatsSession.ts`; `tests/db/outside-practice.test.ts`; `tests/e2e/outside-practice.spec.ts`; this note.
- Stats: `totals.ts`, `streak.ts`, `heatmap.ts`, `records.ts`, `RecordsList.tsx`, `songTime.ts`, `SongTimeBars.tsx`, `badges.ts`, `loopProgress.ts`, `visitSummary.ts`, `PeriodTotals.tsx`, `StatsPage.tsx` and their tests.
- Practice: `songSessions.ts` (`AnySession`), `sessionsApi.ts` (+ test). Loops: `useLoops.ts` (the delete's cache filter). Offline: `unsentWrites.ts`.
- `src/lib/schema.ts` (+ test), `src/lib/database.types.ts`, `scripts/seed.ts`, `scripts/seed-data.ts`, `tests/e2e/stats.spec.ts`, `tests/e2e/design.spec.ts`, `src/features/song/LoopPracticePage.test.tsx` and `SongOverviewPage.test.tsx` (serve the new table), `AGENTS.md` (Practice outside the app), `docs/release.md`.

### Decisions (options for Shane where he may want another)

- **The day's lower bound.** The database takes any past date and the form takes any date the date field gives, so a typed year "0026" would be saved (and widen nothing much: the heatmap caps at 26 weeks, records would keep it). Other way: refuse days before some year in the form and the table. Default: as planned, no lower bound.
- **"Another day" opens on the day before yesterday**, the first day the two choices before it don't cover. Other way: an empty date field that must be picked.
- **The typed time** takes whole minutes ("90"), hours and minutes in any of "1h 30", "1h30m", "1 h 30 min", "2 hours", and a clock "1:30". It refuses decimals ("1.5h"), seconds, and minutes of 60 or more after hours ("1h 90"), rather than guess. Other way: take "1.5h" as 90.
- **Order of "Where the time went"'s muted rows:** songs, then "Other", then "Outside the app". The bars' scale is the longest named song; with no song in the period, the larger of "Other" and "Outside the app".
- **The longest session's day** is now a day (`day: Date`, local midnight) for every kind, not the session's start; only its date was ever shown.
- **An entry's place in a day's order** (`compareSessions`) is before that day's timed sessions; only a tie for "Longest session" depends on it (the entry, being "earlier", keeps the record).
- **"Added by you" sits inside the totals section**, under the streak line, because it is what the totals are partly made of. Other way: a section of its own lower down.
- **Delete is offered online and offline; only its confirm is off offline** (as the library's song delete). Other way: the row's Delete off too.

### Known gaps

- A save whose page was left before it answered (the nav, Back) and that then failed says nothing: the error was the form's, and the form has gone. The entry is simply not in "Added by you" when the user comes back. Not optimistic, so nothing is rolled back unseen. Same for a delete whose confirm has gone.
- "An entry stays on its day after a time-zone change, from the cache restored offline" is proved on the pure helpers (the cached entry carries `practised_on` as text, so the restored row is the read row); there is no component or e2e test that restores the cache in another zone. Left to Test.
- `tests/db/outside-practice.test.ts` checks the trigger against the server's UTC `current_date`; a device at UTC+14 at its evening can add its today, one at UTC-12 can add its tomorrow only if the form allowed it, which it doesn't.
- No e2e of a save pressed twice or of a lost answer (the component test and the API test cover them).

### Async windows and inputs

- **An add in flight** (from Save until the answer and the cache's update). Inputs: Save again or Enter in a field: refused (the press ref, `isPending`); typing, a radio, the date field: refused (read-only, disabled, and `edit` refuses); Cancel: refused (`aria-disabled`); going offline: no effect on the request in flight (`networkMode: 'always'`), a new press is refused; the Period choice: changes the totals under the form, harmless; a nav link or Back: the page goes, the mutation finishes and puts the cache right (the hook's `onSuccess`), a failure is not said (gap above); a read of every session already on its way (a session logged by another tab, a refetch on focus): cancelled before the entry joins the cache, then read again; a sign-out: off while the add is in flight (`unsentFilters`).
- **A lost answer to an add**: "Couldn't add the practice"; Save again sends the same id, and a 23505 is read back as saved.
- **A delete in flight**: the confirm's Delete again: refused (`isPending`; a second request in the same moment would delete nothing more); "Keep it": refused; another entry's Delete: its own question, its own mutation; the entry vanishing first from a refetch (deleted on another device): the row leaves, its question with it, the delete deletes nothing and succeeds.
- **The day changing with the form open** (`useToday`): "Today" and "Yesterday" mean the new days at Save, the date field's `max` moves, and "In the app that day" follows.
- **The device's time zone changing**: entries keep their day (`sessionDay`); timed sessions move as before; `useToday` redraws the page.

### Manual verify

1. `npm run db:reset`; sign in as `demo@drumpal.test`; Stats, All time: "Where the time went" ends with "Outside the app 35 min"; "Added by you" lists the three seeded entries, newest first, with no "Show all" (it comes from a fourth).
2. "Add practice": the form takes focus; Today; "In the app that day" shows only if the seed put a session today. Choose 30 min, type "Drumeo", Save: the form closes, "Practice time" grows by 30 min, focus is on "Add practice", the entry is first under "Added by you".
3. Type "1h 30" with Yesterday: 90 min added to yesterday. Type "abc", "0" or "25h": the copy under the field, nothing saved. "Another day" with tomorrow's date: "Pick today or an earlier day."
4. Delete an entry: the question takes focus; Delete: the totals go back; focus to the next entry's Delete.
5. A new account: Stats' empty state has "Add practice"; add 15 min: the page fills in, "On a 1-day streak", and the Songs header's flame shows 1.
6. DevTools offline: "Add practice" off with "Adding practice needs a connection."

## Test

### What was added

The Build stage had already tested most criteria (pure tables, every stats module, the API, the page, `tests/db`, e2e at three sizes). This stage filled the gaps it named and the checklist rows that apply.

- **An entry stays on its day after the device's zone changes** (acceptance; Build's gap 1).
  - Component, `StatsPage.test.tsx`, "when the device changes time zone": a fresh read in UTC then UTC-7 (the entry stays on Nov 26 and "Yesterday"; a timed session at 02:00 UTC moves onto it), and the cache kept with the app's persister (`persistQueryClientSave` / `persistQueryClientRestore` over `persistOptions`, fake-indexeddb), restored offline at UTC-7 where today has gone back from the 28th to the 27th: the entry stays on the 26th, no read is made. Fixed offsets west of UTC, where both ways an instant could sneak in land on the day before.
  - e2e, `outside-practice.spec.ts`, "an entry stays on its day in another time zone…" (desktop only: nothing depends on the size): an entry inserted for four days before UTC's today, read fresh by one context at `Etc/GMT-14` and another at `Etc/GMT+12` (each first proves its zone), then the east context's cache carried to a third at `Etc/GMT+12` with `storageState({ indexedDB: true })`, every REST read aborted (and counted, so what is drawn is the cache). Each reads the entry's line and the daily bars' minutes on its date.
- **A deleted entry leaves every number as it was** (acceptance, round trip): the whole page's text with All time chosen is compared before an add of 10 h yesterday (which moves the total, the best day and the longest session) and after its delete.
- **Async windows from the Build note:**
  - An add held in flight: the note, a typed time, a length, the day and Cancel all change nothing, a submit round the button sends nothing more, and the release saves what was showing.
  - A lost answer to an add (the row kept, a network failure answered): the form says "Couldn't add the practice." and keeps what was in it; Save again sends the same variables, the 23505 is read back, and one entry is listed with one row in the table.
  - A delete held in flight: "Deleting…" is `aria-disabled`, a second press and "Keep it" do nothing, one delete is sent.
- **Gates reached round the button:** "Add practice" and the delete's confirm each pressed in the same `act` as the connection going (before React draws them off): no form opens, nothing is deleted; the confirm is then off with its note, and works once online.
- **Focus:** a confirmed delete with another entry left hands focus to that entry's Delete (Build tested only the last entry, to "Add practice").
- **What is saved is what shows:** a length chosen after a typed time clears the field, a time typed after a choice unchecks it, and the save sends the typed 70 minutes for yesterday.

### Break checks

Each new test was run with the code it covers broken for a moment (a script copying the file back after), and failed:

- `sessionDay` taking an entry's day from `new Date(practised_on)` (UTC midnight): both zone component tests and the zone e2e failed.
- An entry's day kept as an instant at the reading zone's local midnight (`outsideSessionOf` plus `sessionDay` reading it): the restored-cache test failed and the fresh-read test passed, as it should (a fresh read makes the instant again in the new zone). That is the case the restored test exists for.
- Cancel without its `saving` check; the confirm without `isOnline()`; the confirm without `isPending`; "Add practice" without `isOnline()`; the id made per press instead of per form; the hand-over always to "Add practice"; a choice that keeps the typed time; the delete's request not sent: each failed its test.
- Taking out `edit`'s `if (saving) return` did not fail the lock test: the fields are `readOnly` and the radios `disabled` while saving, so the guard is a second lock that nothing reaches today. Left as is.

### The forcedSignOut flake (Build's gap 2)

`src/features/auth/forcedSignOut.test.tsx`, "a sign-out the server forces while a loop is playing…", fails only under load (the whole suite running beside it). It had two causes, neither of this unit:

1. Its first `waitFor` for the play screen's engine used the default second; the screen is a lazy route and its first import took longer on a busy machine ("undefined is not a spy" at line 750). Reproduced on a scratch worktree of `fb48419` (main before the build) under the same load: same failure, same line. Fixed with a 10 s timeout on that `waitFor`.
2. With that wait longer, a loop write left retrying in memory by an earlier test in the file (`loop-1`'s speed) landed after `server.dead` was set, was refused for its token and signed the device out before Verse's nudge had been sent ("expected [] to deeply equal [{ speed_ratio: 0.75 }]"). Found by logging every write the test's server answered. Fixed in the test's `serveSong`: a write that isn't about Verse (`isAboutVerse`) is answered as saved and never meets the dead session.

After both, the file passed 14 runs in a row under the same load, and the full suite twice.

### Bugs found

None in the app.

### Runs

- `npm run check`: green (178 files, 7474 tests).
- `npm run e2e` for `outside-practice.spec.ts` and `stats.spec.ts` on port 4180 (4173 was free, but another worktree may start one there): 49 passed, 2 skipped (the zone test runs on desktop only). Not the whole e2e suite.
- The database was not reset or reseeded.

## QA

Run against the local stack (not reset or reseeded) from this worktree: a dev server on port 5191 for the walks, the preview build on 4191 for e2e. Playwright (Chromium) at 390x844 and 820x1180 (touch), 1440x900, and 844x390 (a phone on its side, which is past 768 px and so has the sidebar). Throwaway users (`qa22-*@drumpal.test`, "Dev: sign in as …") were deleted afterwards, files first. Screenshots in `docs/units/22-shots/`.

### Acceptance

| Criterion                                                                                                                                                       | Result                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                    |
| --------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| An entry for today, yesterday or an earlier date saves and counts toward the streak, totals, heatmap, daily bars, hours badges and records; nothing about loops | Pass. Today, yesterday and "Another day" (it opens on the day before yesterday) all save. A year of entries (365, one a day) gives "On a 365-day streak", 300 h 20 min, the heatmap full, Longest streak "Dec 7, 2025 – Dec 6", Most in one day and Longest session "Outside the app, Feb 12", the 1, 10 and 50 hours and the three streak badges; Loop progress still says "Practise a loop…", the passes and mastered badges stay at 0 (`*-year.png`)                                                                                                   |
| "Where the time went" has an "Outside the app" row and its parts add up                                                                                         | Pass: only outside time, one full-width muted row; mixed, "Groove 120 23 min" then "Outside the app 20 min", total 43 min (`390x844-mixed-all-time.png`)                                                                                                                                                                                                                                                                                                                                                                                                  |
| A date after today, 0 or over a day, or not a time, is refused with fixed copy and nothing saved; a save pressed twice adds one                                 | Pass. Tomorrow: "Pick today or an earlier day."; "0": "Add a minute or more."; "1441", "25h", a 20-digit number: "Add a day or less (24 h at most)."; "abc", "1.5h", "1h 90", "-5", "1e3", Arabic-Indic digits: "Type a time like 90, 1h 30 or 1:30."; a date of year 0026 is refused by Chromium's date field ("Pick the day you practised."). "1440", "1:30", "1h30m", "2 hours", " 45 " save as 1440, 90, 90, 120, 45. A double-click on Save with the POST held 2.5 s sent one row; while it was out every field was read-only and Cancel did nothing |
| A deleted entry leaves every number as it was                                                                                                                   | Pass (the totals went back after each delete; Test's whole-page comparison covers it)                                                                                                                                                                                                                                                                                                                                                                                                                                                                     |
| An entry stays on its day after a zone change, fresh and from the restored cache                                                                                | Pass in the app: a cache carried from a context at UTC+14 to one at UTC-12 with every REST read aborted showed the entry on its date, 4 of 4 times. The e2e for it is flaky, see issue 1                                                                                                                                                                                                                                                                                                                                                                  |
| Offline the button is off with its note; a user with no songs can add from the empty state                                                                      | Pass at every size: "Add practice" disabled with "Adding practice needs a connection."; a form open when the connection goes has Save drawn off with its note, and Enter in a field sends nothing (0 rows). A brand-new user adds 30 min from the empty state: the page fills in, "On a 1-day streak", the Songs header says "Practice streak: 1 day"                                                                                                                                                                                                     |
| Every number on Stats can be checked against the seed user's rows                                                                                               | Pass (`stats.spec.ts`, run by Test; not rerun here)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                       |

### QA focus and the rest

- **The form on a phone with the keyboard up.** Focus goes to the form, not a field, so nothing pops up on opening. The typed-time field's Enter ("done") saves. With the viewport cut to 508 px for a keyboard, Save sits below the fold while typing; Enter covers it. The real keyboard and the fixed tab bar can only be judged on a device (Human check below).
- **Add then delete at once.** Add 60 min, Delete straight away: the question focuses itself, "Keep it" hands focus back to that row's Delete, confirming hands it to the next entry's Delete, and deleting the last one hands it to "Add practice" in the empty state again.
- **A year of entries.** Stats loaded in under 200 ms locally; "Show all 365 entries" draws 365 rows in about 0.4 s (issue 3).
- **Stats with only outside time.** All sections read sensibly. "Next up" names "100 passes" and "First loop mastered" at 0, as for any user with no loops.
- **The Songs flame and the overview summary.** With entries on the two days before, a 5 s whole-song sitting (minimum lowered) gives "Streak: 3 days · Badge earned: 3-day streak" on the overview at all three sizes; the Songs header already said 2 days before it.
- **"In the app that day".** With a 23 min tab session today and 40 s yesterday: "In the app that day: 23 min" for Today and "<1 min" for Yesterday, nothing for a day with none.
- **Keyboard.** Tab order in the form: When (one stop), How long (one stop), typed time, note, Save, Cancel. Enter on "Add practice" opens the form focused; Enter in a field saves and focus returns to "Add practice".
- **Slow and failed network.** A held read: "Loading your stats…". An outside-practice read that fails with nothing cached: "Couldn't load your stats…" with Try again. A POST answered 500: "Couldn't add the practice. The server refused it…", the form kept. Leaving for Songs mid-save: the row lands and shows on return (the known gap is only about a failure then).

### Issues

1. **Minor (test flake), `outside-practice.spec.ts`, "an entry stays on its day in another time zone…".** Failed 1 of 1 in a run with `design.spec.ts`, then 2 of 3 on its own. Each failure: the restored page said "Couldn't load your stats". With 2.5 s more after `persistedCacheHolds(eastPage, …)` it passed 4 of 4. The app passed 4 of 4 in a separate repro. Likely cause: `persistedCacheHolds` waits for the note's text in the saved cache, but not for everything Stats reads (the loops list) to be in the same write. Repro: `E2E_PORT=<free> npx playwright test tests/e2e/outside-practice.spec.ts -g "time zone" --project=desktop --repeat-each=3`. Fix for the next Test pass: wait until the saved cache holds both queries Stats reads, not just the text.
2. **Minor (product).** One day can add up to more than 24 hours of outside time: each entry is capped at 1440 min but the day is not. Five entries today made "29 h 45 min" and a daily bar of 1,785. The form shows "In the app that day" but not time already added by hand that day, so a lesson added on the phone and again on the laptop gets no warning. Repro: add 24 h today, then 2 h today. See question 1.
3. **Minor (product).** "Show all 365 entries" opens one list of 365 rows, about 22,000 px on a phone, each with Delete; the only way back is "Show fewer" at the bottom. Nobody needs a year of entries to put a mistake right. See question 2.
4. **Minor (accessibility).** A refused Save puts its message under the field (`aria-invalid`, `aria-describedby`), but nothing reads it out and focus stays on Save, so a screen-reader user hears nothing. "In the app that day" also changes silently when the day changes. This matches the app's other forms (`LoopEditorForm`, Settings), so it is not this unit's alone.
5. **Cosmetic, fixed.** From 768 px "What (optional)" stretched across the whole card (1295 px at 1440) while the fields above are narrow. It now takes `max-w-md` (`AddPracticeForm.tsx`; `1440x900-form.png`).

No blocker or major issues.

### Questions for Shane

1. **Time already added that day.** Should the form also say "Added that day: 30 min" beside "In the app that day", and should a day's total be capped at 24 h? Recommendation: show the line (it is the same "don't add it twice" help, and the same data), and don't cap: a wrong day is fixed by Delete.
2. **A long "Added by you".** Should it show only the last 30 days, with older entries on "Show all"? Or add 20 more at a time? Recommendation: "Show 20 more", so a mistake from last week is still a tap away and the page never becomes a year long.

### Human check (from the plan)

- Add a real Drumeo session on the phone and read Stats and the Songs flame. While there: with the keyboard up, is "Or type a time" in view above it and clear of the tab bar, and does the keyboard's "done" save?

### Runs

- `npm run check`: green (178 files, 7474 tests).
- `E2E_PORT=4191 npx playwright test tests/e2e/outside-practice.spec.ts tests/e2e/design.spec.ts`: 62 passed, 12 skipped, 1 failed (issue 1).

## Build (QA fix round 1)

QA's two questions for Shane were built as its recommendations (asked on 2026-12-06, defaults built; recorded under "Asked of Shane" in the plan), and its test flake fixed. Tests first for 1 and 2: each failed before the code and passed after, and each was broken again for a moment (the line not drawn; the press not handing focus) and failed.

### What changed

1. **"Added that day"** (QA question 1). The form's day field now says what was already added by hand that day under "In the app that day" ("Added that day: 45 min", the sum of the day's entries; nothing when there are none), so a lesson added on the phone isn't added again on the laptop. `addedSecondsOnDay` in `stats/totals.ts`, beside `appSecondsOnDay`, asks `sessionDay`, so an entry is on its `practised_on` in any zone. No per-day cap: a wrong entry is deleted.
2. **"Added by you" pages** (QA question 2, issue 3). Three first, then "Show 20 more" ("Show 2 more" for the last few) a press, and "Show fewer" once more than three show; `ExpandButton` and "Show all n entries" are gone from it. A "Show more" hands focus to the first row it added (the row takes `tabIndex={-1}` and `focusRing`, as `LoopHistory`'s "Show all" row does; the button may have gone with the last page), "Show fewer" to "Show 20 more". `ENTRIES_FIRST_SHOWN`, `ENTRIES_PER_PAGE` and `moreEntriesCount` are in `outsideForm.ts`. A delete still hands focus to the next shown entry's Delete; a deleted row lets the next unshown entry move up into the count shown.
3. **The flaky e2e** (QA issue 1), "an entry stays on its day in another time zone…". The cause was as QA guessed: the persisted cache was carried over once it held the note's text (the sessions list), sometimes before the loops list Stats also reads had been written, and the restored page then asked for the loops, was refused and said "Couldn't load your stats". New helper `persistedCacheHasQueries(page, keys)` in `tests/e2e/deviceCache.ts` waits until the kept cache holds every key named with its data; the spec waits for `['practice-sessions', id, 'every']` and `['loops', id, 'practice']` before carrying it over. With the wait taken out, 4 of 8 runs in a row failed; with it, 8 of 8, then 3 more runs of the whole spec at every size.

### Files touched

`src/features/stats/totals.ts` (+ test), `src/features/outside/outsideForm.ts` (+ test), `AddPracticeForm.tsx`, `AddedByYou.tsx`, `src/features/stats/StatsPage.test.tsx` (the "Show all" test replaced by the paging one; "Added that day"), `tests/e2e/deviceCache.ts`, `tests/e2e/outside-practice.spec.ts`, `docs/plan.md` (Scope: the form and "Added by you"; Asked of Shane), `AGENTS.md` (Practice outside the app), this note.

### Async windows and inputs

None added. The "Show more" hand-over is `useFocusWhenReady`'s: it focuses the row only while focus is still on the pressed button or `<body>`, and gives up after `FOCUS_WAIT_MS`. A refetch that adds or removes entries while rows are paged in keeps the count shown, so the list never jumps back to three; a delete meanwhile is as before.

### Known gaps

- The Build section's "three then `ExpandButton` (“Show all n entries”)" and QA's issue 3 describe the list before this round.
- A day's total can still pass 24 h (QA issue 2): not capped, by the default built.
- QA issue 4 (a refused Save is not read out) is the app's other forms' behaviour too and is left as it was.

### Manual verify

1. Stats, Add practice, Today with an entry already added today: "Added that day: n min" under the day; Yesterday with none: no line.
2. Add 25 entries (or seed them): three show; "Show 20 more" shows 23 with focus on the fourth row; "Show 2 more" then all; "Show fewer" back to three with focus on "Show 20 more".

### Runs

- `npm run check`: green.
- `E2E_PORT=4197 npx playwright test tests/e2e/outside-practice.spec.ts --repeat-each=3`: 30 passed, 6 skipped (the zone test runs on desktop only); the zone test alone `--repeat-each=8`: 8 passed. `design.spec.ts` "the library, the song page…" (which audits the open form and "Added by you"): 3 passed. Port 4197 was checked free first; the database was not reset or reseeded.

## QA (after fix round 1)

Re-checked only what "Build (QA fix round 1)" changed, from this worktree against the shared local stack (not reset or reseeded): a dev server on port 5193 for the walks, the e2e build on 4193 (both checked free first). Chromium through Playwright at 390x844 and 820x1180 (touch) and 1440x900. Throwaway users (`qa22r-*@drumpal.test`) were deleted afterwards; none is left. Screenshots `docs/units/22-shots/r1-*.png`.

### What was checked

| Check                                                          | Result                                                                                                                                                                                                                                                                                                                                                    |
| -------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| "Added that day" shows the chosen day's sum                    | Pass at every size. Today with 30 + 15 min: "Added that day: 45 min"; Yesterday, and "Another day" with a date that has an entry, give that day's sum; a day 60 days back, a date after today and a cleared date: no line. With no app sessions "In the app that day" isn't drawn either                                                                  |
| It updates after an add and a delete                           | Pass. 15 today plus a 20-minute add: the next form says 35 min. A delete in "Added by you" while the form is open lowers the line at once                                                                                                                                                                                                                 |
| It doesn't move the form's controls                            | Partly, see issue 1: the day's choice never moves, but each line pushes "How long", the typed time, the note and Save down 28 px                                                                                                                                                                                                                          |
| "Show 20 more" / "Show n more" / "Show fewer"                  | Pass at every size. 27 entries: 3, then 23 with focus on the fourth row (in the window), then "Show 4 more" to 27 with focus on row 24, "Show fewer" back to 3 with focus on "Show 20 more" (in the window). 3 entries: no button. 4: "Show 1 more", then only "Show fewer"; a delete back to 3 takes "Show fewer" away and focus goes to the next Delete |
| A delete while paged in                                        | Pass: with 23 shown a delete keeps 23 (the next unshown moves up), focus to the next entry's Delete; with all shown, one fewer                                                                                                                                                                                                                            |
| A year of entries                                              | Pass at 390x844: one press adds 1,220 px (2,417 to 3,637), 19 presses show all 365 in about 1 s in all, "Show fewer" brings back 3 with focus on "Show 20 more" and the window at 288 px                                                                                                                                                                  |
| `outside-practice.spec.ts` three runs in a row (every project) | Pass: 10 passed, 2 skipped each time (the zone test runs on desktop and tablet; no failure in 3 runs)                                                                                                                                                                                                                                                     |

### Tests added (test code only)

The fix round's tests proved the line for one day and the paging on a full list. Two cases it claimed in its note had no test, so they are added to `src/features/stats/StatsPage.test.tsx`:

- "Added that day" follows a day picked by date, an add (the next form's sum) and a delete made with the form open.
- A delete while entries are paged in keeps the count shown, the next entry moves up, "Show 1 more" is offered, and focus goes to the next entry's Delete.

### Issues

1. **Minor (layout).** "Added that day" and "In the app that day" sit in the day's fieldset, above "How long", so moving between a day with entries and one without moves every control under them by 28 px a line (56 px with both): measured "30 min" at 414 px with the line and 462 with the date field and no line, Save the same. Nothing moves that was tapped, and it happens in the render of the tap, as "In the app that day" did in the first QA (passed then); a delete in the list with the form open moves them too. Repro: Stats, Add practice with an entry today, choose Yesterday with none. A fix is to keep both lines' rows whether or not they say anything (fixed-height cells), which leaves an empty line on most days; not done here, as it isn't cosmetic only.
2. **Cosmetic, not fixed.** A row focused by "Show 20 more" after a mouse or touch press shows no ring (it is `focus-visible`), so a sighted user isn't shown where the new rows start; a keyboard press shows it. Same as `LoopHistory`'s "Show all".

No blocker or major issues.

### Runs

- `for i in 1 2 3; do E2E_PORT=4193 npx playwright test tests/e2e/outside-practice.spec.ts; done`: 10 passed, 2 skipped, three times.
- `npm run check`: green (178 files, 7487 tests).

Verdict: PASS.

## Readability

No behaviour change. `npm run check` was green before (178 files, 7487 tests) and after (the same). `E2E_PORT=4185 npx playwright test tests/e2e/outside-practice.spec.ts tests/e2e/stats.spec.ts` after: 49 passed, 2 skipped (the zone test runs on desktop only); port 4185 was checked free first, and the database was not reset or reseeded.

### What changed

- **`uniqueById` moved to `src/lib/fetchAllPages.ts`**, beside the paging it repairs. It was in `sessionsApi.ts`, and `fetchAllOutsidePractice` had grown a second copy inline; both now import the one (and `outsideApi.ts` no longer needs anything from the practice feature's API). Its test moved to `fetchAllPages.test.ts`.
- **`appSecondsOnDay` and `addedSecondsOnDay`** (`totals.ts`) were the same reduce with the test turned round; both are now one line over a private `secondsOnDay(sessions, day, counts)`. The type every sum of time by day takes, `PracticeDated & { duration_seconds: number }` written out three times, is `PracticeTime` in `sessionDay.ts`.
- **Kind tests go through `isOutsidePractice`** where a reader picks out or skips entries: `visitSummary.ts` and `songTime.ts` had `kind === 'outside'` inline. A switch over every kind (`sessionOf` in `records.ts`, `RecordsList`'s `longestSessionName`) still reads `kind`.
- **`isDayRefusal` is exported** from `outsideForm.ts`, and `AddPracticeForm`'s `DayField` asks it instead of repeating `day !== 'noDay' && day !== 'afterToday'`.
- **`AddedByYou`**: "Show n more" / "Show fewer" are their own component, `PagingButtons`, so the list component reads as state, rows and the hand-overs; the buttons are the same elements in the same place.
- **`streak.ts`**: the `Dated` alias for `PracticeDated` is gone; the functions name the type the other stats modules name. **`heatmap.ts`**: the earliest day is a reduce over `sessionDay`, without the cast on `sessions[0]`.
- **`seedOutsideRows`** (`scripts/seed-data.ts`) builds its day with `dayKeyOf(addDays(now, -daysAgo))` from `src/features/stats/days.ts` instead of its own padding; checked under `tsx` that it writes the same date.
- Imports put back in their groups (`StatsPage`, `SongTimeBars`, `PeriodTotals`, `AddedByYou`, `sessionsApi.test.ts`).

### Left as it is

- The three error lines under `AddPracticeForm`'s fields stay written out: two are `<p>` in a fieldset and one a `<span>` inside a `<label>` (a `<p>` can't go there), and one helper would change an element's role for three lines.
- `outsideForm.ts` and the stats modules import each other's pure parts (`OUTSIDE_NAME`, `OutsideSession`; `days`, `dateLabels`). Both are import-free of clients and React, so it is a cross-feature import by `@/` as AGENTS.md allows, not a cycle that loads anything.

### AGENTS.md

`uniqueById`'s home in "Lists, files and ids" and Unit 09's test patterns; `PracticeTime` and `isOutsidePractice` in "Practice outside the app".

## Review

Read AGENTS.md, `docs/review-checklist.md` (with the four rows `origin/main` has added since this branch was cut) and every line of `git diff fb48419...HEAD`: the migration, scripts, tests and docs as well as the app code. The local `main` is behind `origin/main`, so the diff was taken from the merge base, `fb48419`. `origin/main` has moved on since (plan, product, AGENTS.md and the checklist: Units 23 to 25 planned), so the branch needs `origin/main` merged before its PR.

### Inventory

- Migration `20261206000000_outside_practice.sql`: table, checks, the before-insert trigger (the day bound, `created_at`), RLS select / insert / delete own, revokes, `grant select, delete` and a column insert grant.
- `outsideApi.ts`: `fetchAllOutsidePractice` (paged, `uniqueById`), `addOutsidePractice` (23505 read back), `deleteOutsidePractice`.
- `useOutsidePractice.ts`: `useAddOutsidePractice`, `useDeleteOutsidePractice` (online only, not optimistic, each cancelling a read of every session and putting the cache right), and from this review `useOutsideAdds`.
- `AddPracticeForm` (draft, a press ref, a lock while saving, the day lines), `AddPracticeButton` (online gate), `AddedByYou` (paging, `ConfirmDelete` with its own delete mutation, focus hand-overs), `StatsPage`'s `adder` (form open, focus).
- `fetchAllSessions` (three tables), `AnySession` / `StatsSession` with the third kind, `sessionDay` and every stats reader that buckets by day; `useDeleteLoop`'s cache filter; `unsentFilters` / `unqueuedFilters`.
- Seed (`seedOutsideRows`, `seedOutside`), `tests/db/outside-practice.test.ts`, the e2e specs and `deviceCache.ts`'s `persistedCacheHasQueries`.

### Behaviour pass

- **Migration additive, grants, RLS.** The build before it never names the table; the new build's read of it is covered by release.md's push-by-hand note (the new build on the old schema). `anon` gets nothing; `authenticated` select and delete, insert by column (no `created_at`), no update; the trigger function's execute is revoked. Checked against the db tests (25, every refusal asserted by its code). Fine.
- **The third kind in every reader of `useAllSessions`.** Walked every reader: totals and ranges (`practiceInRange`; `rangeStart` is a local midnight, so a timed session's range is unchanged), days, streak (Stats, `StreakBadge`, `visitSummaryExtras`), heatmap, last two weeks, records (sorted, so a tie doesn't depend on the list's order), `timeBySong`, hours and streak badges count it; `dailySpeeds`, `latestSessionTimes`, passes, `neglectedLoops` and `useDeleteLoop`'s filter go through `isLoopPractice`. `visitSummaryExtras` counts an entry as before the sitting. No reader that should skip it counts it.
- **Outside entries and sign-out.** `outsideKeys.writes` is in `unsentFilters` and `unqueuedFilters` (prefix match), so Sign out waits for an add or delete in flight and "Sign out anyway" lists it as "A save that is still in progress". Nothing is queued, so nothing reaches the outbox. Fine.
- **Interleavings.** An add's answer appends to the cached list out of its sorted place (as `sessionLogged` already does); every reader that cares sorts or buckets, and the invalidation reads it again. A delete's answer for an entry another device removed first succeeds. Fine.
- **Gates.** "Add practice", Save and the delete's confirm: `disabled` on `!online`, the handler on `isOnline()`, an `OfflineNote`; Test reached each round the button. Fine.
- **Round trips / validated paths.** No edit, so no round trip. The note is trimmed and capped in UTF-16 units, stricter than Postgres's code points; minutes are refused, never clamped; the day is refused after the device's today and after the server's tomorrow. Fine.

### Findings

1. **A save whose page was left before it answered, then failed, said nothing** (`AddPracticeForm.tsx`, `useOutsidePractice.ts`; checklist 1, "A failure only the sender can say"; Build's known gap). AGENTS.md (Songs with recordings) already says any form whose page can be left while it saves reads its state from the mutation cache. Not optimistic, so nothing was shown wrongly, but the user pressed Save and left, and on return the entry was simply missing, with nothing to say so; and with nothing saying it was still on its way, the same practice could be added again. **Fixed**, tests first (two of the three new tests failed before the fix; the third, Cancel, guards against the fix saying a failure twice and failed when its line was taken out): the add has its own key under `writes` (`outsideKeys.adds`), `useOutsideAdds` reads every add from the mutation cache, and `AddPracticeOutcome` (beside "Add practice", in the full page and the empty state, while no form is open) says "Saving the practice you added…" while one is out and "Couldn't add the practice. …" with Dismiss once the latest failed; Dismiss hands focus to "Add practice" first. Cancel on a form that showed its own failure forgets it, so it isn't said again. Tests: `StatsPage.test.tsx`, "when the page was left before the save answered" (3).
2. **A delete in the same case** (its question gone, then failed) says nothing. **Accepted** as 22.2 in the plan: the entry is still listed with its Delete, which is the failure's own evidence and its retry. Both are said only while TanStack keeps the failed write (five minutes after its last observer).
3. **The day lines move the controls below them by 28 px** (QA after fix round 1, issue 1; AGENTS.md, "sized in its first render"). **Accepted** as 22.1: they move in the render of the tap that chose the day, never under the control tapped, as the date field already does for "Another day"; only a refetch while the form is open (another device adding to that day) moves them late, and holding both rows would leave empty lines under most days.
4. **Hygiene.** Every supabase-js call in the API, seed, db tests and e2e helpers checks its `error`; every list read pages (`fetchAllPages`), and the oracle's one unranged read is the seed user's three rows. `tests/db`'s `afterAll` deletes both users; no leaks (no listeners or timers added). Nothing to fix.

No checklist row added: finding 1 is the class "A failure only the sender can say" already names. AGENTS.md's "Practice outside the app" says how an add's state is read.

### Carried forward

Every Carried forward list in `docs/plan.md` (this branch's and `origin/main`'s) says "None left" or "None yet": nothing to settle. Added to the plan: Accepted 22.1 and 22.2 (a new "Practice outside the app" group), and a row for Unit 22's human check in Open human checks.

### Open issues

- `src/features/auth/forcedSignOut.test.tsx`, "three writes and the reads refused in one burst…", failed once at line 569 (the writes sent after signing in again) in a full `npm run check` under load, then passed three times alone and in the next full run. Not this unit's code; the same file's other test was made steady by Test. Left for whoever next sees it fail. The same goes for the one e2e failure under Runs.

### Runs

- `npm run check`: green (178 files, 7490 tests) on the second run; the first had the flake above.
- `E2E_PORT=4186 npm run e2e` (4186 checked free first): 723 passed, 77 skipped, 1 failed: `recordings.spec.ts` "lining up once marks the bar…" on the phone (Space didn't start the stub video within 5 s; Unit 19's, nothing of this unit's). It then passed 9 of 9 with `--repeat-each=3` at every size. The database was not reset or reseeded.

## Build (Copilot review)

Copilot's two comments on #59, each checked against the code and confirmed, each with a failing test first (`StatsPage.test.tsx`, "practice outside the app (Unit 22)").

1. **"Add practice" opened a second form over an add still on its way** (`AddPracticeButton.tsx:25`). Back on Stats while an add from a form that had gone was out, the button opened a new, unlocked form; it hid `AddPracticeOutcome` (the "Saving…" line and, later, the failure) and watched only its own save, so the first add's failure went unsaid. Fixed by locking the opener while any add is out: `aria-disabled` and a refusing handler (focus is handed to it), with the "Saving the practice you added…" line beside it saying why. It unlocks once the add answers, its failure then shown with Dismiss as before. Test: "keeps "Add practice" locked on return until that save has answered, so its failure is still said".
2. **The form was made anew when the page went between empty and full** (`StatsPage.tsx:101`). The empty state and the full page drew `AddPracticeForm` in different places, so deleting the last entry with the form open, or the first session arriving by a read, dropped what was typed and the entry's id; a Save after a lost answer then sent a new id and counted the practice twice. Fixed by lifting the form's draft, errors and id into the page (`AddPracticeState`, `newAddPractice` in `outsideForm.ts`); the form reads its save's lock and failure from the mutation cache by that id (`useOutsideAdds().of(id)`), not its own `useMutation`, and closes on `mutateAsync`'s promise, since `mutate`'s callbacks are dropped with the observer of a form drawn anew. A form drawn anew under focus elsewhere no longer takes focus; it focuses itself only from `<body>` (on opening, its opener has just left). Tests: "keeps what was in the form when its last entry is deleted" and "sends the same id again after a lost answer, once the first entry has arrived by a read".

**Async windows and inputs.** An add from a form that has gone: "Add practice" is locked until it answers (a press does nothing). An open form's add: the page crossing from empty to full or back draws the form anew, locked while the add is out, with its failure, its draft and its id; the add's success closes it from the page, wherever it is drawn.

**Checklist.** Comment 1 is the class of section 1's "Input during a pending write" (its second view of a write that outlives its form); the row now names a new form opened from the same opener as such a view, with this miss as its example. Comment 2 had no row: added "A layout chosen from the data, around something with state" to section 1 ("A wait that comes back after the start" is one case of it). AGENTS.md's "Practice outside the app" says both.

**Runs.** `npm run check` green (178 files, 7493 tests). `E2E_PORT=4186` (checked free) `outside-practice.spec.ts` and `stats.spec.ts`: 49 passed, 2 skipped.
