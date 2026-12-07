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
- What it draws when a streak has run out is decided, not "Streak: 0 days": the weeks alone while only the weekly streak runs, and no streak at all with neither (the line keeps its room). One writer for that and for the flame's title, `runningStreaksLabel`.
- Test first: `SongOverviewPage.test.tsx`, "follows the calendar while the overview stays open", which fails on the old clock read at the Sunday step.
- No checklist row covered "a figure worked out from the clock, read once"; one is added under "What is drawn".

## Merge with main (Unit 22)

Unit 22 (practice outside the app) merged first and conflicted in seven files. Both sides are kept:

- The weekly functions in `streak.ts` take `PracticeDated` and get their days from `practiceDayKeys`, so they read a day through `sessionDay` like the daily ones. An outside entry keeps a week, and stays in the week of its own date in any zone.
- `mondayOf` stays in `days.ts`; `heatmap.ts` imports it there beside Unit 22's `sessionDay`.
- `StreakLine` takes `PracticeDated[]` and draws both lines; the badges' and records' inputs are Unit 22's, with the weekly measure and record added.
- New tests in `streak.test.ts`, under "practice added by hand (Unit 22)": a week with only an outside entry keeps the weekly streak, and an entry on a Monday is in that Monday's week west of UTC.
- `tests/e2e/stats.spec.ts` merged cleanly: its weekly oracle reads every session, and Unit 22's `everySessionOf` gives it the outside entries.
