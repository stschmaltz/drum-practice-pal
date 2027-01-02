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
- The drills whose names share a word with the step come first, as "Drills like this step", each word in turn and plain rudiments before the exercises made of them (catalogue order only)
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
- **The editor open:** Next, Previous, Back and Escape close it and drop what was typed. The click plays on, and Back or Escape leaves the step as it was.

### Known gaps

- A change that never reached its routine is kept after End in memory only: a reload or a sign-out loses it.
- A drill's name that arrives late covers the whole unnamed click that is open. That can include up to 30 seconds from an unnamed step just before it, the same rule as New on the metronome.
- In a phone on its side the editor is taller than the window: Play stays in view, the clock and Next are a scroll away.
- In the sticky bar over a playing score an unsaved change is heard, not drawn, until Pause.
- A deleted exercise or song elsewhere in the routine refuses the save. The step says so and sends the drummer to Routines.
- Only Chromium was run, and nothing was heard by ear or tried at a kit.

### Going back (added while 37a was being built)

Shane, at the kit: "I need the ability to go back, like when doing routines."

- **Built:** `trail.ts` (the run's place in the browser's history, pure), `RoutineRunProvider` (the run, above every page), `BackToRoutine`, `useStepBack` and `SongBackLink`. `RoutineRoutes` only draws the step's screen now. Previous has Next's fill, edge and weight, and its arrow.
- **Walk-through:** day one with a song, its page is as it was. In a routine with no song, Back and Previous do the same. Offline nothing of it asks the network. From Stats, one press on the line or one Back opens the step again.

Decisions (the other option in brackets):

- Previous uses the entry behind when that is the step before, so Back afterwards goes one further back, not forward again (always a new entry)
- End steps back out of the run's entries to where it was started, so Back never walks through a routine that is over (leave them). With another page in between, only the last entry goes
- On Free practice the way back is the Resume card for a saved routine, which now keeps what was changed for this run. An unsaved draft, which has no card, gets the line (the line for both)
- The line is not on a page that plays (a song, a loop, a drill). It is on the drills' list
- The link above the title names the step before in the routine's order, as Previous does, even after a jump to this step. Back returns to where the jump was made
- First listen's Cancel is left off a routine's step: it led to the song
- The Free practice tab, pressed on a click step, leaves the click playing, as before
- "One riff, three feels" is a run like any other here, so Back returns to the last feel
- Changing the draft, or saving or deleting the routine, ends a run that was left

**Async windows:** two quick presses each count from the last, before the browser has moved. A move to another screen takes the old one off at once. Back during a save, a drill's naming or a tempo still being read opens the step before, and the answer lands as it does after Next. A count-in is stopped by Back.

**Gaps:** after a reload the old entries are still in the browser. A song's opens as an ordinary song, and a click's as the metronome. On a phone narrower than about 354 px, or in the card on a phone's side, Previous is its arrow without the word.

### How to verify

`npm run check`; `step-changes.spec.ts` and `routine-back.spec.ts`, and `saved-routines`, `mixed-routines` and `portable-plans`. By hand: play a step, press Change, type over the name and save, and listen for a gap. Swap it for a drill, change the tempo, End, and start the routine again. Then the same in airplane mode. On a phone, swipe back from step 3 to the routines and forward again, and look at Stats in between.

## Build (fixes)

From Copilot on #100 and its first CI run. Each has a test that failed first.

- **A save or delete answered after the library was left** now ends the run it was about (`forget` in `trail.ts`, called from the write's promise). If the drummer has gone back in meanwhile, the open step plays on and the run ends when it is left.
- **Minutes changed to Untimed on a running step** show "Untimed" at once. Given minutes again, the clock counts from the same start.
- **A drill tried "Just this time" and then saved** gets its exercise: `once` keeps which drill it is, and only `kept` has one made.
- **New words just for now, while a drill's exercise is being made,** take the exercise when it comes. A later swap doesn't.
- **The row of buttons wrapped on CI,** whose font is wider. It now has at least 14 px to spare at 360, 375 and 390 px in Verdana's widths (DejaVu Sans's), in the card and in the sticky bar. Next's arrow gives way before Previous's word.
- **`SettingsPage.test.tsx`** gives its first find four seconds: the page was still loading after the default one on a slow runner. Nothing in this unit touches it.

**Async windows:** a library save that is out locks "Back to routine" for the draft on that page, as it locks Resume. From another page the draft can be gone back to, and it then stays until End.

From QA on the same build, each with a test that failed first:

- **Next then Back before the move was drawn** left a blank page for good on a song's step, and the wrong step on a click's. Two moves in one render can end where they began, so React's `location` never changed and nothing heard of the second. The trail now goes by the browser's own history, moves are made one at a time, and a page is only taken off while a move to another is known to be on its way. Tested with Next and Back, Back and Forward, and Previous and Next, 0, 10, 50 and 120 ms apart, from click and song steps, at full speed and six times slower.
- **Back with the editor open** left the step. The editor has a history entry of its own now: Back closes it with the sound going, and so does Escape, from its fields too. Forward opens it again.
- **"Singles and doubles" opened on exercises made of them.** Single stroke roll and Double stroke open roll now lead the list.
- **End threw away a "Save to routine" that had not got through.** It is kept, sent by itself when the connection is back, and said at the top of Routines with Save again and Discard. Another routine doesn't drop it, and its own, started again, has it from the first step. A routine changed elsewhere is never written over: it then says it couldn't be saved.
- **Copy:** several steps are "them".

Decisions: what was asked for is also kept when the run ends any other way, by starting another for one. While its run is still going the step offers the save and nothing is sent unasked, as before. Deleting the routine lets its unsaved change go with it.
