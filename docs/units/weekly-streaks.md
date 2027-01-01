# Weekly streaks

Shane, 2026-12-06: "for streaks let's also include weekly streaks." Scope and acceptance: `docs/plan.md`, "After 21: weekly streaks". Branch `weekly-streaks`.

## Build

**Summary**

- A weekly streak is a run of consecutive calendar weeks, Monday to Sunday, each with at least one practice day. The current one ends this week or last; the longest is all time, dated by its first and last practice day.
- It shows, from two weeks, on the Stats page (a second line under the daily streak, and a "Longest weekly streak" record), beside the Songs header's flame, and in the song overview's summary. Three badges: 4, 12 and 52 weeks.
- Nothing is stored. No migration.

**Walk-through** (`docs/product.md`)

- Day one: one practice day is one week, which says nothing, so nothing about weeks appears anywhere. The only trace is "4-week streak, 1 of 4 weeks in a row" under Next up.
- A drummer who practises three days a week: the daily streak reads 0 or 1 most mornings; the weekly one counts up every week and holds through days off. On a morning with no daily streak the Songs flame now shows "6 weeks" where it showed nothing.
- A drummer who practises every day: the weekly line is the daily one seen slower. It costs one line on Stats and two words beside the flame.
- A song missing a piece: streaks read sessions of either kind, so a song with no loops (whole-song play) keeps a week as it keeps a day.
- Offline: derived from the cached sessions, as the daily streak is.
- No chore: nothing to set, nothing asks for anything. No nag: nothing says a week is about to be lost.

**Decisions** (each is a question for Shane in the plan, with this as the default)

1. Weeks run Monday to Sunday, because the practice-days map and "Best calendar week" already do. `mondayOf` moved from `heatmap.ts` to `days.ts` so there is one writer of it.
2. One practice day keeps a week. A number of days a week would be a goal, and a goal wants a setting.
3. Said from two weeks (`isWeekStreak`): a weekly streak of one week restates "practised this week". The Stats line shows once the longest run is two weeks, so a lapsed streak still reads "No weekly streak running. Your longest is 9 weeks."
4. The rule is written once beside the Stats line (`WEEK_STREAK_NOTE`), as History says how a day's speed is chosen: "6-week streak" alone doesn't say whether a week needs one day or seven.
5. The Songs flame keeps its number of days and adds the weeks in small words. With a weekly streak but no daily one it shows the weeks alone. The flame used to mean "a daily streak is running"; it now means "a streak is running".
6. A calendar icon (new in `icons.tsx`) marks the weekly line, so the two lines don't read as one thing twice.
7. Weekly badges go after the day streaks. On day one Next up is "3-day streak, 4-week streak, 7-day streak": the weekly badge is closer than the 7-day one (1 of 4 against 1 of 7).

**What follows from calendar weeks**

- A Sunday and the Monday after are a 2-week streak, two days into practising. A rolling rule ("no gap over seven days") wouldn't do that, but can't be read off the practice-days map and has no "this week". The note says the rule; it is in Open human checks.
- Two practice days thirteen days apart (a Monday, then the Sunday of the next week) are also two weeks in a row.

**Files**

- `src/features/stats/streak.ts`: `practiceWeekKeys`, `currentWeekStreak`, `longestWeekStreakRun`, `longestWeekStreak`, `isWeekStreak`.
- `src/features/stats/days.ts`, `heatmap.ts`: `mondayOf` shared.
- `src/features/stats/statLabels.ts`: `weeksLabel`, `weekCountAdjective`.
- `src/features/stats/PeriodTotals.tsx` (`StreakLine`), `RecordsList.tsx`, `records.ts`, `badges.ts`, `StreakBadge.tsx`, `visitSummary.ts`; `src/features/practice/VisitSummary.tsx`; `src/components/icons.tsx`.

## Test

- `streak.test.ts`: the week boundary at local midnight on Sunday, this week or last, a week off, the year's end, a clock that was ahead, ties, a longest run still gaining days, and the Sundays the clocks change in London, New York and Sydney (a week stepped as 168 hours lands on the wrong day there).
- `records.test.ts`, `badges.test.ts`, `visitSummary.test.ts`: the record from two weeks with its dates, the badges from the longest run, the sitting's week counted before its session is in the list.
- `StatsPage.test.tsx`: the line's four wordings, the gate, a week of only whole-song play, the record, the Songs flame's four states, and a page left open across two Mondays.
- `tests/e2e/stats.spec.ts`: the weekly numbers worked out from the database rows for every user the spec already checks, the seed user included; the 1,100-day user is 158 weeks.
- The stats tests were also run with the clock moved on one, two and four days (a Monday, a Tuesday, a Thursday): all pass, so none depends on the weekday.

## Copilot review (#58)

One comment, valid: the overview's summary worked its streaks out from `new Date()` at its last render, so an overview left open past a day off, or past the Monday that ends a weekly streak, went on saying a streak that had ended. Older than this change for the days; the weeks made it a second stale figure.

