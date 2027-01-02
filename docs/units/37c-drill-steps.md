# Unit 37c: A drill as a routine's step

## Build

**What it does for a drummer, and what it can't** (the plan's section had no such paragraph; it does now). Practice starts and is deliberate: a warm-up in a routine opens on its notation at the tempo it was left at. It can't hear whether the strokes were even, and nothing on screen says so: the record is the drill, its time and its BPM, as when it is opened by hand.

### Walk-through

- **Day one, one song, no exercises:** Routines, Add drill, the drill, Start: four taps, then Play. Nothing has to be named.
- **A step that is only words:** Change, Swap for, the drill (near ones first), Save to routine. No typing, and its notation is there.
- **Offline at the jam space:** a drill step never opened before plays. A swap holds for the run and says it isn't saved.
- **A drill the app no longer has:** the step keeps its name and instruction, and has Replace and Skip.
- **Never uses it:** one more button in the draft.

### What changed

- `RoutineStep.drillKey`, `hasOwnScreen` and `pathFor(step)` are the one rule for where a step is played. `DrillPage` sits in `SongRoutine` and under `RoutineRoutes`, as a loop's screen does. `DrillPanel` gives the step its clock (`useDrillClock`) and its place in the band.
- **Gone:** the exercise made for a drill, and all that waited for its name (`NewPractice`, `awaitsName`, `useNamePractice`). Steps saved as a named exercise stay as they are.
- `20270102000000_routine_step_drill.sql`, `"kind": "drill"` in plan files, `DrillPicker`, and the drills `triple-kicks-eighths`, `triple-kicks-sixteenths` and `doubles-in-sixteenths`.
- Searching exercises and drills takes a plural for its singular and lists the plainest first. Song search is as it was. On the drills' list the matches keep their group headings, the group of the best match on top.
- A drill opened by hand now counts a session still on its way to the server for its tempo too.

### Found on the way

Two sends of one new routine at the same moment (a retry while the first is still out) could have the second refused with 23505: `on conflict (id)` leaves the other unique key, `(id, user_id)`, unguarded. It was there since Unit 29, and nothing was lost, since asking again answered. Raced in a scratch database, 3,237 of 16,000 inserts were refused, and none with `on conflict do nothing`, which the new `save_routine` has. `tests/db/routines.test.ts` already had the test, which failed now and then.

### Decisions (the other option in brackets)

- A swap clears the instruction: the drill's screen says how it is played (copy that text into the step, which then shows twice)
- A swap over a backing drops it, and the drill's own Backing opens as it was last chosen (carry the step's over)
- An exercise and a drill of one name are both offered: they have tempos of their own (the drill alone). So a step swapped from an exercise to its drill opens at the drill's tempo, not the exercise's
- A suggested BPM on a drill comes only from a plan file. The draft shows it and can't change it (a field)
- Add drill lists those played lately first (the catalogue's order alone)
- Replace on a song's step still offers songs only (drills too)
- "Add to a routine" on a drill's screen was not built
- A plan file with an unknown `drillKey` is refused whole (an open slot, as for a backing). A gone drill is exported as an exercise to match, or its own file couldn't be read back
- Start tempos of the new drills: 80 and 60 BPM for the kicks, 70 for the doubles

### An older copy of the app

It throws on a kind it doesn't know, so once a drill step is saved it can't read the routines list: with a list on the device it keeps that, and otherwise says it couldn't load. Nothing is lost, and "Reload to update" mends it. Nothing cheap helps from here. Saving the step as a click with a drill beside it would be readable there, but that copy would drop the drill when it saved the routine again.

### Async windows and inputs

- **The drill's sounds loading:** Previous, Next, Change, Retry and End work. Play and the clock wait.
- **The sessions late:** the BPM moves to the last tempo only while nothing was pressed.
- **A session just left still being sent, online or off:** the same drill opened again reads it from the device.
- **A swap's save out:** the drill is open and plays. The answer lands on the step, whichever screen is on show.
- **Playing, then Next, Previous, Back, End or a swap:** the click stops, and the drill's session is logged once.
- **The editor open while it plays:** the click goes on, and Back closes the editor only.

### Known gaps

- **A swap to a drill can't be fully undone.** The backing it drops can't be chosen again from the list, and an exercise swapped back to comes without the instruction the step had. Just this time leaves the routine as it was. This is the first thing to improve if it bites.
- On a database from before the migration, one refused drill holds back the run's other changes to that routine too, until it is saved or swapped away.
- At rest on a small phone and a phone on its side, the first bar is under the window's edge until Play brings it up. Play, the BPM and Next are in view.
- A drill under 30 seconds in a step is not kept, as anywhere.
- Chromium only. Nobody has heard the new drills or read them from a kit.

### How to verify

`npm run check`; `npm run test:db -- tests/db/routines.test.ts`; `drill-steps.spec.ts`, `step-changes.spec.ts`, `every-mode-counts.spec.ts`. By hand: start a routine, swap a step for Double stroke open roll, Save to routine, change the tempo, play a minute, End, and start it again on a second device. For Shane: are the two kick drills the ones you meant, and are 80 and 60 BPM right to begin at?

The hosted database's constraint names and rows were checked on 2027-01-02, and fit the migration.

## Build (fixes)

From QA: 37c passed, and one major came from 37a, live on main. Tests failed first.

- **A click step's editor that couldn't be closed.** After a song's or a drill's screen, or a reload and Resume, Cancel, Back and both saves left it on show, and it went on to the next step, where words typed in it were lost. `StepEditor` was keyed by the count of steps opened and `StepSaveNotice`, beside it, by the step's place; equal, React leaves the old one's elements on the page. Each key has a prefix now. No other component has two keyed siblings outside a list whose keys can meet.
- **React only warned of it,** so every test passed. `src/test/setup.ts` fails a test on that warning.
