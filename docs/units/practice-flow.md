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

## Whole stack review

The planning test comes from Shane’s 2027-01-01 direction. Start with a problem he has at the kit. Change the material and the length of the session, then see whether the same feature still helps. The second cases below test flexibility. They do not establish demand from other musicians. Read the rows against the combined branch. Corrections spanning earlier units live in #80.

| PR  | Need                                                                                                  | Another way to use it                                                                                                                              | Browser coverage                                             |
| --- | ----------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------ |
| #67 | Check the date and minutes a drummer actually sees when returning after a break.                      | Use the same assertion for a cached entry on a device in another time zone.                                                                        | [Practice entries](../../tests/e2e/outside-practice.spec.ts) |
| #66 | Begin with a concrete difficulty at the kit and describe what would become easier to play or compare. | Describe how another musician could do the same job with different material. Keep a direct path for unplanned practice.                            | [Design questions](../product.md)                            |
| #68 | A whole month tests repeated materials, free tempo choices and a baseline retest.                     | A short undated session can use the same instructions without a calendar, a fixed schedule or automatic progression.                               | [Revised plan](../../tests/e2e/portable-plans.spec.ts)       |
| #71 | Return to a familiar technique at its last audible click.                                             | Use a name of your own or play without naming anything. A retest still needs the original baseline from your notes.                                | [Named practice](../../tests/e2e/named-practices.spec.ts)    |
| #72 | Keep playing through a change of feel with a band.                                                    | Pick a groove without a saved routine or a chart. Check the balance against a plain click and listen for the loop seam.                            | [Backing grooves](../../tests/e2e/backing-grooves.spec.ts)   |
| #73 | Hear the band and choose a part before looking at the drums.                                          | Try any unfamiliar multitrack chart. A drumless file keeps ordinary playback. The integrated overview explains why First listen is unavailable.    | [First listen](../../tests/e2e/first-listen.spec.ts)         |
| #74 | Move between exercises without interrupting a performance at zero.                                    | Use a three-minute pad exercise and leave the next one untimed. The integrated editor accepts 1–180 minutes as well as the one-tap choices.        | [Timed blocks](../../tests/e2e/timed-routines.spec.ts)       |
| #75 | Keep the current cue while moving from a click to a saved riff or an unfamiliar chart.                | Replace a missing loop for just this run. Check the next step and the original saved plan stay intact.                                             | [Mixed practice](../../tests/e2e/mixed-routines.spec.ts)     |
| #76 | Continue a long session from the last block after leaving the kit.                                    | Build a two-step warm-up by hand. Search inside instructions and reopen paused. Another device sees the routine with its own position.             | [Save and resume](../../tests/e2e/saved-routines.spec.ts)    |
| #77 | Match one chart or exercise once wherever it recurs.                                                  | Preview a short undated plan and save just one session. A new player can leave a match open or prepare a name in Free practice.                    | [Portable plans](../../tests/e2e/portable-plans.spec.ts)     |
| #78 | Compare several feels over the same phrase and practise the return.                                   | Use a different loop, change the order or edit the saved copy. A regular routine can use any cues and any number of steps within the editor limit. | [One riff](../../tests/e2e/riff.spec.ts)                     |
| #79 | Pick an exercise to revisit based on the work actually played.                                        | Select the 3/4 entry after playing a newer 4/4 session. The integrated link reopens the chosen setup paused. The reflection works for any period.  | [Practice review](../../tests/e2e/practice-review.spec.ts)   |
| #80 | Open a prepared month from Songs, choose a block, play, leave and return.                             | Create a short routine from scratch with no uploads, then try a plain click without a routine.                                                     | [Whole session](../../tests/e2e/practice-flow.spec.ts)       |

### Build and test

The duration shortcuts had become the only choices for a handmade session. Choose any supported whole minute value or Untimed. A three-minute exercise and an untimed follow-up now work from an empty account. The browser test failed when given four minutes instead of three. All six cases then passed at the three sizes.

Search now includes instructions. A single match inside a routine opens its outline with a Start action for each step. A known drumless chart explains the missing First listen option. Both regressions failed before the fixes. The import picker tells a player with no saved exercises where to create one. A Review row for a specific meter or backing now opens that same setup, including when a different setup was played later.

### Manual browser pass

Operated the local app with an isolated account, a fixture chart and seven undated routines, each with a three-minute warm-up, a seven-minute exercise and an untimed ending. On phone, searching for a word in the second instruction found one title but hid the reason for the match. The revised list says how many matched and reveals the cue and Start. Started at step two, played, advanced into the untimed step paused and ended back on the click. A separate handmade three-minute pad exercise opened with its own cue and the correct time.