- `VisitSummary` takes `now` from `useToday()`, as the Songs flame does.
- What it draws when a streak has run out is decided, not "Streak: 0 days": the weeks alone while only the weekly streak runs, and no streak at all with neither (the line keeps its room). One writer for that and for the flame's accessible name, `runningStreaksLabel`.
- Test first: `SongOverviewPage.test.tsx`, "follows the calendar while the overview stays open", which fails on the old clock read at the Sunday step.
- No checklist row covered "a figure worked out from the clock, read once"; one is added under "What is drawn".

## Merge with main (Unit 22)

Unit 22 (practice outside the app) merged first and conflicted in seven files. Both sides are kept:

- The weekly functions in `streak.ts` take `PracticeDated` and get their days from `practiceDayKeys`, so they read a day through `sessionDay` like the daily ones. An outside entry keeps a week, and stays in the week of its own date in any zone.
- `mondayOf` stays in `days.ts`; `heatmap.ts` imports it there beside Unit 22's `sessionDay`.
- `StreakLine` takes `PracticeDated[]` and draws both lines; the badges' and records' inputs are Unit 22's, with the weekly measure and record added.
- New tests in `streak.test.ts`, under "practice added by hand (Unit 22)": a week with only an outside entry keeps the weekly streak, and an entry on a Monday is in that Monday's week west of UTC.
- `tests/e2e/stats.spec.ts` merged cleanly: its weekly oracle reads every session, and Unit 22's `everySessionOf` gives it the outside entries.

## Week start day (Shane, 2026-12-07)

Asked whether a week is Monday to Sunday or Sunday to Saturday, Shane said: "Might as well add a setting for 'week start day'". The design is in `docs/plan.md`, "After 21: weekly streaks", under "The week's first day is a setting". It ships in two PRs, because the Settings read names its columns and a build that selects a column the hosted project doesn't have yet can't load settings at all.

### The column (first PR)

- `supabase/migrations/20261206005000_week_starts_on.sql`: `user_settings.week_starts_on smallint not null default 1 check (week_starts_on between 0 and 6)`, numbered as `Date.getDay()`. The table's grants are table-wide, so nothing else changes.
- `src/lib/schema.ts`: `WEEK_START_DAYS`, `WeekStartDay`, `WEEK_START_DEFAULT`, `isWeekStartDay`, with the drift test against the SQL in `schema.test.ts`.
- `tests/db`: the default on sign-up, 0, 1 and 6 saved and read back, -1 and 7 refused (23514).
- Nothing in the app reads the column yet.

Decisions:

- **On the account.** A per-device preference (as the single-letter shortcuts are) would need no migration, but a phone and a laptop set differently would say two different streaks for the same practice.
- **A number, not an enum.** `Date.getDay()`'s numbering is what the week maths uses, and a seven-value enum would only be mapped back to it.
- **Dated before Unit 23's migration.** Unit 23's branch has `20261206010000_free_sessions.sql`, unmerged. `supabase db push` refuses a migration dated before the last one on the hosted project, so whichever of the two merged second with the earlier date would turn the `migrate` job red. This one is small and merges first, so it takes the earlier date and Unit 23 needs to do nothing. If Unit 23 merges first after all, this file is renamed before its PR merges. The rule is now in AGENTS.md (Supabase) and docs/release.md (section 2).
- **The shared local stack was not reset.** It holds Unit 23's migration, so `supabase migration up` refused and a reset would have wiped a stack another session is using. The file was applied with `psql` and only this column's lines of the regenerated types were committed.

### Copilot review (#62)

One comment, valid: the new AGENTS.md text on a shared local stack was followed by the old "Then `npm run db:reset`…", so read in order it sent an agent on to reset the database it had just been told another session was using. The two ways are now stated as alternatives, the reset only for a stack nobody else is using, and the shared-stack way ends at committing the migration's own type lines. No checklist row: it is a wording fault in one sentence, not a class of defect.

### The setting (second PR)

- `src/features/stats/days.ts`: `weekStartOf(date, weekStartsOn)` replaces `mondayOf`. Every weekly function in `streak.ts`, `heatmap.ts`, `records.ts`, `badges.ts` (`BadgeInput.weekStartsOn`) and `visitSummary.ts` takes the day as a required argument.
- `src/lib/weekStart.ts`: `WEEKDAY_NAMES`, `weekSpanLabel`, `weekStartFrom`. `src/features/settings/useWeekStart.ts`: the account's day for a screen, `undefined` while the settings are first read.
- `settingsForm.ts`, `SettingsPage.tsx`: `week_starts_on` in the fields and the select, `WEEK_START_CHOICES`, a "Week" fieldset with "Week starts on" (Monday, Sunday) saved by the account's Save. `useSettings` reads a row through `withWeekStart`.
- `StatsPage.tsx`, `PeriodTotals.tsx` (`weekStreakNote`), `RecordsList.tsx`, `PracticeHeatmap.tsx` (letters by weekday), `StreakBadge.tsx`, `VisitSummary.tsx`: each takes the day from `useWeekStart()` and waits while it is not known.

Decisions (each can be overruled):

