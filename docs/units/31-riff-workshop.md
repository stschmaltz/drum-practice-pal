# 31 One riff, three feels

## Build

### Walk-through before coding

- A drummer with a song can go straight to the chart. The exercise is optional, one tap from Free practice and another for Play.
- With no songs, practices or history, jump straight to the return or stay on one feel. There is no setup, timer, required name or rating.
- Offline after the app and backing capability have loaded, the band is bundled and saved copies use the routine cache. If the backing is unavailable, choose Click only or another available groove explicitly. No automatic substitution.

### Decisions and files

- One starter in `MetronomePanel` beside Routines keeps choice with the drummer (principle 2). `PracticePicker` makes room on small screens. `riff.ts` supplies ordinary untimed steps with distinct IDs. Unit 25's eight-bar Funk in E at 96 BPM already has the same bass and harmony across passes and a closing run back to one. No new score or recording.
- `useRoutine` keeps a disposable queue separate from unfinished edits. `RoutineRunner` offers a feel picker and Repeat. Each transition stops first. Reusing a backing resets the guide mute and consecutive unnamed steps on that backing carry the current BPM, including saved copies. The regular tracker decides whether anything counted (principle 1).
- Save as routine writes a normal copy under the exercise name. Rename, edit and resume from Routines. The starter never grades the drummer or infers a live cue.

### Async windows and inputs

- The routine list can load while playing, moving between feels or ending. Only Save needs a writable library. A missing backing blocks Play, even by keyboard, until explicit recovery.
- Save uses one immutable plan and write ID per run. Pending writes lock another save and editors. Jump, Play, Repeat and End remain available, with no change to the sent plan. The result is scoped to its plan ID and account. After End see Routines for the result. On failure retry within the same run. Offline copies remain playable.
- No new playback timers. The existing step stop cancels count-in and playback before the next instruction. A late session acknowledgement cannot start a pass or set its speed.

### Verification

- `riff.test.ts` initially failed on the missing module. It checks identities and the catalogue. `FreePracticePage.test.tsx` covers recovery, draft preservation and no time for reading. `tests/e2e/riff.spec.ts` covers the band, jump, tempo, guide reset and offline reload.
- `npm run check` passed with 8,683 tests and two skips. Playwright passed all nine exercise cases across phone, tablet and desktop plus the seven phone layout tests. The first layout run exposed extra wrapping offline at 360 × 640 and scrolling at 844 × 390. Tighter padding and a shorter offline label resolved both. `AGENTS.md` documents how Repeat and tempo carry work.
- At the kit try click only, then band only, then mute both and check the uncounted line. Change BPM, unmute the guide, move to another feel and check for silence until Play. Save and edit a copy. For a live rehearsal leave the app stopped, let a guitarist stretch the phrase and signal the return. Can the drummer change feel and lift the chorus without watching the screen? This remains a human check (bet 15). Outside practice stays separate.

## Test

- Two component cases in `FreePracticePage.test.tsx` exercise a rapid Repeat, Next and Previous with a delayed playing event and a named practice already using the same backing. The pending pass stayed paused with the guide muted and recorded nothing. The named 34 seconds at 81 BPM stayed separate from the unnamed 39 seconds at 91 BPM. The tests failed with guide reset or tempo carry disabled.
- In `tests/e2e/riff.spec.ts`, hold the first save, change feels and repeat, then lose the response after the database commits. Retrying sent the identical write, left one saved copy and preserved the original click draft. The saved copy carried a tempo adjustment, muted the guide on Next and resumed paused on the same occurrence after a reload. The test failed when the pending save blocked Next.

### Bug found and fixed

Ending while the copy was still saving returned focus to the document body because the starter was disabled. `MetronomePanel` keeps the starter focusable with `aria-disabled` while its existing action guard refuses activation. The keyboard regression failed before the fix. Enter did nothing during the write, then opened a fresh exercise after it completed.

Full check passed 8,685 tests with two skips. All 15 exercise browser cases passed at the three project sizes.

## QA

**PASS.** Walked the app with new, empty accounts at 390 × 844, 820 × 1180 and 1440 × 900. All 15 riff browser cases and seven additional scenarios passed. [Screenshots](31-shots/) show entry, the out-of-order return and the short phone.

1. **Same band, manual changes. Pass.** From Rock, choose Return before playing. Repeat, then choose Disco, Rock, Funk and Return. Each showed Funk in E with the guide muted, stayed paused and retained 101 BPM. Cancelling an invalid 999 BPM edit kept 101. Changing the pass while playing stopped it until the next Play.
2. **Sound and time. Pass.** The click alone and the band alone counted as audible. With a two-second test threshold, changing cues saved nothing and 3.3 seconds on Return saved one three-second unnamed funk row at 101 BPM at every size. With the page hidden and a shortened 4.3-second idle guard, silence saved nothing and the sounding band stopped at the guard with one short row. After End and reload the ordinary click opened at 120, independent of the backing. A fresh exercise opened at 96. A saved copy resumed its selected pass paused. Offline, the cached exercise opened and the saved copy played. Holding and losing a save response left one copy after retry.
3. **Readability and choice. Pass.** Cue and Play were in view together, including at 320 × 568, 375 × 553 and 844 × 390. The player can choose any pass without typing, a rating or a completion gate.

