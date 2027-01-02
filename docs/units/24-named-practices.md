# Unit 24 Named practices

## Build

### Walk-through

- Day one with a song, Songs and the chart still open directly. Free practice also opens with a usable unnamed click. A suggestion takes New and one press.
- Without a song, lesson or previous session, a drummer can start at the current tempo, name the exercise after starting or keep playing unnamed. No required setup.
- Offline, the device can select cached names and recall queued sessions. Creation, rename and deletion wait for a connection. Without a cached list the click still plays.

### What changed

- The additive migration, generated types, seed scripts and database tests add owner-only names, nullable session references, ending click settings and recency by latest start. Older clients can omit every new column. The other seed account exercises two names and a 100 BPM session ending at 104.
- Free practice's picker, history and data hooks share the session list with Stats. The tracker banks only sounding time. A named session keeps its most-played pair for history and its last sounding pair for the next start. A later dial adjustment has no effect on recall. No control raises the tempo by itself.
- Stats groups named time separately and plots daily working BPM without judging direction. It shows six recently practised names first. Sessions with no current name still count. The sign-out check includes practice edits.

### Decisions for Shane

- A tie within a session goes to the last played setting as before. A tie between daily BPM totals goes to the slower BPM, like loop history. A day's row in History also says where that day's last session ended when it isn't that BPM (added 2027-01-01, so an old baseline can be found again). Stats keeps the most-played BPM alone. Recency uses session start, including after replay.
- Naming with New while the unnamed click sounds carries the open session. Choosing an existing name directly switches targets. A practice with no history keeps the current controls.
- Keep editing online. The click works during a save. Long lists, forms and expanded history may scroll. The beat number and spacing leave room for the row on smaller screens.

### Async windows and inputs

- While reading names, sessions or the outbox, changing the tempo or meter or pressing Play pins both the setting and current choice. Choosing a name takes its setting in the same render. Unavailable schema falls back to the original session columns and unnamed click. Permission and network failures remain errors.
- During a write, lock the form and practice choices. Retry creation with the same ID. A unique conflict resolves the owner's matching name before assigning any time. Confirm deletion inline. Remove its session references from cache on success and refresh the list.
- Offline replay and keepalive use the same session ID. If the practice was deleted remotely, retry the same row unnamed. A late copy cannot count twice. History merges pending named rows by ID while Stats reports database rows.

### Verify

Run the scoped database tests for free practices and free sessions on a local stack with the migration. Run the named practice, design and Free practice layout specs on all projects. Automated checks cover the 8 minutes at 100, 1 minute at 130 and paused 140 case, a remote deletion while offline and a second signed-in device.

Human check for Shane remains open. Try two weeks of warm-ups. Check the order, suggestions, ease of returning to the last audible click and distinction between it and the working BPM. The app cannot hear whether the strokes were even.

## Test

Build covered creation, duplicate names, recall, switching and deletion. Six additional tests cover a delayed name conflict while the click runs, leaving and reopening during a save, a late list arriving after Play, the silent part of a switch through the idle guard, old-schema read and write through recovery, and replay after another device deletes a name. Each failed with the relevant guard removed or against the original defect.

### Bugs found and fixed

- Returning during a pending save exposed New again. The picker now checks this user's pending practice writes across visits. Playback remains usable.
- A remote deletion during replay saved the time under Free practice but left the old list marked fresh. Both ordinary and keepalive sends now refresh the list using the original practice reference and cache the session without that reference.

The named-practice Playwright flow passed on phone, tablet and desktop. Schema fallback in the page test uses simulated PostgREST errors. The database checks in Build used local Supabase.

## QA

**FAIL. One major issue.** At 390 x 844, create just two practices named "Double strokes across snare and rack tom with accents on 1" and the same ending in "on 2". Both controls show the same two truncated lines. All is absent because the list fits by count. The pressed button has no visible distinguishing text. A tap while playing can route the next stretch to the wrong practice without any visible way to check which one was picked. On a phone offline, Rename is unavailable too. See [the two identical labels](24-shots/phone-similar-names.png). Give touch users a way to inspect the complete names before selecting and verify the active one before Play.

### Acceptance

Twelve local Playwright scenarios passed across 390 x 844, 820 x 1180 and 1440 x 900 with real Supabase accounts scoped to each test. See [Free practice and Stats at each size](24-shots/). The visual inspection above failed despite the controls having distinct accessible names.

- **Create and choose.** Pass for typed names, suggestions, case-insensitive duplicates, blank refusal, delayed creation and visibility on a second device. Fail for similar long names. With 30 names, All showed all 30, including the full 60-character label.
- **Recall.** Pass. A nine-minute fixture at 100 ending at 130 showed 100 in history and 130 on the dial. Short real play at 100 then 130 followed by a paused 140 reopened at 130 on another device. Offline 101 then 131 followed by a paused 141 recalled 131. Uploading an older 110 after a newer 120 and discarding a brief 145 still reopened at 120. The exact eight-minute and one-minute split uses the automated tracker test.
- **Attribution and deletion.** Pass by ID. Naming during playback retained the preceding time. A live switch banked two distinct rows at 130 and 85. Removing the practice on another device preserved both the saved session and the pending offline one as unnamed.
- **History and Stats.** Pass. Eleven distinct days expanded beyond ten. Daily history and the first and latest working BPM matched the rows. Eight practices expanded beyond six. Deleted names left only Free practice time.
- **Unnamed click.** Pass. It played directly without any music, loops or links. With the idle limit shortened, a silent hidden click saved nothing. A sounding hidden click stopped and counted only up to the limit.

### Does it do its job?

