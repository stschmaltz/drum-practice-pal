# Unit 37a: Change a step while playing it

## Build

### Walk-through as the users in `docs/product.md`

- **Day one, a song and no exercises:** nothing of this shows until a routine runs. A song's step has Change (its name, instruction, minutes) and Replace inside it. No exercise, drill or name is asked for.
- **Missing a piece:** with no named exercises the drills are still there to swap for. A step whose exercise, song or loop was deleted keeps Replace on show, now with the same two choices.
- **Offline at the jam space:** the change is in the run at once and the step says it isn't saved. Back online it offers "Save again". The drills need no connection.
- **Never uses it:** one more word in the step's row of buttons, and a card no taller than it was.

Presses, hands on sticks: Change, Swap for, the drill, Save to routine. No typing.

### What changed

- `stepChanges.ts` is the one owner of what a run changed, a plain class above the players (`StepChangesProvider`, in `RoutineRoutes`). It queues saves, keeps a lost write for its retry and makes the exercise a drill needs. `stepEdit.ts` has what a swap sets and fills in.
- `StepEditor`, `StepSaveNotice` and `StepFields` (the minutes and instruction fields, shared with the draft) are new. `useRoutine` has `change`, `startDraft` and a run's `entry`. `SongRoutine` uses the same editor, and `RoutineVisit.replacement` has gone.
- No migration, and nothing new is recorded.

### Decisions (the other option in brackets)

- "Just this time" lasts for the run, so Previous finds it again (for one pass, as Replace was)
- "Just this time" with a drill that isn't an exercise yet makes none, so that time is unnamed (name it anyway). The same goes for a draft, which is written nowhere
- A swap keeps the backing. A drill whose bars don't fit it (3 in 4) plays to the click (always keep it). Over a backing a drill opens at the backing's tempo, not its own
- Another exercise brings the meter of its last click too, since its BPM counts clicks (keep the step's)
- The drills whose names share a word with the step come first, as "Drills like this step" (catalogue order only)
- One button, Change, with Replace inside it on a song's step (both in the row, which then wraps on a phone). With nothing to play the button is Replace and opens the choices
- A step matched again to an exercise it had lost keeps its words, tempo and meter (fill in the new ones)
- Another song clears the instruction. Another part of the same song keeps it
- A draft's main button is "Update draft", since nothing is saved
- "Saved", "Saving…" and "This run only" stand beside the step's number, where they take no height
- After a change from another device the run offers only "Just this time" (merge this step into the newer routine)
- "Save again" sends every change the run still has unsaved, since each was asked for

### Async windows and inputs

- **A save out:** Next, Previous, End, Play and another change all work. The next change follows on the revision that comes back. After End the library is locked until the last one is in, as for any save there.
- **A drill's exercise being made:** the drill is open and playable unnamed, at its own tempo. When the name comes, a click that is going takes it in place. If nothing was touched or played, the step opens as the exercise would (its last tempo, if another device had it).
- **The answer lost:** the same write goes again under its id, first, even when something newer waits.
- **The song's screen opening meanwhile, or the run left by the nav:** the place to resume moves on to the new revision either way.
- **The editor open:** Next and Previous close it and drop what was typed. The click plays on.

### Known gaps

- Changes still unsaved when the run ends are gone, as the step says ("for this run").
- A drill's name that arrives late covers the whole unnamed click that is open. That can include up to 30 seconds from an unnamed step just before it, the same rule as New on the metronome.
- In a phone on its side the editor is taller than the window: Play stays in view, the clock and Next are a scroll away.
- In the sticky bar over a playing score an unsaved change is heard, not drawn, until Pause.
- A deleted exercise or song elsewhere in the routine refuses the save. The step says so and sends the drummer to Routines.
- Only Chromium was run, and nothing was heard by ear or tried at a kit.

### How to verify

`npm run check`; `step-changes.spec.ts`, and `saved-routines`, `mixed-routines` and `portable-plans`. By hand: play a step, press Change, type over the name and save, and listen for a gap. Swap it for a drill, change the tempo, End, and start the routine again. Then the same in airplane mode.
