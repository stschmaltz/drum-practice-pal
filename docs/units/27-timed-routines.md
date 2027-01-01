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
