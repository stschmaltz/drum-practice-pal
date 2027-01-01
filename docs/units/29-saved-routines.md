# 29 Save a routine and resume it

## Build

### Walk-through before coding

- On day one, take an uploaded song into Free practice → Routines → Add song. A whole tab works without loops, recordings or history. Start remains available before naming anything. Save offers the first label as a name. Another device can pick the saved name and press Play.
- Without songs or named practice, Add current works with the ordinary click. A deleted target keeps its cue and label. Replace it for this run or skip to the next step.
- Offline, start a cached plan or a disposable queue. Remote edits wait for a connection. A missing file does not block playing the next available step.

### Decisions and files

- The plan follows the account. Only this device remembers where to offer a return (principles 2 and 7). Resume starts the matching occurrence paused with its entire timer. A changed revision points back to the list. No step, pointer or planned minute counts toward Stats.
- `20270101032212_saved_routines.sql`, generated database types and `tests/db` add owner-only plans and ordered steps. One transaction checks ownership, revision and references and replaces the children. A deleted target clears its foreign key and keeps a named slot. Deleting a plan cascades only to its steps.
- In `src/features/routines`, `savedRoutine.ts` converts the rows and checks bounds. `routinesApi.ts` pages the parents and orders each bounded child list. `useSavedRoutines` uses the existing account cache. `RoutineLibrary`, `RoutineDraft` and `MetronomePanel` expose saving, editing, copying, deletion and return. `useRoutine`, `RoutineRoutes`, `visit`, `routine` and `RoutineRunner` keep the existing player and session ownership. `routinePosition` and `AuthProvider` isolate the local pointer. `unsentWrites` guards pending writes. `AGENTS.md` records the conventions.
- The library caps saved plans at 100 steps. Remote changes become visible on refetch. No cross-device position, elapsed time, automatic playback, background plan writes or proof of completion. If local storage is prohibited, direct playback still works.

### Async windows and inputs

- While the account list loads, the disposable queue and regular playback work. Online starts from the library wait for the read. Offline starts use the cached plan. Reconnect rechecks plans and the existing target hooks verify source availability. Sign-out and account changes clear the position and dispose the old route. Late reads belong to the old query key.
- While saving, deleting or reloading a stale edit, the draft and library lock together. Mutations join the pending-write warning and bypass the session outbox. A failed write leaves the draft. Retry reuses the same write ID for the unchanged payload. A revision conflict offers Reload routine or Save a copy. A stale delete cannot erase a newer revision. Cache updates cancel outstanding reads and revalidate after the last write.
- Step changes store the original occurrence ID even for a temporary replacement. Navigation and unavailable sources use Unit 28's recovery and player gates. End or confirmed deletion clears the matching position. A late response cannot change an active player's timer or synthesize practice.

### Verification and release

- Targeted client tests first passed 199 cases. Database tests passed 120 cases across routines, free practices and song links on local Docker. Applied only this migration to the shared stack. No reset, seed or hosted changes.
- `tests/e2e/saved-routines.spec.ts` covers two accounts, two devices, repeated targets, stale edits, duplicate and delete, a lost save response, offline restart, missing loops and history. The three routine specs passed 60 cases on phone, tablet and desktop. The additional rollout scenario passed three more. It intercepts only the missing-table response, checks a real session save and restores the endpoint before refresh. A separate export of `origin/unit-28` passed the warm-up, repeated loop, tab and First listen flow on the updated database at all three sizes.
- Before merging, verify that the migration sorts after every migration on `origin/main`. The person releasing should confirm that the hosted migration job succeeds and verify Save after refreshing.
- The full check passed 8,632 Vitest cases with two existing skips. Repeated all 21 saved-routine browser cases after adding keyboard handoffs to the saved plan summary and the safe Cancel choice during confirmation. All passed.
- At the kit, save two copies of one target with different cues. Interrupt the second, reload and resume from Free practice. Check that it opens paused and that no practice appears until playing. Try Start over, a rename on another device and a disconnected restart. Bet 13 still needs a drummer to judge whether resetting the timer loses useful context.

## Test

Build covered ordered copies, transaction rollback, owner checks, stale edits, deleted targets, offline resume, sign-out and preserved practice time. Additional checks exercise work that finishes late.

### Bugs found and fixed

After the database committed a save but the response was lost, closing and reopening the draft lost the write ID. A retry with the original content failed as a competing edit. The Playwright regression failed on the original code. The visit now owns the retry identity alongside the draft. All three sizes sent identical payloads across Close and reopened the single saved plan. Duplicate still produced a separate plan.

