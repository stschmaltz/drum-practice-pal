# Unit 28 — Bring songs and loops into routines

## Build

### Walk-through before coding

- On day one with a song, open Free practice, Routines, Add song, the song, Whole tab, Start and Play. No prior session, saved name or loop required. Opening a song independently still works.
- Without a loop, a whole tab or First listen takes the same number of taps. Without any songs, Add current still works. There is no setup checklist.
- Offline, skip an unavailable recording and play an already cached loop. Its usual write waits for reconnect. The queue itself is in memory for this visit.

The drummer's plan decides when to advance. Zero is a cue and playback continues. Honest numbers mean a pedal detour logs practice against the loop actually played while the planned step's timer waits. No queue action declares a loop finished or infers accuracy.

### Changes and decisions

- `RoutineDraft`, `SongStepPicker`, `songStep.ts` and `routine.ts` keep each occurrence's cue, minutes and ID. Song choices use owned rows and existing route helpers. A recording requires the chosen source, row ID and video ID even if another recording now occupies its slot.
- `App.tsx`, `RoutineRoutes`, `visit.ts` and `useRoutine` carry the visit across the metronome, song and loop screens. Only a random token goes into browser history. Independent navigation, account change and reload end the visit. End returns to the metronome with the draft. A replacement is for the current run and leaves the draft alone.
- `SongRoutine` wraps both song pages outside the availability gates. `SongGate`, `useSongs`, `useLoops`, `useSongLinks` and `useSongSources` check the current target at entry. The existing players own tempo, controls, pedals and Finish. Recordings never silently switch to the tab.
- `RoutineRunner` shares the timer with the two song pages through `songClock.ts`. `usePracticeTracker` keeps elapsed time per target, including short play that never qualifies for a save. Existing session rules, offline writes and recall remain in charge. No schema or new logging path. `AGENTS.md` records the ownership rules.

### Async windows and inputs

- While the list or source reads are pending, Cancel, changing songs or closing the picker removes the old choices. Whole tab needs no loop or recording read. On entry a fresh read checks online rows, respecting pending writes. Cached files and loops still work offline.
- During file, player or video startup, Retry opens a fresh occurrence. Replace offers a different explicit source. Skip, Previous or End discard the outgoing route. The next occurrence gets a new player even at the same URL. No new player inherits a pending start. Ordinary navigation discards the visit.
- During play, pause, visibility changes, buffering and count-in use existing tracker observations. Pedals or picking a different part change the logged target. Only the planned target advances its timer. Repeat resets the baseline. A timer redraw cannot advance, stop or write.
- A free practice save may outlast the transition. Entry combines qualifying departing and waiting rows with normal history by ID. A late write cannot start or retune the next player. Offline reconnect uses the usual outbox.

### Verification and limits

- `npm run check` passed with 8,607 tests passing and 2 skipped. Five mixed journeys passed on phone, tablet and desktop (15/15). The offline journey reloads after service worker readiness before building the queue so the page has a controller.
- Regression tests cover picker identity, routing, recording replacement and a loop detour. The tracker regression first counted 17 seconds instead of 7. Browser tests in `mixed-routines.spec.ts` first failed at the absent Add song button and later caught a deleted loop inside the cache freshness window.
- Manually try a named click, the same saved loop twice at different cues, Whole tab, First listen, an in-app recording and the click again. Change speed, use both loop pedals, leave one step playing past zero, and check that every destination waits for Play. Delete a target elsewhere before entry and try recovery. With the offline app controlling the page, skip an unavailable video, play cached bars and reconnect.
- Browser automation uses a controlled recording player. Real equipment, real provider availability and the value of an hour-long mixed practice remain human checks. Saved routines and resume belong to Unit 29.

## Test

- A video step accrued 11 seconds, excluding 45 seconds of buffering and another 34 seconds of tab practice. Hidden video kept counting. Hidden tab playback did not. Only the tab reached the threshold for a save. Removing the target check gave the video 45 seconds instead of 11.
- Changing accounts in place cleared the active visit, even when switching back to the first account. Its instructions and target identifiers stayed out of browser history state. Removing the account key exposed the old cue.
- A recording edited in place on a second device did not load the replacement video or play the tab. Retry found the original when restored. Removing the media ID comparison failed this trial.
- Skip during an outstanding loop check led to the requested paused tab. The late answer did not take over. Repeat reset its countdown without interrupting playback or splitting the session. This trial exposed a garbled loading message. Fixed the ellipsis for both song and loop checks.
- The full check passed 8,610 tests with two fixture skips. All 21 mixed browser cases passed across the three device sizes. Videos use the controlled player.

