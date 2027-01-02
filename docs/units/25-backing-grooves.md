# 25 Backing grooves

## Build

### Walk-through before implementation

- Day one with a song. Its player stays the same. Open Free practice, select rock and press Play. The guide shows what to play and the synth leaves the drums to the drummer.
- Missing a tab, a named practice or a previous tempo. Just practising offers every groove at its own home tempo without setup. None still starts the click alone.
- Offline after the app has loaded. The same bundled score holds the click and band. The persisted capability and sessions support selection and recall. Qualifying sessions use the existing outbox. A device with no successful read of the new schema keeps the click available.

### Changes and decisions for Shane

- `freePractice/grooves/catalogue.ts`, `clickScore.ts`, `scripts/generate-click-score.ts`, `click.gp` and score tests put eight original forms on one timeline. Each has a kit, bass and electric piano. The first 765 bars are the old hidden meter sections. The remaining 68 cover the eight forms. One player stays alive through a switch. Regenerate with `npm run click-score`.
- `MetronomePanel`, `MetronomeParts`, `FreePracticePage`, `useClickPlayer`, `useFreePracticeShortcuts` and the player engine options expose a selector beside Play, with None by default. This keeps the slider usable in short windows. Only the selected guide is drawn. Its internal bar numbers and source tempo are hidden. Guide drums start muted on each new backing (the drummer's plan). The shared song controls include count-in, M and track levels.
- `backing.ts`, `PracticeHistory` and page tests cover matching history, tempo limits, retired keys and the current click before a detour. Both issues from Unit 23 are closed. Audible playback with the click turned down counts. Zero output stops counting. Tempo intersects the player and storage limits. Swing permits 35–240 BPM and blues 45–240. The 12/8 click measures eighths. No estimate of how well someone played is made (honest over flattering).
- `practice/` tracker, feed, sessions API, hooks, keys and tests choose the backing by total sounding time, then its winning tempo and meter, breaking ties by most recent play. Preserve the total duration and independent latest sounding click. A retired key displays fixed copy and loads click alone.
- `20261231223338_free_session_groove.sql`, generated types and `tests/db/free-sessions.test.ts` add a nullable, length-checked key. Applied only to local Supabase. Old inserts still work. The new read falls back to the previous columns only on missing-column errors and detects support again on refresh. A missing column on replay remains retryable. The releasing human should verify migration ordering against main and check the hosted migration before enabling the feature.

### Async windows and inputs

- Settings, sessions, readiness and names can arrive independently. Until a successful schema read, the selector cannot start a band. A late result may restore untouched history. A local setting change or Play claims the current setup. Aborted reads cannot update readiness.
- During player load the existing gates control edits and Play. The selected tempo and range apply before the next press. Switching during playback changes range on the same player. Switching during count-in restarts from the new first bar. M only applies with a backing. Going to None forces the click on with no count-in.
- Muting, unmuting, changing practice, switching backing or stepping tempo can occur before a save. Tracker boundaries bank only eligible time. A pending write keeps its record and id through page exit or offline replay. Its response cannot reset a touched selection.

### Verification and kit checks

The extended click run caught a race in `tests/e2e/free-practice.spec.ts`. A seek can precede the first played sample. Wait for the same played reports the timing assertion reads.

- `tests/e2e/backing-grooves.spec.ts` exercises every local groove offline on phone, tablet and desktop, checks home and boundary tempos, observed final-to-first bar transitions, uninterrupted playing status, mix and count-in controls, silence, saved BPM and reload. Browser position events do not measure acoustic gaps.
- At the kit, start with rock and funk, try all eight at low, home and high tempo, listen through the turnaround and compare the guide in and out. Check the eighth-note pulse in blues. Decide which grooves feel useful, which to drop and which styles are missing. These listening checks remain open.

## Test

### Bugs found and fixed

Selecting Drums only before the score loaded left the band playing and guide muted when the bar count arrived. The range effect applied the initial drum mute a second time. It now mutes on a change of backing and preserves a deliberate mix during load. The regression failed before the fix and also checks that changing to another groove starts with the guide muted.

### Additional coverage

- Two practices sharing the same groove keep separate tempos and session IDs during live switching. Returning to the click retrieves the second practice's own setting.
- A band playing with its click off for one minute followed by a muted hour pauses at the idle deadline and saves just the minute.
- A simulated pre-migration response disables backing even if a change event reaches the control. Named clicks still save. A subsequent refresh enables backing. A cancelled old response cannot override a newer capability read.
- In the browser, switch from a rock count-in to blues, then to the click. The count changes from four beats to twelve. Only the final click plays and counts. All nine backing cases passed across the three browser profiles.

Each new case failed against the original bug or with the relevant guard briefly removed. Playback events and database rows establish timing and attribution. The kit checks above remain open.

## QA

Tested the built app at 390×844, 820×1180 and 1440×900 with throwaway accounts and local Supabase. Nine backing tests and twelve additional browser cases passed. Screenshots are in [25-shots](25-shots/).

- **Tempo and looping passed.** All eight backings at low, home and high settings across three sizes gave 72 matching player ratios, stored rows and reopened settings. Inputs of 1 and 999 stopped at the supported limits. Every offline turnaround went from its last bar to its first during playback. At 120 BPM, the 12/8 bar took 5.99–6.00 seconds. Position reports cannot settle acoustic gaps.
- **Time and mix passed.** A sounding band with the metronome off counted. Silence during play showed the notice and earned no time. A hidden silent run reached the shortened idle stop without saving. The same test with the band sounding saved at most the five seconds allowed. Checked default drum mute, Drums only, song volume, M and switching during count-in.
- **Recall and switching passed.** A late session read left the chosen 113 BPM alone. Ten rapid changes kept playing, then None returned to the previous click. The exact 20 + 20 + 30 second tie is deterministic in grooveSessions.test.ts. The browser checks verified durations and restored each named setting. The portrait guide followed the beat across four funk bars. One of 100 samples caught the cursor just beyond the right edge during a scroll, and the next was back in view.
- **Minor, desktop Play needs a scroll.** Name a practice Grooves, play Funk in E for a qualifying session, pause, return to Songs and open Free practice. At 1440×900 the 80 px button spans y895–975 ([before](25-shots/desktop-return.png)). A browser-only trial limiting the desktop guide to 30dvh brought Play to y805–885 with 270 px left for notation. No blocker or major found.

### Does it do its job?

From Songs with no tab, recording or loop, Free practice, Backing, a style and Play take four taps. Changing the band takes two. After the desktop fix, the remembered setup takes two taps from Songs at all three sizes. The form, muted guide and adjustable click make it possible to rehearse an entrance or turnaround without preparing a chart. Saved time and tempo describe playback. Shane must listen through each turnaround at the kit, check the blues pulse and decide which styles feel right, which to drop and which are missing.

## Build (fixes)

Returning from Songs to a named backing with history left only 5 of 80 pixels of Play visible at 1440×900. The regression in `tests/e2e/backing-grooves.spec.ts` first failed at a viewport ratio of 0.0625. It now checks full visibility and that the bottom of the button receives pointer input after notation renders. `MetronomeParts.tsx` reserves space for the controls on wider screens by limiting the scrollable guide's height. Note size, the phone layout and the 176 px minimum guide height are unchanged. No new asynchronous work.

## QA recheck

**Pass.** Repeated the same Funk in E return from Songs on each device. Play now spans y795–875 on [desktop](25-shots/desktop-groove.png), y635–699 on phone and y995–1075 on tablet. Desktop retains 260 px for the scrollable guide. The full check passed with 8,515 tests and two fixture skips. The listening checks remain open.

## Readability

Moved the backing picker into `BackingChoice` and grouped its fixed catalogue once in display order. The notice for uncounted time now names its message separately from the condition for displaying it. A single helper supplies playback fields for both the session insert and the cached row. The picker keeps the same DOM, availability rules and order. The session shapes and omission rules are unchanged.

Before and after the pass, the full check passed 8,515 tests with two fixture skips and all nine backing browser checks passed at phone, tablet and desktop sizes.

## Review

**Inventory.** Reviewed the parent-relative changes to the generated score, catalogue and generator, the alphaTab mount and player hook, the live section, count-in and mix effects, shortcuts, picker, tempo and history controls, tracker and session feed, per-user schema capability, reads, insert, cache, outbox and keepalive paths, migration, grants and generated types. Reviewed the tests and the Readability extraction as part of the same diff.

- **Interleavings and round trips, MetronomePanel.tsx:170.** Play an unnamed click at 115 BPM in 3/4, select funk and either press Just practising again or give that same session a new name. Returning to None reset the click to 120 in 4/4. Both cases failed before the fix. The picker now distinguishes continuing the current session from switching practice. Both tests verify the restored setting and a single 40-second record.
- **Validated paths, catalogue.test.ts:58 and schema.test.ts:194.** The database limited backing keys to 64 characters but the catalogue test accepted longer keys. Check every key against the bound in schema.ts and test the bound against the migration. Empty or overlong new keys now fail the suite before a refused insert can lose time.

Checked mute and playback gates, tracker tie ordering, owner scope, old-schema reads, grants, paging, cleanup, 1-based range conversion and the current carried-forward lists. No items require a third carry. The shared local database passed 435 tests with the destructive seed replacement excluded. The listening checks above remain open.

The final browser run passed all 21 cases at the three sizes. Earlier runs twice observed an unexpected row on reopening offline (`offline.spec.ts`, line 291), also seen on the docs-only base. Nine diagnostic runs with network event logging passed. The cause remains unconfirmed. The offline test and its assertions are unchanged. The full check passed 8,518 tests with two fixture skips.

## Build (fixes) after Copilot

Both #72 findings reproduced in phone browser tests before the fixes. In `MetronomeParts.tsx` the visible drum guide now has a name, a tab stop and the shared focus ring. Up and down scroll the guide while focused. Tab away and the same keys adjust tempo again. Choosing None removes the tab stop and hides the guide from assistive technology.

Shortcuts now has its own 44 px keyboard button beside Backing even in narrow and short windows. With Single-letter shortcuts off, Tab from Backing and press Enter to open help for the remaining keys. Escape returns focus. No new async windows. The two regression cases in `tests/e2e/backing-grooves.spec.ts` exercise focus, actual scrolling, unchanged BPM, returned focus and the smaller layouts. Added both missing checks to section 6 of `docs/review-checklist.md`.

## Review before January

**Inventory.** `GROOVES` and the generated score, `useClickPlayer`'s range, mix and count-in effects, `MetronomePanel`'s setting and presses, `practiceIsSilent`, the tracker's groove banking, the schema-support probe and fallback reads, the queued and keepalive writes, the migration.

- **The slow blues was three times too slow** (catalogue.ts:214, checklist section 4). Its home tempo was written as 60, meaning a dotted quarter of 60, but the page's BPM is eighth-note clicks in 12/8. It opened at a dotted quarter of 20, twelve seconds a bar, and could not be taken past 40, so no step or typed tempo reached a playable blues. Home is now 180 clicks (a dotted quarter of 60), 45 to 240. `catalogue.test.ts` checks every backing's home pulse and failed at 20 first. `click.gp` is regenerated. The tempo and bar-length figures for blues in QA above are from before this.
- Offline renders through the app's soundfonts have bass and keys sounding in every bar of every form, at even levels, with the bass no lower than E1. Whether any of it feels good is still Shane's to hear.
- No other fix. Recording was traced for a click at 0 under a band (counts), everything silent (does not), a switch mid-play, a tie, an unknown key and a practice deleted elsewhere.

## Build (fixes) · backing changed during a metronome rebuild

Copilot on #72. The engine kept its restart tick through a change of range, so a backing chosen while a metronome sound change was rebuilding the MIDI restarted from the old section. In Chromium the service sent the range again straight after that restart, which moved playback to the new section before anything was heard. The engine no longer depends on that: a tick outside the range now restarts at the range's start (`alphaTabEngine.ts`, `midiReloaded`), and one inside it is kept.
