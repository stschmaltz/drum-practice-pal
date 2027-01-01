# Routines

Planned work, in `src/features/routines/`: a queue of steps played one after another from Free practice.

## Playing a queue

- `useRoutine` owns the draft and the step being played. Preparing a step and sounding it are separate presses: `stopForStep()` stops and rewinds, and only Play starts it.
- A step's clock moves only with time that counts as practice (`eligibleMs()` from the tracker). It writes nothing, never stops a take at zero and never changes step.
- A named click step opens at its last played tempo, ahead of the plan's suggestion, and counts a session still on its way to the server. A history that hasn't been read yet is not an empty one: wait for it, with an end to the wait.
