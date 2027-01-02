# Unit 37b: Play a routine again

## Build

**What it does for a drummer, and what it can't** (the plan's section had no such paragraph; it does now). Practice starts: the routine being worked on is on top, one press from its first step. It is seen to work: the days it has had, and where each step's tempo began and is now. It can't tell a good day from a bad one, or a whole run from one step of it, so it says "Played on" and nothing more.

### Walk-through

- **Day one, one song, nothing planned:** Routines is as it was. No count, no card.
- **One homemade routine, played once:** it is the card. Routines, Play again, Play.
- **A month of routines:** the week's one is on top at every size with 23 in the list, and a search finds it like any other.
- **Offline at the jam space:** the day shows at once, through a reload too, and is sent later. Where the days were never read on the device it says "Played today" and claims no count.
- **Never repeats a routine:** one line under the names that have been played.

### What changed

- `20270102100000_routine_days.sql`: one row per user, routine and day. Select and insert only.
- `routineDays.ts` (the rules), `useRoutineDays.ts` (the read, the queued write, the order), `stepTempo.ts`, and `sessionShares.ts` beside the tracker. `SavedRoutineList` has the card. `ResumeRoutine` gives way to it once something has been played.
- The outbox has a fourth kind, `routineDay`, whose id is the routine and the day.
- `isMissingTable` is shared by the three reads that asked for it by hand.

### Found on the way

A session under 30 seconds stays open across a stop. Twenty seconds of an unnamed click, then a routine's unnamed click, are one session, so "the routine on show when it began, or ended" would have given a routine time that wasn't its own, or taken its own away. Each routine is now given the time played in it, and a day needs 30 seconds of that.

### Decisions (the other option in brackets)

- A day counts what was played on the planned part. Another loop reached by a pedal from the step doesn't, as its clock doesn't (count all of it)
- Of several routines played on one day, the one played last on this device comes first (`routinePosition.ts`), then the one begun last that day (the order of the list). `created_at` is in the table for the second
- The others that have been played come next, the last played first, then the never played in the order they were (all in their old order)
- Left at its last step, a routine has Play again as its main button and Resume beside it: most likely it was finished there (Resume always). Free practice's own card is as it was
- A routine left part way that isn't the one played last is a line in the card, with its own Resume (on top in its place)
- With Resume in the card, "Start over" is called Play again there. Free practice's own Resume card keeps Start over
- The order, and which routines have a "Played on" line, are held while Routines is open. A day played on another device shows at the next visit, unless that routine has a line already, whose count moves at once
- The card takes the routine out of the list under it (in both)
- A day whose session the server refused still counts, since the practice was there (wait for the session's answer, which would tie the two writes together)
- A failed read of the days shows no counts and says nothing (an alert on a page that works)
- Deleting a routine that has days says they go with it. A duplicate, or a plan imported again, starts from none
- A day more than one ahead of the server's is refused, as a session is
- A tempo is the exercise's own, played in this routine or not, each day at the one most of it was played at, as on Stats. A drill's own screen says its last session's

### Async windows and inputs

- **A day on its way, or paused offline:** everything works. More practice of that routine that day sends nothing more. Sign-out waits for it, as for a session.
- **A forced sign-out while a step plays:** the session and the day are both kept for that user's next sign-in, and no other user's.
- **The days being read as Routines opens:** every Start waits, 2 seconds at most, as it does for the routines. The first read on a device holds the list behind "Loading routines…" for as long. A later answer changes the counts on show and moves nothing.
- **The routine deleted here or elsewhere, or no table yet:** the day is dropped without a word.
- **Midnight with the page open:** "today" becomes "yesterday", and the order is chosen again.

### Known gaps

- A day is sent without `keepalive`. A routine of one step, ended by closing the tab, has its day sent when the app is next opened there.
- A day shows on another device only once it was sent, so one practised offline is counted there later.
- While the migration hasn't landed, a day practised isn't counted, and never will be.
- A tab still on an older build deletes a day it finds waiting in the outbox, and can fail on "Sign out anyway" (`docs/release.md`). The session is safe.
- A device that has only opened Songs holds the routines offline but not their days.
- Chromium only, and nobody has used it at a kit.

### How to verify

`npm run check`; `npm run test:db -- tests/db/routine-days.test.ts`; `play-again.spec.ts`. By hand: play a routine for a minute, leave it by the nav, open Routines, and again on a phone. Then the same in airplane mode. Ask at the kit: is "Played on 3 days" enough to know which one you are on?

## Build (fixes)

From Copilot on #103. Each has a test that failed first.

- **A day from before the routine was started.** A click of 20 seconds left open overnight and a routine played the next day are one session, and the routine was given the session's day. It is given the day its own share began (`sessionShares.ts`). Played across midnight, that is the day it began, as for a session.
- **Resume and Start over could be pressed while the days were checked,** and the card then took their place. They wait as the list's buttons do, 2 seconds at most.
- **A day that was saved while the history had never been read** went from the page until a read succeeded. Days confirmed here are kept apart from the history (`routineKeys.daysSent`), so the card stays and says "Played today", with no count. They are kept for offline too, and the history counts each once when it comes.

From QA on the same build, each with a test that failed first:

- **A day was lost when the page was reloaded or closed while a step played.** The write was asked for in time, in the same task as the session's. Chromium drops a write to IndexedDB that hasn't been made when the page goes: every time on a reload, 8 of 8, explicit `commit()` or not. The session got through only by its `keepalive` request, so **one ended that way offline was lost too, and had been since Unit 11**. `leftBehind.ts` writes each outbox entry to localStorage first and takes it away once its row is written. The next start moves what is left into the outbox. `play-again.spec.ts` reloads and closes the page mid-play on a click, a drill and a loop with every request failing, and finds one day and one session of each.
- **The week's routine fell below all the never played ones** once another was played. Played ones come first now.
- **A, B, then A again left B on top.** The days can't say it, so this device remembers its last.
- **Lines put in by a late answer moved the buttons.** They wait for the next visit, as the order does.
- **A drill's "now" was its last session, however short,** beside an exercise's most-played tempo. Both are the day's most played.
- **Resume was the main button of a finished routine.** See Decisions.
- **An outbox entry of a kind a build doesn't know** broke "Sign out anyway" and was deleted by the replay. It is now said as "Your latest practice or changes" and left for the build that knows it.
- **The delete question** has a gap above it, and its buttons are in view at 375x667.

**Async window:** between an entry's copy and its row, a second tab opening can move the copy into the outbox and send it. It is the same row under the same id, as for any entry another tab finds.
