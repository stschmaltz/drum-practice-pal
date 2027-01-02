# Routines

Planned work, in `src/features/routines/`: a queue of steps played one after another from Free practice.

Planned work lives here, not on Free practice's first screen or on Songs: Songs shows its way in only when `useHasSavedRoutines()` says there is something to start.

## Playing a queue

- `useRoutine` owns the draft and the step being played. Preparing a step and sounding it are separate presses: `stopForStep()` stops and rewinds, and only Play starts it.
- A step's clock moves only with time that counts as practice (`eligibleMs()` from the tracker). It writes nothing, never stops a take at zero and never changes step.
- A named click step opens at its last played tempo, ahead of the plan's suggestion, and counts a session still on its way to the server. A history that hasn't been read yet is not an empty one: wait for it, with an end to the wait.

## Songs and loops as steps

- `songStep.ts` maps a step to a screen and to what it records. `RoutineRoutes` carries the run between screens; ordinary navigation or a reload ends it, and pedal or source detours don't.
- A step checks its song, loop or video afresh on entry, and goes by the copy on the device after `FRESH_READ_WAIT_MS`. Once a step is playing, a reconnect never remounts its player.
- The same song twice in a queue is two steps: each opens paused with a clock of its own.

## Saving

- Save through `save_routine` with the revision that was edited and a write id. Retry an uncertain save with the same payload and id. A stale revision answers `PT409`: never raise 40001 in a function a client calls, since older PostgREST retries it without end.
- A deleted song, loop or practice leaves its labelled step behind.
- Where a run was left (`routinePosition.ts`) is kept on the device only. It is never practice, and resuming needs the same revision.

## Importing and exporting

- The file format is `docs/portable-plan.md`. `portablePlan.ts` checks the whole document both ways, and the size before reading. `planImport.ts` never guesses a match and gives every copy new ids.
- An interrupted import is kept for its tab and account, and only a press sends the rest.
- Where names can repeat, a control's accessible name carries what tells it apart.

## The ready-made exercise

- `riff.ts` is an ordinary queue of untimed steps that is thrown away at the end, and it leaves any draft alone. Saving makes a normal routine of it. Each pass mutes the guide drums again and keeps the tempo.
