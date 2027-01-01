# Playing a prepared month

## Before

The phone views in 28-shots/phone-draft, 29-shots/phone-library, 30-shots/phone-preview and 31-shots/phone-starter show the problem. An empty draft and maintenance controls compete with starting. Reading a long preview means scrolling past all the blocks before matching materials. The top of Free practice squeezes four different jobs together. The earlier QA measured the parts separately.

## Decision

Playing over managing. Give a prepared plan a way in from Songs, a distinct list, an outline when needed and a clear next action. Protect unfinished work. Keep the drummer in charge of sound, tempo, choosing days and deciding what to repeat.

## Build

- Songs opens the routine workspace directly. Back on the metronome, the planning choices have a row of their own in tall windows. A running click retains its Pause control while the list is open. Space and the tempo keys are inactive in the workspace. Closing it preserves the current setup and draft.
- Import shows selected time, sessions, open steps and shared matches together. Review a session on demand or jump straight to matching. Returning from transfer restores focus to the heading. From six sessions up you can search by routine or exercise. A row flags steps with unavailable materials before starting. Starting from a row or a particular step prepares it paused. It keeps any draft, even across a visit to a song.
- The position indicator shows where you are in the queue. Only eligible playback advances the clock. Next prepares a new step, Play sounds it. An unavailable source keeps its original cue, duration and title. Changing it for this pass leaves the saved plan untouched. A cached plan can still play offline.
- Repeated checks cover long instructions, a cue scrolled with the keyboard, lost matches, the paused return to a later block, and no practice credited for navigation. The phone and desktop need room for the offline banner. In that case the heading stays available to a screen reader while the selected tab identifies the page visually.
- The private review links the entire exercise row back to its practice. A separate link after the questions opens the routine list. Summary text and privacy defaults stay the same.

## Independent tests

The first linked loop retest showed the source name alone. That lost the reason for playing it. A saved block now keeps its authored label above its current source, including when a temporary replacement is used. Unsaved song picks follow live library renames.

## Whole-session QA

Chromium on a local build with throwaway accounts. Two independent cases at each of 390 × 844, 820 × 1180 and 1440 × 900. Compared the old draft, library, import, starter and month views with the [three-size screenshots](flow-shots/). Used a synthetic month of 16 distinct sessions and 80 blocks, one real fixture chart, a shared two-bar loop and a deliberately missing First listen.

- **Getting in — pass.** From Songs, Routines → a visible session → Play takes three taps to sound, down from four via Free practice. Resume also takes three, including Play. Plain Free practice → Play stays at two, even with no uploads. Opening the list leaves a running click pausable, and Space in the workspace does not change playback.
- **Preparing — pass.** Malformed JSON was rejected without blocking the next pick. The first viewport shows 16 hours selected, 19 open steps, two distinct matches and Save. One loop choice covered all 16 occurrences. Jump to materials bypasses the list on phone and tablet. The desktop shows both columns together. No need to scroll through 80 cues. The remaining three open steps kept their minutes and cue, with Replace and Skip.
- **Finding and playing — pass after fixes.** On the phone five complete session rows fit after import. The tablet fits all 16 and the desktop fits eleven with these names. More keeps destructive controls out of the way. For a specific block, Routines → outline → Start → Play takes four taps if the row is visible. Searching costs a field tap and typing but avoids browsing the month. The instruction, next exercise, timer and Play fit together on the tested click and loop. Next → Play takes two taps. A saved loop visit returned the unsaved draft and cue intact.
- **Coming back — pass.** With the list read delayed 1.1 s, the return showed session 04 and step 2 after loading. Resume reopened the right step paused. An already loaded click also played offline. The private review showed five seeded practice days and an hour split equally between click and loop. Its row reopened the named exercise. Choose a routine returned to the prepared month. The copy excluded names by default.
- **Time — pass.** At a two-second test threshold, 2.9 seconds of muted playback with the page marked hidden left the ten-minute clock untouched. Navigating and trying an unplayed loop wrote no rows. With the practice list open, a 4.5-second test substitute for the idle stop paused the sounding click and saved one session of at most five seconds.