### Does it do its job?

From Songs it takes three taps to sound the exercise, Free practice, One riff, three feels and Play. No chart, link, loop, previous practice or saved routine is needed. The ordinary click still takes two taps. The fixed phrase gives the drummer a way to hear what their part changes under the same band. The exercise makes that comparison deliberate and offers variety. Its time measures playback. Only a drummer can judge the feel and whether it is fun.

No open QA issues. **Human check for Shane.** Leave the app stopped and try a second feel over a friend's riff. Can you signal the return and lift the chorus without watching the screen?

## Readability

- Extracted the feel picker from `RoutineRunner` and shared the Repeat button. Its action still restarts a riff pass paused or resets just the clock for a timed step.
- Moved live draft labels into `withPracticeNames` in `useRoutine`. The starter stays independent of the draft, and saved blocks keep their custom labels.
- Before and after, `npm run check` passed 8,685 tests with two skips. The riff and timed routine Playwright suites passed all 27 cases across the three device sizes on both runs.

## Review

### Inventory

- `MetronomePanel` launches the exercise and receives focus after End. `PracticePicker` changes its layout. `RoutineRunner` shares Repeat and adds the feel selector and Save action, including offline, loading, failure and retry states.
- `useRoutine` owns the disposable queue, preserves the closed draft, stops the current pass, resets the guide and carries tempo between consecutive unnamed steps with the same backing. `makeRiff` builds the four ordinary steps and their identifiers. The save uses the existing user-scoped routines query and mutation.
- The browser tests hold a write, lose its response and exercise offline reload. No new engine listeners, timers, scripts or database objects.

### Finding fixed

`src/features/routines/RoutineRunner.tsx:152–167`, Focus when a control replaces itself and Input during a pending write. Enter on Save as routine dropped keyboard focus to the document when the button became disabled. Success then removed the button. The held-write test in `tests/e2e/riff.spec.ts` failed on the pending focus assertion before the fix. Save now keeps the same button, announces success and guards activation with the same conditions as its disabled state. The test checks focus during the write and after retry, then presses Enter on Routine saved and verifies that the lost response and retry account for both writes.

### Other checks

The component tests cover rapid pass changes, a late playing event and splitting named practice from the exercise. The browser tests cover direct selection, paused restarts, click and band muting, End during save, identical retry payloads, one saved copy and paused offline resume. The draft stays unchanged and reading cues earns no practice time. Reviewed the shared Repeat control, step labels, request cleanup and existing write validation. No outstanding code findings or overdue carried items. The live guitarist check remains with Shane.

Riff, timed routines and Free practice layout passed 34 browser cases with 14 device-specific skips. All 446 database cases passed outside the seed suite, excluded to preserve the shared stack.
`npm run check` passed with 8,685 tests and two skips.

### QA follow-up on the offline picker

Reproduced the CI layout failure at 844 by 390 with Verdana and 0.5 px of letter spacing. The starter grew to three lines and pushed New onto another row. Short windows now use smaller labels with at least 44 px per button and less padding around Offline. The original one-row and session notice checks passed, as did the added 1 px spacing check for alignment, touch width and unclipped labels.

## Build (fixes) after Copilot review

- PR 78 comment 5115039966. `RoutineRunner` keeps focus on Feel when that select changes the pass. Arrow keys continue choosing passes at the same BPM. Next and Previous still focus the new heading.
- PR 78 comment 5115039985. `useSessions` exposes an unknown capability separately from confirmed absence. `MetronomePanel` distinguishes a pending read. `useRoutine` prepares only the starter pass still waiting when the check finishes.
- **Async windows and inputs.** While checking, Play stays blocked. A feel change replaces the waiting pass. Click only prepares an independent click. End discards the run. A late result cannot override either action. Success opens the selected backing paused with its guide muted. A failed or negative check leaves the explicit fallback available. The existing account-scoped read handles cancellation.
- Four new cases in `FreePracticePage.test.tsx` failed before the changes and passed afterward. `riff.spec.ts` covers repeated native arrows, heading focus and a delayed first sessions request. Riff, timed routines and Free practice layout passed 40 browser cases with 14 device-specific skips.
- `npm run check` passed 8,689 tests with two skips.

## Review of the open PR (2027-01-01)

- **The chart contradicted the cue. Fixed.** Every pass draws the drums of Funk in E, which match none of the cues, Funk's included (its second kick in beat 3 is on the e, with no quiet snare). Rock said kick on 1 and 3 above a funk chart with nothing to say why. While a step runs, the line under the chart in `MetronomePanel` now reads "Chart: Funk in E’s own drums · 8 bars". `FreePracticePage.test.tsx`, "says whose drums the chart shows…", failed before it. The same drums sound when the guide is unmuted.
- Nothing in the app counts eight bars or signals a change of feel. Next stops the band. To change without stopping, stay on one pass and listen for the backing's closing run.
