# Songs, practice screen and Stats

## Three levels

- Songs (`/`), a song's overview (`/songs/:id`), then a loop's practice screen (`/songs/:id/loops/:loopId`) or the whole song (`/songs/:id/play`). The first two load no player, so speeds there are percents.
- A screen that plays a song shares `SongGate`, `SongFileGate`, `BackLink` and `playerScreen.tsx` (`src/features/song/`).
- **The practice screen is about the loop.** It draws only the loop's bars and one either side (`setVisibleBars`), Play waits until the loop is open, and every speed change is saved as it is made. "Show whole song" is the loop form being open: one state for the drawing, the taps and the save sheet.
- Lists are plain rows with one progress mark and one main action each.
- What appears on a screen being tapped is sized in its first render and filled in later.

## Stats

- Every number answers one of three questions: am I showing up, is each loop getting faster, what have I neglected. One that answers none doesn't go on the page, and no graphic is a shape without its numbers and dates.
- **Derived, never stored**: pure modules in `src/features/stats/` over `useAllSessions()` and `usePracticeLoops()`, taking `now`. Each says which kinds of session it counts, with a test. `allKinds.test.ts` runs every module over every kind; a new kind joins it.
- Rules that keep the numbers true:
  - A loop's speed on a day is the one it had the most play time at, never the last one tried.
  - Parts add up to their total. What has no name goes under "Other".
  - Nothing is said that only restates one day: no comparison with an empty period, no weekly streak of one week, no records before the second day.
  - A record stands until it is beaten.
  - A calendar starts at the first practice day, with no empty squares before it: they would read as days missed (Shane, 2027-01-01).
- Days are local calendar days: step them with `addDays`, never by 24 hours. Screens take `now` from `useToday()`.
- Weeks start on the account's day. Every function counted in calendar weeks takes `weekStartsOn` with no default, and a screen says nothing in weeks until `useWeekStart()` has an answer.
- Each kind of number has one writer in `statLabels.ts`, and each date one in `dateLabels.ts`. Copy is English whatever the browser's language (`COPY_LOCALE`): never a bare `toLocaleString()` or `Intl` with no locale.
- Charts are SVG drawn by the app, with no chart library: a one-line summary as the name, a hidden table of the numbers, and labels that give way rather than overlap.
- Copy spells the verb "practise" and the noun "practice". Identifiers keep their names.

## Tests

- Build dates with local `new Date(y, m, d)`, and weekly cases whole weeks apart, so a test means the same on any day it runs. Dates near New Year carry a year.
- `stats.spec.ts` works out every number on the page again from the database, with none of the app's code. Keep it that way.

## Practice review

- Review uses the Stats page's own period and sessions. Tempos are compared only within one practice, meter and backing.
- Copied text is exactly what the preview shows. Names stay out until they are asked for, each period afresh.