From Songs, two taps start an unnamed or remembered click, three select a visible alternative and start it, and four start a new suggestion. The name makes a warm-up deliberate and the last audible click saves a setup step over a basic metronome. Working tempo describes the time spent. Only the drummer can judge the strokes. The ambiguous names above undermine deliberate choice.

**Human check for Shane.** Over two weeks of warm-ups, check the order and suggestions, whether the next start picks up where you finished and whether the working tempo is easy to distinguish.

## Build (fixes)

QA round 1 found that two similar names could both be cut off before the distinguishing word. The picker now measures rendered labels. All opens the full names whenever a label is clipped, even with only two practices. A clipped active name also appears in full below the row. Both work offline. Picking a practice still takes one tap and uses the same tracker path.

The new Playwright case in `tests/e2e/named-practices.spec.ts` failed on the QA build because All was missing. At 390 x 844 it checks both names for visible overflow before choosing, the full active name after choosing and the position of Play. Both named-practice cases passed in the three browser profiles.

## QA after fixes

**PASS.** Rechecked the two similar names offline in fresh Chromium contexts at 390 x 844, 820 x 1180 and 1440 x 900. Each size used its own viewport throughout. All showed the complete choices before selection. After choosing each in turn, the full active name was readable, Play remained in view and there was no horizontal overflow. See the [phone](24-shots/phone-verified.png), [tablet](24-shots/tablet-verified.png) and [desktop](24-shots/desktop-verified.png). The major issue is closed. The two-week human check is still open.

## Readability

Grouped the row width and label clipping checks in `usePracticeRow`. The picker now keeps the delete action beside the other edits, and rename reuses the name lookup while ignoring the current practice. Click recall selects a complete ending or the whole working setting without type assertions. Layout, focus, attribution and tempo rules are unchanged.

## Review

**Inventory.** The picker owns the edit panels, label observers and selection actions. The metronome owns the pinned choice and click. History and Stats own expansion. Queries hold names and session lists. Mutations create, rename and delete practices, with sign-out guards. The outbox subscription, tracker feed, sounding proofs, ordinary send, keepalive and replay carry attribution. The migration adds owner-scoped names, a composite reference, ending settings and a recency trigger. The seed scripts insert the other user's practice examples.

**Findings fixed.** Each new regression failed before the fix.

- Interleavings and recording, `sessionTracker.ts:490`. Naming a playing click during a muted gap split the sitting. Twenty seconds before and 25 after the gap could both disappear below the threshold. Carry the open target through naming and leave the silent time uncounted.
- Interleavings and chronology, `useFreePractices.ts:26` and `MetronomePanel.tsx:70`. An unnamed offline visit after a named one reopened on the older name and tempo. Include unnamed outbox entries when resolving the latest practice and setting. Stats continues to count server rows.
- Pending writes, `useFreePractices.ts:46` and `PracticePicker.tsx:287`. Returning while an edit was pending locked the picker but lost its failure notice. The picker now reads both the pending and failed states from the user's mutation cache and offers Dismiss after navigation.

The two remaining items from Unit 23 belong to Unit 25's backing tempo bounds and audible-band gate. No older item needs carrying further. The kit checks remain open.

**Verification.** The full check passed with 8,471 tests and two skips. Local database tests passed 434 checks, excluding the seed replacement on the shared stack. Playwright passed 127 cases and skipped 20 across Free practice, layout, named practices, offline and Stats. The same seed precondition failed at all three sizes before page sign-in (`stats.spec.ts:699`). The shared demo account has no Unit 23 free sessions. Leave it intact and verify that test on CI's freshly seeded database. All six named-practice cases passed again on the final picker build.

## Build (fixes after Copilot on #71)

The unnamed click now takes its working BPM and meter from the session that won the selection tie. New and Rename focus the form on touch and the text field with a fine pointer. New stays focusable while locked and guards activation, so a delayed save or offline cancellation can return focus to it. No new async window.

The regressions reproduced before the fixes. Tests cover tied sessions in either order, both pointer types and presses during the lock. All six named-practice browser cases passed on phone, tablet and desktop. The checklist now covers ties across related values and opening forms on touch. Its existing focus check covers disabled return targets.

## Review after the stack was built (2027-01-01)

**Fixed.** Each test failed without its fix.

- Nothing moves, `PracticeHistory.tsx`. The first session of a new name put "Last time" between the tempo and Play as Pause was pressed: the −5 and +5 steps rose 52 px on a phone, and on a laptop Play dropped 19 px too, just as the hand went to them. The line's room is now there from the moment a name is chosen (`named-practices.spec.ts`, "the first Pause of a new name…").
- `PracticePicker.tsx`, `usePracticeRow`. A name drawn whole on two lines reported 36 px in a 35 px box, was taken as cut off, and was written out again under the row, which also brought "All" when nothing was hidden. A few pixels of rounding no longer count as clipping.
- Round trips and lost answers, `freePracticesApi.ts`. A name saved with its answer lost, then corrected and saved again, met its own id and failed on every press. The row now takes the corrected name.
- Ignored errors, `PracticePicker.tsx`. A refused, signed-out or dropped edit all read "Try again". It now says which, through `failureCopy`.

**Left open.** With a name chosen, a 390 x 664 browser window and a 1440 x 900 laptop scroll by some lines, with Play and the BPM in the window first. Naming works on a click that is playing: after Pause the minutes are already logged without a name.

**Added: where a day ended.** An edge found by stepping up and dropping back can be the shorter part of its day, so its row showed another BPM and the settled one was nowhere. `dayEndings` (`freePractices.ts`) gives each day's last session's last sounding click when it differs from the day's working BPM or from the meter most of the day was in. It reads only the stored ending, and says nothing when that session has none. Once a session can hold a backing (Unit 25), a last session played to one must be left out here as "Last time" leaves it out.
