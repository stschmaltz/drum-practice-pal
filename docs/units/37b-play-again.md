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
- Of two routines played on one day, the one left part way here comes first, then the one begun last that day (the order of the list). `created_at` is in the table for this
- A routine left part way that isn't the one played last is a line in the card, with its own Resume (on top in its place)
- With Resume in the card, "Start over" is called Play again there. Free practice's own Resume card keeps Start over
- The order is held while Routines is open. A day played on another device moves it at the next visit, though its count shows at once
- The card takes the routine out of the list under it (in both)
- A day whose session the server refused still counts, since the practice was there (wait for the session's answer, which would tie the two writes together)
- A failed read of the days shows no counts and says nothing (an alert on a page that works)
- Deleting a routine that has days says they go with it. A duplicate, or a plan imported again, starts from none
- A day more than one ahead of the server's is refused, as a session is
- A tempo is the exercise's own, played in this routine or not, by the numbers Stats and the drill's screen show

### Async windows and inputs

- **A day on its way, or paused offline:** everything works. More practice of that routine that day sends nothing more. Sign-out waits for it, as for a session.
- **A forced sign-out while a step plays:** the session and the day are both kept for that user's next sign-in, and no other user's.
- **The days being read as Routines opens:** every Start waits, 2 seconds at most, as it does for the routines. The first read on a device holds the list behind "Loading routines…" for as long. A later answer changes counts and moves nothing.
- **The routine deleted here or elsewhere, or no table yet:** the day is dropped without a word.
- **Midnight with the page open:** "today" becomes "yesterday", and the order is chosen again.

### Known gaps

- A day is sent without `keepalive`. A routine of one step, ended by closing the tab, has its day sent when the app is next opened there.
- While the migration hasn't landed, a day practised isn't counted, and never will be.
- A tab still on an older build deletes a day it finds waiting in the outbox. The session is safe.
- A device that has only opened Songs holds the routines offline but not their days.
- Chromium only, and nobody has used it at a kit.

### How to verify

`npm run check`; `npm run test:db -- tests/db/routine-days.test.ts`; `play-again.spec.ts`. By hand: play a routine for a minute, leave it by the nav, open Routines, and again on a phone. Then the same in airplane mode. Ask at the kit: is "Played on 3 days" enough to know which one you are on?

## Build (fixes)

From Copilot on #103. Each has a test that failed first.

- **A day from before the routine was started.** A click of 20 seconds left open overnight and a routine played the next day are one session, and the routine was given the session's day. It is given the day its own share began (`sessionShares.ts`). Played across midnight, that is the day it began, as for a session.
- **Resume and Start over could be pressed while the days were checked,** and the card then took their place. They wait as the list's buttons do, 2 seconds at most.
- **A day that was saved while the history had never been read** went from the page until a read succeeded. Days confirmed here are kept apart from the history (`routineKeys.daysSent`), so the card stays and says "Played today", with no count. They are kept for offline too, and the history counts each once when it comes.
