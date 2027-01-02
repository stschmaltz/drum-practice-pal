# Unit 27 — Timed routines in Free practice

## Build

Full workflow because the runner reads live tracker intervals and must cancel pending starts in the player.

### Walk-through before coding

- A day-one drummer with a song can still open it directly. On a pad, open Free practice and use the default click or add the current setup to a routine. Neither needs preparation in another part of the app.
- With no saved name, song or history, Add current captures Just practising. A click can suggest today's BPM or use the current setting at entry. A missing backing needs an explicit choice before playback.
- Offline, the unnamed click works immediately once the app is available. Cached practice names and available backings work too. Ordinary playback keeps its existing offline logging rules.

The clock and cue put the drummer's plan beside the beat. A phrase can finish after zero. Nothing infers quality or completion from minutes. The drummer's plan and calm at the kit decided against automatic changes.

### Changes and decisions

- `src/features/routines/` holds the draft, runner, hook, pure entry and timer rules and their tests. Stable IDs keep duplicate targets independent. Close and End retain the draft during this visit. Leaving the page or changing accounts clears it. There is no storage or new database access.
- `FreePracticePage`, `PracticePicker`, `MetronomePanel`, `MetronomeParts` and `backing.ts` reuse Free practice controls, clicks, backing tempos and session history. An explicit click meter survives recall. Suggestions stay in the draft. The runner shows the tempo source and keeps Play near the cue. Untimed steps have no clock to repeat.
- `sessionTracker` and `usePracticeTracker` expose eligible milliseconds and the qualifying outgoing free session. `PlayerService.stopForStep` shares Reveal's protection from late starts. Repeat changes only the clock. No extra Stats writes or changes to the 30-second rule. AGENTS.md records these boundaries.

### Async windows and inputs

- While practice edits are saving, Start waits. Entering reads history, queued and waiting sessions and the outgoing session synchronously. Late reads cannot reset the chosen tempo. A missing name offers unnamed playback. A missing backing offers Click only, another backing when available, or Skip to a following step. End always exits.
- During load, count-in or a pending engine reply, Next, Previous and End stop the previous request. Late playing events stay held until an explicit Play. A replacement step affects this run only. Unmount disposes the existing player.
- A redraw reads the tracker's clock every 250 ms while running. Pause, silence, hidden time and idle stops use the source's existing rules. Repeat resets the baseline. Changing steps or leaving cancels the redraw. Time up announces once and has no playback or persistence effects.

### Verification

- `npm run check` passed with 8,577 tests and two fixture-dependent skips. `FreePracticePage.test.tsx`, tracker and routine tests exercise 4:59, overrun, Repeat, short play, mute, rapid navigation, recall before saving, missing sources and independent cues. Browser coverage in `tests/e2e/timed-routines.spec.ts` uses real playback, offline mode and a reload. The Free practice layout and backing suites also passed alongside it across phone, tablet and desktop (28 passed, 14 device-specific skips).
- At a kit, add Doubles for five minutes and a groove for ten. Pause just before zero, resume past it, repeat, then advance and check that the groove waits for Play. Return to check the actual click BPM, end, and compare Stats to manual play with the same pauses and mute. The open human check is whether the quiet visual cue suffices with sticks in hand.

## Test

- Matched manual and routine playback on Doubles. Each run included a ten-second opening, a pause, a muted minute and time beyond five minutes. Both rows sent to Stats belonged to the same practice with 310 seconds at a working 120 BPM and a final sounding 125 BPM. Together they showed ten minutes.
- Duplicated one backing, then pressed Next during its first count-in and End during its second. All three sizes kept Play paused through both downbeats, returned focus and saved zero sessions. Temporarily bypassing the count-in stop broke this test. Dropping the practice ID on entry broke the comparison above.
- The existing tests cover idle, hidden and unproved intervals, paused time, short playback, Repeat, rapid navigation, unavailable steps, duplicate targets and cue edits.

### Bugs found and fixed

- A rename on another device refreshed the current heading but left Next and the draft pointing at the old name. Resolve each label from its practice ID while preserving the occurrence and its cue.
- If an unavailable practice came back while the drummer was deciding what to do, a click step claimed it needed a backing. Retry now prepares the original step when its target becomes available again. It waits for the drummer to press Play.

Both cases failed before the fixes. All nine timed-routine browser checks passed. The physical check of the visual end cue remains open.

## QA