- **Required, not defaulted.** A `weekStartsOn = 1` default would have saved editing about 110 test calls, and would let the next caller count in Monday weeks for a Sunday account with nothing to say so. The tests got Monday-week wrappers instead.
- **Screens wait for the setting.** On a cold start with nothing cached, Stats stays on "Loading your stats…" until the settings are in, and the Songs flame and the overview's streak line stay empty. The other way draws at once in Monday weeks and redraws: for a Sunday account that is a streak number that changes under the reader. When the settings can't be read the weeks are Monday's and the page opens; it does not fail for a setting.
- **Changing the day counts everything again.** A streak, the longest-streak record and a week badge's progress can all change with the setting, in either direction. Nothing is stored per week, so nothing could be kept from the other way of counting, and a badge "earned in Monday weeks" shown in Sunday weeks would be a number that wasn't true.
- **Monday and Sunday offered.** The maths and the column take all seven. Seven choices would be a row of pills wider than a phone for days nobody was asked about; Saturday is one entry in `WEEK_START_CHOICES` if wanted.
- **The map's letters stay M, W, F.** They mark the same weekdays on whichever rows those are, so the letters never read "S, T, T".
- **No cache-buster bump.** A settings row cached before the column reads as Monday until the refetch a restored cache always gets. Bumping would have emptied every device's offline lists at the update.
- **Two forced sign-out tests count differently.** The Songs page now reads the settings, a little ahead of its lists, so a dead token's refusals arrive in two bursts and two refreshes are asked. The tests pinned a literal 1 and 2; they now compare with the count after the page has settled, and still prove nothing loops and nobody is signed out.

Test:

- Pure: `weekStartOf` for all seven days over a fortnight; a Saturday and Sunday as one Monday week and two Sunday weeks, and the reverse for a Sunday and Monday; the streak lost at Sunday's midnight in Sunday weeks and Monday's in Monday weeks; the run dated by practice days; the Sundays the clocks change in London, New York and Sydney as the first day of a week; an outside entry on a Sunday west of UTC; the map for every start day (84 days in order, none twice, today once); the record, the badges' progress and a newly earned badge in each kind of week.
- Screens: the Settings control (what is sent, another device's day, a row from before the column, Discard); Stats in Monday and Sunday weeks with the clock fixed (the line, the note, the record, the badge's progress, the map's rows and its table), waiting for a held settings read, Monday weeks when the read fails, counted again when the setting changes; the Songs flame and the overview's summary the same.
- e2e (`stats.spec.ts`): the latest Sunday and the Saturday before it are one Monday week and two Sunday weeks whatever day the spec runs, so the weekly line is absent, then present once Sunday is saved on Settings; the whole page is checked against the oracle in each kind of week, on the device that saved it and on a second one.

Known and left (what the user sees, and how to reach it): on a device that holds its sessions but no settings (a persisted cache from which the settings were dropped, which takes three weeks without opening a song, Songs or Settings), a connection that hangs without failing leaves Stats on "Loading your stats…" for as long as the settings read hangs, where it used to draw from the cache at once. A connection that drops requests ends the wait in about 3 s, with Monday weeks; offline there is no wait. It is the uncapped first read of Accepted 20.1a, for one more query. A cap would bring back the number that changes under the reader, for a Sunday account on a slow connection.

## Build for the Songs streak calendar

- On day one the Songs flame reads "1 day". When both counts run it reads, for example, "3 days, 6 weeks". With no songs, practice added on Stats still counts. Offline the same cached sessions feed both the flame and its calendar.
- `StreakBadge.tsx` reuses the Stats heatmap for 12 weeks including this week, keeping the account's week start. This keeps the map compact even after years of practice. No extra taps to play, writes or new requests.
- While open, a session refresh or midnight updates the map and count together. Losing the last streak removes both and their listeners.
- Verify with `StatsPage.test.tsx`, `outside-practice.spec.ts` and `stats.spec.ts`. Hover from the flame onto the map, then leave. Tap or press Enter to pin it. Focus in the calendar keeps it open when the mouse leaves. Escape returns focus from the map, and an outside press closes it.

## Build fixes for the Songs streak calendar

Copilot on #69 found that pressing the caption closed the pinned calendar. A desktop Playwright test reproduced it. The panel now takes focus on an internal press without adding a Tab stop. The test checks that the calendar stays visible and Escape returns focus to the counter.

## Practice days start with the drummer (2027-01-01)

Shane: the calendars shouldn't include the 90 days before the user started using the app. Size: Small.

- Both calendars (Practice days on Stats, the Songs flame's preview) start at the first practice day, of any kind. The 12-week minimum from 17 QA issue 7 is gone; the most is still 26 weeks on Stats and 12 in the preview. In the first week, the days before that first day have no square. The principle was honest over flattering, where true numbers cut both ways: an empty square says a day was missed, and those days weren't.
- "Started" is the first practice day, not the day the account was made. It needs no new read, and practice added by hand for an earlier day takes the calendar back to it.
- One week reads "This week" and "Practised on 1 day this week.", with no "Best calendar week" line, which would only repeat it.
- Left as it is: "Last two weeks" is a fixed window of 14 bars, whose caption says "of the last 14 days".
- Verify with `heatmap.test.ts`, `StatsPage.test.tsx`, `stats.spec.ts` and `outside-practice.spec.ts`.