## Build (fixes)

QA found the tab's automatic scroll left the cue, clock and Next above the window while the drummer was reading. With a three-word cue, the browser regression first measured a visible fraction of zero on phone, tablet and desktop.

- `SongRoutine.tsx`, `songClock.ts` and `SongPage.tsx` put the same step panel in the existing measured sticky bar while the tab plays. The compact row shows up to two lines of cue. Pause returns to the full instructions. Concealed First listen and recording detours keep the ordinary panel because neither has that bar.
- `mixed-routines.spec.ts` checks the cue, timer, Next and Pause before the browser can scroll to click anything. It checks the centre of each for overlap. This journey and Repeat during playback passed at all three sizes (6/6).
- The player still owns scrolling and the tracker still owns elapsed time. Switching the presentation doesn't enqueue an action. Repeat updates the baseline, and Next still stops playback and opens the next step paused.

## QA

**PASS after one fix.** Chromium at 390 x 844, 820 x 1180 and 1440 x 900. The 21 mixed browser cases and 21 additional QA cases passed. Screenshots are in [28-shots](28-shots/). The long trial ran against a persistent local preview after an earlier preview stopped mid-trial. Finish was tested via the full-speed prompt on the loop player.

- **Selection and identity passed.** The picker handled an empty library, a punctuation search with no results, and a tab without saved loops or links. Repeated Intro steps kept distinct cues. A deleted loop offered recovery. A changed video stayed unavailable until the original was restored. Late responses never started another source.
- **Controls and routing passed.** A named click returned at 125 BPM after a 70% loop changed to 75%, a whole tab at 100% and First listen. PageDown and PageUp changed loops and paused the planned timer only while away. The full-speed prompt finished only the chosen loop. Double Next on a playing loop advanced one step. Previous and End left playback paused. Independent navigation cleared the visit.
- **Clock and time passed.** At each size a standalone loop and its timed counterpart each logged 33 seconds at 70% under the same loop ID. Resuming through the five-minute cue kept playback running. No row appeared at zero. Next banked the remainder, leaving 336 to 337 seconds total including the standalone trial. Stats showed five minutes for both the song and total, with no extra free or whole-song rows. Hiding a tab stopped the clock, leaving only four seconds saved. Skipping an offline recording let the cached loop play and reconnect saved it once.
- **Major, fixed and rechecked.** Start a timed Whole tab step and press Play. The automatic scroll moved the timer 292, 386 and 506 pixels above the phone, tablet and desktop screens respectively. Compare each `tab-running` image with `tab-verified`. The updated sticky bar keeps the countdown, instruction, Next and Pause visible during play. Concealed First listen retained the clock, as did playback after Reveal.

### Does it do its job?

Seven taps from Songs start a new saved-loop sequence. A whole tab without loops takes the same seven. With no library, five start the current click. Next and Play take two taps during the run. The queue makes a mixed sitting deliberate by preparing the exact bars, tempo and instructions together. A phone timer alone leaves the drummer to find each part again. Recorded playback matched the actual target and tells us nothing about how well the part was played.

**Human check for Shane.** Try a mixed hour at the kit. Can you reach the next part without searching or interrupting a good take? Try physical pedals and a real recording provider. QA used keyboard pedal inputs and a controlled player.

## Readability

- The song, loop and recording gates share the same initial verification check. The timer and recording selector read the planned song from the same hook. Recording identity still requires both the link and video to match.
- Named the pending free-session collection so entry into a step makes the handoff between players easier to follow. The order of pending rows and the timer baseline are unchanged.
- Before and after this pass, the full check passed 8,610 tests with two fixture skips and 21 mixed-routine browser cases at three sizes.

## Review

**Inventory.** Reviewed the diff against `origin/unit-27`. `RoutineDraft` and `SongStepPicker` own focus, search and target selection. `RoutineRoutes`, the account boundary, visit context and `useRoutine` own route changes, draft recovery and pending free sessions. `SongRoutine`, `RoutineRunner`, `useSongClock` and `usePracticeTracker` attach the active player, display the clock and account for each target. `SongGate`, both player pages, `useSongSources` and the song, link and loop queries handle late reads, playback gates, pedal detours and source selection. No new mutation, migration, script or engine listener.