On tablet the search hint was clipped and the metronome sat far below the practice choices. Shortened the hint and moved the controls up in tall windows. The custom duration initially occupied a row by itself on phone. Checked the revised two rows of three at phone size and one row at tablet and desktop sizes. Checked the maximum 180-minute choice, including on a narrow phone. Desktop keeps the running cue and the controls side by side. A real kit is still needed to judge reach, audibility and whether the display can be read comfortably from the stool.

### Follow-up verification

The wider checks passed all 48 cases across three sizes. The independent QA pass covered the full journey, an outline near the bottom tabs and a slow or idle session at each size. All nine passed. The private walkthrough also started each of the 80 blocks at all three sizes with fixture charts and temporary local accounts. It checked the cue, Play, timer progress and horizontal fit. Playback was sampled for each block. The walkthrough did not run for 16 hours.

Readability moved the history state check into one helper and shared the drumless-chart explanation. Final review found that automatically revealing a matching exercise could scroll the search box out of view while typing. The regression failed before the fix. A deliberate press on an outline still scrolls its first Start into view.

The screen tests use Chromium. They cannot establish the feel of playing along, the sound through a particular kit or whether the player would choose to repeat an exercise after reading Review. Those questions remain in the PR checklist.

### Second Copilot review

The second review found three more interruptions. A player failure now stays visible while browsing, including when Pause disappears. In a focused cue, Page Up and Page Down scroll the instruction without reaching the song controls. A saved routine can start or resume from the device after a two-second wait for a stalled refresh. The screen identifies the cached copy. A later revision updates the library and leaves the playing queue alone. Each issue was reproduced before its fix.

The local 70-tap simulation sometimes exceeded the Windows test timeout while synthesizing a full pointer sequence for every click. The test now sends all 70 clicks on its existing simulated clock. It retains the original tempo and time-credit assertions and timeout.

The last 18 browser cases passed at all three sizes, including a held server request through Resume, the eventual reply and Page Down and Page Up on a long instruction over a song. The tablet can now fit the expanded sound settings without scrolling. The previous check required overflow even when every field was visible. The revised test checks full visibility in that case, still requires scrolling when a field is below the visible area and checks that Play and BPM stay put. All three sizes passed.

## Review before release

Imported a full month on a laptop-sized window and played a weekday and a weekend session at 390 × 844, with one session left half way and one cover without material.

- **Major, fixed.** Starting a loop whose instruction was several lines long left up to 99 px of the notation behind the sticky band on a phone. The step joins the band a render after Play, so the scroll that began with Play was headed for a place measured without it (`useJamMode.ts`, `LoopPracticePage.tsx`). `loop-step.spec.ts` failed on the phone before the fix and passes at all three sizes.
- **Minor, fixed.** A refused check of the saved routines hid Resume, though the same cached copy could be started from the list (`RoutineLibrary.tsx`). Resume now stays beside the error, as it does when the check hangs.
- **Docs, fixed.** `docs/release.md` listed none of the three migrations. The product evidence table is in date order and its audit no longer cites a removed backlog line.

**Questions for Shane.** A saved step with no material can only be replaced for one pass. Linking it for good means adding a new step and retyping its label, minutes and instruction. Recommended next: “Match” on an unavailable step in the editor, and the same choice offered when Replace is used. A block away from the player (listening back, talking to the band) has no kind of its own. As a click, its clock moves only while the click sounds. The choices are a cue-only step with no clock, a cue-only step with a wall clock that never counts as practice, or leaving it as an untimed click. Recommended: the wall clock that records nothing.

## Judged as one product · 2027-01-01

Each feature had passed alone, and a month had been walked end to end, but nobody had opened the finished stack as a new user. Signed in with nothing saved, Songs led with “Routines: Start a session or import a plan” above the upload, Free practice put two buttons for planned work above the metronome, and Routines opened on “Import” and “Add current” with nothing to try.

- `useHasSavedRoutines` decides the Songs entry. It reads the library's own list, so a phone that has opened Songs also holds the plans for the jam space.
- `RoutineLibrary` draws the ready-made exercise before the builder for a new user and after the list for anyone with routines. Ending it returns focus to Routines, as for any other plan.
- `PlanTransfer` keeps one file input as the list arrives (keyed, moved and not made again), so a picker already open still hands over its file.
- Tests: `LibraryPage.test.tsx` (the way into a session), the last two cases of `RoutineLibrary.test.tsx`, `practice-flow.spec.ts` (a first plan from Free practice, then the entry on Songs) and `riff.spec.ts`.

Starting a saved session from Songs is still three taps. The riff exercise is one tap further than before.