Ran Chromium on 390x844, 820x1180 and 1440x900 with separate throwaway local accounts. See [draft, playback and issue screenshots](27-shots/).

1. **Timing and navigation.** Tested a five-minute Double strokes click at 125 BPM followed by ten minutes of straight rock. Pass at each project size. Pause held 0:01 for two seconds. Play continued 10 seconds beyond Time up. Only the 299-second row from Pause was saved. The resumed stretch stayed under 30 seconds. Next landed paused at 10:00. A burst of 12 Next presses across four steps with a delayed sessions read landed on the final funk groove at 96 BPM, paused. No session was saved.
2. **Draft and recall.** Pass. Without a song, link, loop or name, a blank draft allowed ordinary practice. Offline, two copies of the click kept distinct instructions when moved and removed. A long string of markup stayed literal and wrapped. The name's played 125 BPM took precedence on return while the draft still suggested 120. Reload cleared the draft.
3. **Accounting.** Pass. Each device saved 37 seconds for manual play and 37 for the matching routine with a short pause and a full muted minute. A hidden silent click left five minutes on the timer and no row. A hidden sounding click stopped at a shortened 4.5-second idle limit and saved four or five seconds. The longer overrun comparison is in Test above.

**Major issue, fixed and verified.** At 320x568 or 375x553, start a five-minute click with a long practice name and three or more lines of instructions. Duplicate it before starting so Next wraps. Go offline. The banner pushes the center of Play under the fixed navigation. A viewport-only test misses the overlap. Starting offline already scrolled the heading into place. Ordinary portrait and 844x390 landscape were clear.

### Does it do its job?

From Free practice a fresh timed click takes five taps through Routines, Add current, 5 min, Start and Play. The next prepared sound takes Next and Play. The ordinary click still takes one. The cue, tempo source and next sound make the block deliberate without needing a separate timer. Silence and skipped steps gave no credit. Playback alone says nothing about even strokes.

**Human check for Shane.** Play a warm-up with sticks in hand. Is the quiet visual cue enough to notice the end while finishing a phrase?

## Build (fixes)

- Reproduced QA's covered Play button with a long name, a wrapped next step and a multiline cue. The new browser test failed on the previous build. It checks both the full button bounds relative to the tabs and what receives a tap at the top, centre and bottom of Play before any automatic scrolling by Playwright.
- `MetronomePanel` gives `RoutineRunner` the control row. On layout or window size changes the runner measures the fixed tabs and scrolls just enough to uncover the row. The decorative beat number also intercepted the lowest edge of the button on desktop and phone. `BeatDisplay` now lets taps through. This leaves the full cue available, with no change to playback or timekeeping.
- **Async windows and inputs.** A banner arriving or the phone rotating can move the row. Each resize reads the current controls and tab boundary. Next, Previous and End disconnect the old observer and remove its window listener. The observer never changes player state or writes sessions.
- `npm run check` passed with 8,580 tests and two skips. All 12 timed routine tests and seven phone layout tests passed across the three browser projects. The phone layout suite skips the other 14 combinations.

## QA recheck

**PASS.** On the fixed build, repeated the same long name and instruction online and offline at all three project sizes plus 320x568, 375x553 and 844x390. The timer stayed visible and Play cleared the bottom tabs. An extra probe exposed the beat number intercepting taps near the bottom of Play. After the fix the button received the centre tap and taps two pixels inside its top and bottom edges at every size. See the [short phone after the fix](27-shots/phone-short-recheck.png). The shared full check passed 8,580 tests with two skips. The kit check remains open.

## Readability

- In `RoutineRunner.tsx`, `useStepHeading` keeps focus and scrolling together. `StepRecovery` separates the choices for a missing practice, a restored target and an unavailable backing.
- In `routine.ts`, each click tempo is paired with its source label where the choice is made. History still wins over a suggestion and the step keeps its meter.
- Before and after, `npm run check` passed 8,580 tests with two skips. All 12 timed routine browser checks passed across phone, tablet and desktop, including Play visibility after a connection change.

## Review

**Inventory.** FreePracticePage scopes the metronome by account. MetronomePanel, PracticePicker, BeatDisplay, TapAndPlay and the keyboard handlers share controls with the runner. RoutineDraft owns field edits and focus. useRoutine owns occurrences, entry, recovery, transitions and the repeat baseline. RoutineRunner and StepTime manage focus, scrolling, observers and the redraw interval. PlayerService holds late starts. usePracticeTracker accumulates closed intervals and previews the outgoing session through sessionTracker. No new network writes, migrations or scripts.