### Verification

- A delayed library read resolved after an account switch. Each account retained its own cache. A pending delete counted as an unsent write for its owner and left a newer position intact after unmount. The cases failed with a shared key or unconditional position clearing.
- A database retry after a loop deletion acknowledged the original save without reviving the loop. A later edit then won over the old request. Changing the retry identity made the test fail. All 11 routine database cases passed on local throwaway users.
- All 21 saved-routine browser cases passed at phone, tablet and desktop sizes.
- The full repository check passed with 8,635 tests and two skips.

## QA

**PASS with one minor issue.** Chromium at 390 × 844, 820 × 1180 and 1440 × 900. The 21 saved-routine cases and 15 extra cases passed. Repeated the three hidden-idle cases when capturing [viewport evidence](29-shots/).

1. **Ordering and ownership passed.** Two visits to the same click kept their own cues after reorder and across accounts and devices. A slow save locked the draft. Blank names were refused and 120-character names fit. An interrupted save retried once with the original identity. Editing a routine elsewhere blocked stale saves and deletes. All 11 database checks passed, including foreign targets, permissions and rollback on an invalid final step.
2. **Missing material passed.** After deleting a loop, Resume kept its cue and label with Play unavailable. Skip opened the following click paused. No source recorded a session before playback. The saved time and surviving loop remained after deleting the plan.
3. **Resume passed.** Set up on desktop and interrupt step two on phone offline, then reverse the device roles. Resume opened the same step paused at 5:00. A rename and reorder on the connected device invalidated that position on refresh. Deleting the plan remotely cleared the local pointer after refresh. Sign-out, Start over and End respected the account and position.

**Minor issue.** Duplicate a two-step Daily warm-up, change the first cue and save under the same name. Both plans open the intended cues by ID, but the [list](29-shots/phone-same-names.png) shows two identical names and durations. You have to inspect the contents to tell which to start or delete.

### Does it do its job?

Yes. From Songs, the plain click takes two taps, a saved plan takes four and Resume takes three. A first whole tab works with no loops or links. Without music, a click-only plan keeps the cues and order a basic metronome lacks. No time was credited for navigating plans, resuming a whole tab without playing or leaving a silenced click hidden through the shortened idle stop. The position is an invitation to return, never evidence of completion.

**Human check for Shane.** Interrupt the second of two similar steps. Is the right cue enough to pick up where you left off, or does resetting the timer lose useful context?

## Build (fixes)

The phone regression first failed on the original list. Two identically named plans with the same opening cue and different second cues gave no way to distinguish the buttons. `routineHints` in `savedRoutine.ts` finds a step whose label or instruction identifies each plan within its name group. When no single step distinguishes it, the first step and its plan's position in the group appear together. Unique names keep their existing summary.

`RoutineLibrary` shows the hint in the list and delete confirmation, and connects it to each action for screen readers. A refreshed list recalculates hints. Deletion still checks the selected ID and revision. No new asynchronous work. Pure tests cover differing cues, labels and identical copies. The browser regression deletes the second copy and verifies the first still opens at its original cues.

## QA recheck

**PASS.** On phone, tablet and desktop I saved two Daily warm-ups of equal length with different first cues. After reloading, each cue was visible beside its own plan and in the corresponding confirmation. I cancelled deletion of one, deleted the other, then opened the remaining plan. Its original cue appeared paused and no time was recorded. See [phone](29-shots/phone-distinct.png), [tablet](29-shots/tablet-distinct.png) and [desktop](29-shots/desktop-distinct.png). The minor issue is resolved. The kit check remains open.

## Readability

Extracted the saved list from the draft editor in `RoutineLibrary.tsx`. The editor still owns the confirmation and the revision selected for deletion. `writeFor` keeps the unchanged-draft retry rule together. In `savedRoutine.ts`, possible hints now travel with their plan IDs when names repeat.

The shared QA baseline and the post-refactor run each passed `npm run check` with 8,636 tests and two skips. All 24 saved-routine browser cases passed before and after across phone, tablet and desktop. No behavior change intended.

## Review

### Inventory

- `useSavedRoutines` and `routinesApi` read every page under the signed-in account, save with `save_routine` and delete by revision. The migration adds owner-scoped routines and steps.
- `routinePosition`, `AuthProvider` and `unsentWrites` handle local progress, account changes and pending writes. `useRoutine` subscribes to storage events and removes the listener on unmount.
- `MetronomePanel`, `RoutineLibrary`, `ResumeRoutine` and `RoutineDraft` manage editing, retry, confirmation and restarting. `RoutineRunner`, `useRoutine`, `RoutineRoutes` and `visit` carry playback and recovery between players. No new engine or script.

