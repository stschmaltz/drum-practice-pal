# What is recorded

Only practice that happened, and all of it (`docs/product.md`, The numbers have to be true).

## The rules

- `sessionTracker.ts` is a pure reducer and holds every rule; a new one goes there with a test. Only sounding time counts, a count-in or a buffering video is a gap, and a session is logged from `SESSION_MIN_PLAY_SECONDS` of play. Its speed is the one most of it was played at, the later on a tie.
- What is practised is a `PracticeTarget`: a loop, the whole song from one source, or free practice. A change of target ends the session.
- A hidden page stops a loop's and the tab's time. A recording's goes on while the video plays, and free practice's while the click is proven to sound. Anything new that counts unseen needs its own proof of sound, and not one from a timer.
- **Say which kind a thing is, never what it isn't.** Use the predicates (`isLoopSessionRecord`, `isLoopPractice`, `isOutsidePractice`, `isFreePractice`), so a new kind is skipped by loop-only code by default.
- Practice outside the app is added by hand, counts toward time and streaks, and never toward loops or speed. Its day is a date, never an instant made from one: ask `sessionDay` for any session's day.

## Sending

- `usePracticeTracker` feeds the tracker from one effect, because choosing a loop changes the loop and the speed together. Don't split it.
- A session leaves by the hook's mutation, by `logSessionUnobserved` as the screen unmounts, or by a `keepalive` request from a hidden page; listen to both `visibilitychange` and `pagehide`. All send the same row with the same client id, so a repeat is harmless. `keepaliveInsert` is the one call to PostgREST without supabase-js, and only for a write that must leave a hidden or closing page.
- `sessionWrite` picks the table by kind. A new kind joins it rather than adding a write of its own.
- A session played in a run of a saved routine also counts that routine's day, in a write of its own that starts after the session's (`docs/agents/routines.md`).
- A session that ends after a sign-out is kept in the outbox for that user's next sign-in.

## On screen

- Nothing appears when a session is logged on the practice screen. The song's overview sums the sitting up on return (`sittings.ts`, in memory only).
- `/songs/:id/loops/:loopId` opens a loop once, by a list read since the page opened (`useRequestedLoop`). It can't start playback; that takes a tap.
- A loop's History is one row per day, by the same rule as the Stats chart's `dailySpeeds`. A test holds the two together.

## Tests

- Fake only the clock (`toFake: ['Date']`). `shortSessions(page, 2)` lowers the 30 seconds in e2e. Steps are in `tests/e2e/practicePage.ts`.
- A new way to practise joins `tests/e2e/every-mode-counts.spec.ts`, which plays every mode in one sitting and checks the seconds saved.
- For anything that records, test each way it must not: nothing sounding, paused, hidden, failed, left running, the screen left. Assert the row sent, or that none was.