**Findings fixed.**

- `routine.ts:44`, checklist 5, per-item settings. Start a backing saved in the draft under Doubles after switching to Singles at 96 BPM. End and select None. Doubles took 96 instead of its own 91 BPM in 6/8. The runner now supplies the active practice ID. Only a backing for that same practice carries its current click. Tests cover crossing names and returning to the same name.
- `MetronomePanel.tsx:342`, checklist 2, control gates. When a backing became unavailable, the previous band's mixer was still live. An unresolved step now hides that mixer and removes its shortcut from help until the drummer chooses a usable source. Both defects failed their component checks before the fixes.

**Verification.** Reviewed against `origin/unit-26`. No outstanding carried items. `npm run check` passed 8,582 tests with two skips. Timed routines, backing grooves, named practices, Free practice layout and First listen passed 58 browser cases with 14 device-specific skips across all three sizes. The kit check for the quiet cue remains open.

## Build (fixes) — PR #74

Reproduced all four Copilot findings before changing the relevant code.

- `FreePracticePage` now keys the settings gate by account. Switching users clears the visit and waits for the new account's saved volume. Reconnecting the same account still keeps a running click.
- `usePracticeTracker` and `useRoutine` measure confirmed playback from Start or Repeat. At 4:59 a stalled synth used to reach zero before any further sound. Position reports now advance only the part of a confirmed interval after the reset. The session's save threshold and duration rules are unchanged.
- `RoutineDraft` keeps the click BPM on the occurrence when the checkbox is cleared. Close and End can remount the draft on a backing without losing the option to restore that suggestion.
- A prepared practice removed on another device now stops the player and clears the step's preparation. A late worker response or Space cannot continue it under Just practising. Retry, an explicit unnamed choice or navigation is required.
- QA reproduced the offline picker wrapping onto two rows with wider labels in landscape. Reduced horizontal padding on short screens. The original kept-session checks and wider-label regression passed twice.

**Async windows and inputs.** Settings can arrive after an account switch. Only the current account's query can open its player. While waiting for playback proof, Repeat sets the next interval's earliest start. A practice refetch can invalidate a running target, which stops the source before the drummer can play again. A later refetch restoring the name still requires Retry.

**Verification.** `npm run check` passed 8,587 tests with two skips. The timed routines, backing grooves and Free practice layout suites passed 34 browser tests with 14 device-specific skips.

### Offline browser teardown

One of 24 diagnostic repeats found the session on the server even though the reopened page reported offline from startup and no write was observed there. The test now unloads the app before closing the Chromium target, while offline emulation is attached. It checks the server immediately after closure as well as before closing and after reopening. All 24 reruns passed. This isolates the test from a suspected teardown race. It does not establish which Chromium event triggered it.

## Build (fixes) — PR #74, second Copilot round

Each was reproduced by a failing test first. None was already fixed higher in the stack.

- **A named step started before the sessions were read** took the suggestion and pinned it (`useRoutine.ts`). An entry that needs the history now waits with Play off and "Finding your last tempo…". It opens at the last click when the read answers. After `FRESH_READ_WAIT_MS` (`useGaveUpWaiting`, timed from the first step that asks, then over for every step), offline or on a failed read it goes by what the device has. A late answer moves nothing already prepared.
- **A clock set back during a pause** held the countdown still while the practice counted (`usePracticeTracker.ts`). Repeat's cutoff now ends with the stretch it was pressed in.
- **A practice removed on another device** is said in a region that is there from the step's start. Focus goes to the first way out only if the change took the control it was on (`RoutineRunner.tsx`).
- **Routines** is one element before and after the practice list arrives, so focus stays on it (`PracticePicker` takes a null list).
- **The status rows** come after Play in the page during a step, moved by key so the same live regions survive. Their last row grows with a refused session's card (`stepStatusRowsClass`), which ran 10 px into the mixer at 375 x 553.

**Rule for later entries.** Empty rows mean "no history" only once the first read has answered. Every entry goes through `enter()`, so a saved routine's start, Resume and the return from a song get the wait with it. What is waited for is a read with nothing cached: a cached list is used as it is.

**Async windows and inputs.** While a step waits, Next, Previous and End work, Space does nothing and the tempo keeps its room unseen so Play doesn't move. Focus stays where it is when the wait ends.