- **Interleavings, fixed.** At `visit.ts:23`, accepting a cached target offline still let the first reconnect read remove its running player. Held the loop read after reconnect and saw Pause disappear. The shared entry check now closes once per occurrence and stays closed during later reads. The test verifies the clock advances during the held read and that End saves one session.
- **Round trips and visible state, fixed.** At `SongRoutine.tsx:58`, changing Intro, bars 1 to 2, on another device left the old range in the step heading above a player ready at Pickup, bars 2 to 4. The picker and attached player now derive the label from current song and loop rows. The cue and draft remain unchanged and missing sources still have a fallback label. The new browser case failed on the old heading.

**Other checks.** Inspected replacement, pending reads, account changes, repeated targets, clock ownership, shortcut detours, URL state and cleanup. Existing list hooks handle paging. The new test writes use scoped throwaway users and check errors. No overdue Carried forward items.

**Verification.** The full check passed 8,610 tests with two fixture skips. Database tests passed 435 cases, excluding seed replacement on the shared stack. The three-size browser run passed 54 mixed, timed and First listen cases after the reconnect fix. All 27 mixed cases passed after adding the label regression and fix.

## Build (fixes) after Copilot review on #75

- **Countdown on failure (5114357532).** The regression showed 5:00 after a minute of play and a failure. `SongRoutine` snapshots eligible milliseconds at detachment. Retry takes the elapsed time into the fresh player through `RoutineVisit`. The regression expects 4:00 while detached, 3:50 after ten more seconds, then 4:55 five seconds after Repeat.
- **Tab position (5114357543).** Pause moved the score by 54 px on phone and 82 px on tablet and desktop. `SongPage` includes the routine strip in the layout key when it moves. The test disables browser anchoring and allows one pixel after settling.
- **Unnamed click (5114357553).** A return to 125 BPM opened at 120 before the outbox arrived. `MetronomePanel` now combines carried rows with queued sessions before first recall. `useRoutine` still passes departing rows forward. An explicit 95 BPM suggestion and chosen meter survive.
- **Loop startup (5114357573).** A held soundfont left a parsed loop with disabled Play and no Retry. `LoopPracticePage` shares the playback gate. The test retries during the delay and then releases it.
- **Loop controls (5114357591).** The cue was completely above an 844 by 390 window. The measured sticky loop band now takes the same step panel during play. Its layout key includes the move. The browser test checks the cue, timer, Next, Pause and score.
- **Recording startup (5114357607).** With the API held after frame creation, Retry was missing at all three sizes. `SongPage` requires ready status. The regression skips during loading, releases the API and checks that the destination stays paused.

All six regressions failed before their fixes. The full check passed 8,613 tests with two fixture skips. All 36 mixed and loop browser cases and 12 timed routine cases passed across phone, tablet and desktop. Recording cases use a controlled player. Added the handoff, partial startup and layout checks to `docs/review-checklist.md`.

## Review of the open PR (2027-01-01)

Three defects, each shown by a failing test first.

- **A hung connection held every step back.** With the song and loop cached and the reads never answering, a step stayed on "Checking song…" for good, and a cached recording was called unavailable after two seconds. Off a routine the same loop opens in two seconds. `useCheckingStepTarget` (`visit.ts`) now goes by what the device holds after `FRESH_READ_WAIT_MS`, and `useSongSources` says "unavailable" only once the check is over. With nothing cached it still waits. The song and then its loops are checked in turn, so a loop step can take about five seconds on such a connection.
- **The step covered the notation on a loop's practice screen.** At Play the score is scrolled on screen, then the step joins the sticky band a render later. On a 390 x 664 phone 85 px of the 202 px score was behind the band, and 147 px on an 820 x 664 tablet. `LoopPracticePage` passes `scoreCovered` until the step has moved, and `useJamMode` ends the first scroll before bringing the score on again.
- **"Open normal tab" from a First listen step ended the routine** without a word. It is the same step's tab, so the link carries the visit.

Copilot's second pass found three more, each fixed with a failing test first.

- **First listen in a phone on its side.** Play was 495 px down a 390 px window and scrolling to it lost the clock. In a short window the transport now sticks at the window's foot (`FirstListenControls`), so nothing scrolls. The notation stays hidden until Reveal.
- **Focus lost at Space.** The step is drawn above the player or in its sticky bar, so Play and Pause made new buttons and dropped focus from Repeat or Next. `useFocusKeptInStep` (`SongRoutine.tsx`) hands it to the same control in the new place.
- **"Open normal tab" after some playing started the countdown again.** The new screen has a new tracker, counting from nothing. `useStepClock` sees a total smaller than the last and moves its baseline. Only the countdown carries over. Each screen's tracker still logs its own time once.