### Findings

- **State across player replacement.** `src/features/routines/useRoutine.ts:67,145` and `visit.ts:9` carried the draft steps through a song but lost the routine name, revision and write ID. Trying an edit after a lost save response could lead to a second plan. The in-memory visit now carries the editor and last write separately from saved playback. `tests/e2e/saved-routines.spec.ts:432` lost the name before the fix and checks the complete retry payload after End.
- **State kept per item.** `src/features/routines/RoutineRunner.tsx:69` left the first missing step's picker open after Skip to a second missing step. Recovery now remounts by step ID. `tests/e2e/saved-routines.spec.ts:474` failed to find the second Replace control before the fix and checks that the old picker closes.

### Verification

Both regressions failed on phone before the fixes. The saved, mixed and timed routine suites passed all 72 cases across phone, tablet and desktop. `npm run check` passed with 8,636 tests and two skips. Database tests passed 446 cases, excluding the seed test because the local stack is shared. The physical kit check from QA remains open.

## Build (fixes) for Copilot #76

- On an empty cache, the first resume read could fail without offering a retry. `ResumeRoutine` now checks for an online error before checking for a missing plan. It retains the position through a refused read. The new checklist row covers the missing first read.
- A failed save or delete after navigation lost its form callback. `useSavedRoutines` reads failures from the signed-in account's mutation cache. `RoutineLibrary` names the affected routine and offers Dismiss. A failure may mean the acknowledgement was lost, so the notice asks the drummer to check the list. The existing checklist row on failures only the sender can report applies.
- During a write the account lock remains in force. Navigation detaches the editor, and the cache carries the outcome until dismissal, retry on that plan, cache expiry or sign-out. The notice adds no persistent storage. A mounted stale draft still offers Reload routine and Save a copy.
- The phone regressions in `saved-routines.spec.ts` failed on the original build for the first resume read, late save and late delete. Recheck by refusing a read before any plans load, then retry and resume paused. Leave during either write, refuse it and return. Dismiss the notice and return again. The hook test checks another account cannot see or dismiss it and a successful retry leaves other failures visible.
- All 39 saved-routine browser cases passed on phone, tablet and desktop. `npm run check` passed with 8,637 tests and two skips.

## Review (2027-01-01 pass)

**Inventory.** As in Review above. This pass took each piece through the checklist again, with the migration and a dead or hanging connection first.

**Fixed**

- **A stale save could hang for good.** `save_routine` raised 40001. PostgREST before 16 treats that as transient and retries the transaction without end (its changelog, #3673). The local stack runs 16.5, so no test showed it, and the hosted version is not known here. It raises `PT409` now, which PostgREST answers as a 409. The client still takes 40001 as a conflict, because the shared local database holds the earlier function until this migration is applied again there.
- **A failed refresh hid Resume though the plan was on the device.** With a connection that reports online and drops requests, the alert took Resume's place. `ResumeRoutine` shows the alert only when the plan isn't cached. A refresh that hangs is bounded higher in the stack (#80).
- **A save that can never succeed said "Couldn't confirm".** When a practice, loop or song in the draft is deleted on another device, or a recording's link now points somewhere other than YouTube, the database refuses the save every time. The message now says it wasn't saved, why, and to remove that step.
- **Renaming a practice between a lost save and its retry made a false conflict** (Copilot on #76). Draft labels follow the practice's current name, and `writeFor` counted that as an edit. It now ignores the label of a step with a practice and sends the earlier write unchanged (`savedRoutine.ts`).
- `docs/release.md` has this migration's rows.

**Verification.** The two browser cases and the unit cases failed first. `PT409` was checked by running the edited function in a transaction that was rolled back. The database tests now expect `PT409`, so on a local stack migrated earlier they fail until the function is applied again. CI builds the database afresh.

**Questions for Shane**

- _A routine edited on another device loses the place in it._ Built: any edit, a fixed typo included, drops Resume for the updated list. Recommended instead: resume at the same step when that step is still in the plan, since steps keep their IDs through an edit.
- _Saved routines reach a phone only once Routines has been opened there with a connection._ Recommended: read them whenever Free practice opens, so a plan made on the laptop is on the phone before the kit.
