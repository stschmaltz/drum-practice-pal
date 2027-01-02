# Routines

Planned work, in `src/features/routines/`: a queue of steps played one after another from Free practice.

Planned work lives here, not on Free practice's first screen or on Songs: Songs shows its way in only when `useHasSavedRoutines()` says there is something to start.

## Playing a queue

- `useRoutine` owns the draft and the step being played. Preparing a step and sounding it are separate presses: `stopForStep()` stops and rewinds, and only Play starts it.
- A step's clock moves only with time that counts as practice (`eligibleMs()` from the tracker). It writes nothing, never stops a take at zero and never changes step.
- A named click step opens at its last played tempo, ahead of the plan's suggestion, and counts a session still on its way to the server. A history that hasn't been read yet is not an empty one: wait for it, with an end to the wait.

## Going back

- Each step opened is a history entry holding ids only. `trail.ts` mirrors those entries and `RoutineRunProvider`, above every page, keeps the run in memory. Move through a run with its `begin`, `open`, `leave` and `finish`, never with `navigate`.
- The browser's history is the truth: on `popstate`, and on every arrival, the trail goes to the entry it stands on. Its Back is made late, so `useMoves` makes one move at a time. Never decide from React's `location` alone: two moves in one render can end where they began, and then it never changes.
- A step's editor is a history entry over the step's (`useStepPanel`). A new panel in a run does the same, or Back takes the drummer off the step.
- The browser says which step is open. `useRoutine` follows it, so a click step opened by Back goes the same way as one opened by Next. All click steps share one mounted page, and each song step is mounted afresh.
- A way back drawn on a step's screen goes through `useStepBack`, so no two of them differ. On a page that isn't a step, `offersRoutine` decides whether `BackToRoutine` is drawn.
- A change to the draft or the saved routine behind a run that isn't on show calls `drop`: it can't be gone back to.

## Changing a step while playing it

- `StepChanges` (`stepChanges.ts`, above the players) holds what a run has changed, over the plan and never in it: `kept` is from now on, `once` is for this run. Read a run's steps through `playedSteps` or `stepsOfVisit`, and its plan through `latestPlan`, or a save that has landed is missed.
- New words or minutes change `run.step` and leave `run.entry` alone: nothing stops, no clock starts again and focus stays. A swap goes through `enter`.
- One save is out at a time. A lost answer is asked for again whole before anything newer goes, and a run never waits for a save, so nothing in `enter` may check `saving`.
- What was asked for from now on outlives the run (`unsaved` in the snapshot), in memory. It goes only when it is saved or the drummer discards it.
- A name typed for a step sets `ownLabel`, or a draft and a retry would let it follow its exercise's name again.

## Songs, loops and drills as steps

- `songStep.ts` maps a step to a screen and to what it records. A reload ends the run, and pedal or source detours don't.
- A drill step (`drillKey`) has a screen of its own as a song's does: ask `hasOwnScreen(step)`, never `step.song`, for whether a step leaves the metronome's page, and `pathFor(step)` for where it goes. `SongRoutine` draws the step above all of them, and `useDrillClock` is a drill's `useSongClock`.
- A drill step has no practice, backing or meter. Its suggested BPM counts only while the drill has no history. A key the app no longer has (`isGoneDrill`) is kept with its label.
- A step checks its song, loop or video afresh on entry, and goes by the copy on the device after `FRESH_READ_WAIT_MS`. Once a step is playing, a reconnect never remounts its player.
- The same song twice in a queue is two steps: each opens paused with a clock of its own.

## Saving

- Save through `save_routine` with the revision that was edited and a write id. Retry an uncertain save with the same payload and id. A stale revision answers `PT409`: never raise 40001 in a function a client calls, since older PostgREST retries it without end.
- A deleted song, loop or practice leaves its labelled step behind.
- A new kind of step is an unknown one to every older copy of the app, which then can't read the list at all. It needs a reload there, so say so in the release.
- Where a run was left (`routinePosition.ts`) is kept on the device only. It is never practice, and resuming needs the same revision.

## The days a routine was played

- `routineDays.ts` has every rule: what a session is practice from (`routinePractised`), the count, the words and which comes first. `useRoutineDays.ts` reads and sends them. Say "Played on", never done, complete or missed: nothing here is a goal, a countdown or a lock.
- `usePracticeTracker` counts a day, beside the session and never in front of it. A session too short to log stays open across End and Start, so `sessionShares.ts` gives each routine only the time played in it, a day needs the 30 seconds from that, and it is the day that share began.
- `usePlayedRoutines` puts the played ones first and holds the order, and who has a line, while the list is open, so no late answer moves a button from under a finger. The last played on this device (`routinePosition.ts`) settles a day with several. What it can't know it doesn't say: days never read give "Played today" with no count, from what this device sent (`daysSent`).
- The list has one card, for the routine played last, with one main button: Resume if that one was left part way, otherwise, or if it was left at its last step, Play again. Another left part way is a line in the same card.
- `stepTempo.ts` takes a day's most-played tempo, as Stats does.

## Importing and exporting

- The file format is `docs/portable-plan.md`. `portablePlan.ts` checks the whole document both ways, and the size before reading. `planImport.ts` never guesses a match and gives every copy new ids.
- An interrupted import is kept for its tab and account, and only a press sends the rest.
- A drill needs no match, and an unknown `drillKey` refuses the file. The guide lists every key, and a test fails when a drill isn't in it.
- Where names can repeat, a control's accessible name carries what tells it apart.

## The ready-made exercise

- `riff.ts` is an ordinary queue of untimed steps that is thrown away at the end, and it leaves any draft alone. Saving makes a normal routine of it. Each pass mutes the guide drums again and keeps the tempo.