### Issues and retest

- **Major, fixed.** Searching for “Left hand control” in session “15 · Control the rebound” returned no sessions, despite the prompt offering exercise search. Verified the matching exercise and its actual Start action at all three sizes.
- **Minor, fixed.** With an active draft, expanding a low row initially left the first Start behind the [phone tabs](flow-shots/phone-before-scroll.png). The [retested view](flow-shots/phone-outline.png) brings the outline into view. Confirmed the first Start is fully visible and starting step 2 opens it paused at all three sizes.

### Does it do its job?

The month now works as a list of playable instructions. A phone timer alone cannot bring up the chosen loop, carry an unfinished edit or remember the block. The orange clock and Play stand out, with fewer decisions in the way. The plain metronome still has substantial space above the beat on a tall tablet. A long draft still takes scrolling, and each missing source has to be chosen or skipped. Time describes eligible playback. It cannot establish whether the drummer played along or improved.

**At the kit** — try matching a week against entering it by hand, playing a mixed hour with sticks in hand, and resuming after a break. Check if the cue and clock are readable, whether restarting the step clock is acceptable, and whether the review changes what to repeat. Physical reach, audibility, other browsers and playing with another person remain unverified.

## Readability

The metronome panel now separates the playing step, the picker and the routine library. The buttons and heading live with the other controls in `MetronomeParts.tsx`. Layout choices live in `freeLayout.ts`. The score stays mounted across all three views. In `useRoutine.ts`, `activePlan` is the saved queue being played while `draft` remains the editable work. Import names distinguish the material being matched from the count of steps still open. The same durations, fast paths and recovery options apply.

To verify the boundaries, start with an unfinished draft, play a saved loop and return. Check that the draft survives and that closing the library returns focus to Routines. In a month preview change the selected sessions while matching a material and check that only relevant matches remain.

## Review

**Inventory.** Songs and Review entry links, FreePracticePage route state, MetronomePanel and its header, buttons, picker and shortcuts. RoutineLibrary and SavedRoutineList handle resume, search, outlines, drafts, conflicts and deletion. PlanTransfer and ImportPreview handle file reads, selection, matching, progress and focus. useRoutine and visit keep the draft separate from the playing queue. RoutineRunner, SongRoutine and StepPanel manage recovery, navigation, clocks, cue scrolling and focus. No schema, script, engine or API changes.

**Interleavings, gates and what is recorded.** Opening Routines during a name save unmounted the picker at `MetronomePanel.tsx:276` before its success callback could associate the playing session with the saved practice. `useRoutine.ts:109,240` and `MetronomeParts.tsx:47` now guard both the action and its button until the write settles. The regression in `FreePracticePage.test.tsx:2383` failed before the fix. It tries to open Routines during the write and checks the full sounding stretch against the winning practice ID. All 407 tests in the free practice and routine suites passed after the fix.

The review also checked editing across a saved loop, offline starts, stale revisions, import reselection, keyboard shortcuts, touch navigation, timer cleanup and focus after closing. No further findings.

## Copilot follow-up

The review on #80 found four misses. A fresh history entry can change the view at the same URL. The navigation test keeps a draft and the dial through two Free practice presses. A hidden set of controls still needs its session feedback, including recovery from a failed write and the reason for an automatic stop. A retired backing now counts as unavailable in the row and the outline. Step actions announce the exercise, routine and any distinguishing hint across expanded lists. See the updated review checklist.

The desktop offline check in CI also measured one pixel of overflow with a saved-on-device notice. Removing the extra gap between the two top rows on wider screens gives the banner more room. The zero-scroll assertion is unchanged.

The desktop backing check also found Play partly below the fold after reopening a named practice with history and notation. The heading stays available to screen readers and gives its space to the backing. On phone, wider fonts wrapped Pause and the folded strip slid over the cue. The space kept for the score now sits on its own element. The mixed run checks the strip against the full sticky bar after scrolling, including a deliberately wrapped phone layout.
