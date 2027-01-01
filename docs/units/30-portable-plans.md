# 30 Bring in a coaching plan

## Build

### Walk-through before coding

- Day one with a song, open Routines and match a chart using the existing picker. No named practice, history or loop required. A later session can use the same key.
- Without a piece, leave a labelled slot. Skip it or replace it during the run. Start a standalone click directly, in any session, without resolving the other sessions.
- Offline, preview a file or export cached routines. Save explains the connection requirement. A cancelled preview leaves the draft and library alone.

### Decisions and files

- The drummer controls each match and session order (principle 2). One match covers repeated steps, each with its own occurrence, label, instruction and duration (principle 3). A suggestion never replaces a remembered click. Real playing still owns every practice record.
- [Format and examples](../portable-plan.md), synthetic fixtures under `tests/fixtures/plans`, `portablePlan.ts` and `planImport.ts` cover both directions and local bindings. Export checks the same limits, including 512 KiB. Personal wording still needs human review. Bar hints guide matching only. Unmatched references retain labels and kinds, with independent keys on re-export.
- `RoutineLibrary`, `PlanTransfer`, `ImportPreview` and `SongStepPicker` handle transfer and explicit choices. `RoutineDraft`, `useRoutine` and `RoutineRunner` keep custom duration, cue and block names through edits. The song player uses the current source and bars alongside the cue. No schema or playback change. `AGENTS.md` records these conventions.

### Async windows and inputs

- File read checks size before reading, locks other controls and ignores completion after leaving. Only a fully parsed plan opens. Cancel discards preview choices. A pending library refresh blocks saving until conflicts can be shown. A late picker read can update its cache but cannot bind anything.
- Save selected freezes a new batch. The Unit 29 write lock covers retries and other writers. Each confirmation advances the saved prefix. A failure, navigation or offline transition stops further sends. An uncertain response stays unconfirmed. `importProgress` retains exact IDs and payloads within this tab for explicit retry. `AuthProvider` calls `importOwner` to clear another account's batch. If storage fails, stay on the page to retry. Stop importing abandons the retry and leaves saved copies in place.
- A download snapshots the checked plans synchronously. Only revocation of its temporary URL is deferred.

### Verification

- First failures were a missing mapping module and no Import control on Unit 29. Pure tests include 16 synthetic five-step sessions and a second account. `portable-plans.spec.ts` exercises both meters, malformed files, lost acknowledgement and reload, loop playback, offline transfer and account isolation. Regression testing caught an old loop label alongside refreshed bars, so the player retains the live source only.
- Manually try the hour and short example, cancel once, then match a practice and one of two similar loops. Save and open the shorter routine first. Check the cue, pause state, meter, source and bars before Play. Export offline and reopen on another account. Compare matching time with manual entry at the kit (bet 14).

## Test

### Bugs found and fixed

- Two unresolved steps in different routines can legally share an occurrence ID. Export merged their keys, letting a single later match bind two unrelated slots. Each unresolved slot now gets an independent identity. Bound recordings still share a key when the same source recurs, and changing the video on a link gives it a different key.
- The control-character check joined the halves of a broken Unicode character across a line break. The original cue would fail at the database. Preserve the separator during validation so the parser reports the routine and step before any write. Ordinary emoji and multiline cues still pass.

### Verification

Both regressions failed on the Build branch. The recording test also failed with video identity omitted. With account-change cleanup disabled, returning to the first account resurrected a partially saved batch. The new browser case proves a same-tab reload still offers a retry, switching accounts clears that offer, signing back in leaves the confirmed copy alone and no third write is sent. All 15 portable-plan browser cases passed across the three sizes.

## QA

At 390×844, 820×1180 and 1440×900, the 15 portable-plan cases passed. [Screenshots](30-shots/) cover preview, matching, save progress and export.

- **1. Pass.** Exported the hour and short practice offline and opened the file with another account. Fresh 90 BPM suggestions kept their own 6/8 and 4/4 meters. At each size, prepared a synthetic 16-session month with 80 blocks. Used the same multitrack fixture under 12 different chart IDs, four saved loops, one unmatched slot and 32 occurrences of one named practice. Verified the ordered labels in the export, no internal IDs or technique tempos, literal advice for playing alone and successful reimport preview. A separate phone context skipped ahead to Session 16, played the named retest and reached its chart and riff without looking anything up.
- **2. Pass.** Invalid JSON, unsupported version or kind, conflicting keys, 181 minutes and over 512 KiB left the database untouched. The bad step was identified. A fresh file displayed markup literally.
- **3. Pass.** Cancellation wrote nothing. A lost acknowledgement followed by reload retried only the outstanding copy. Running its matched loop yielded one session under the right loop ID. Switching accounts abandoned an interrupted batch.

**Minor issue.** Cache Songs, add another chart elsewhere, then import and immediately match a First listen item. The chooser showed only the old list even after 31 seconds. Closing and reopening the chooser then showed the new chart. Reproduced at all three sizes. See [the phone chooser](30-shots/phone-fresh-chart.png).

### Does it do its job?

Practice starts in four taps from Songs through Free practice, Routines, the prepared session and Play. A missing loop adds Skip. Without a library, a standalone click still takes two taps from Songs. Matching before playing keeps the cue, meter and actual material together across devices, which the phone metronome alone cannot do. It cannot supply missing music or judge the playing. Preview, import, export, short play below threshold and advancing without playing recorded nothing. A seven-minute click at zero volume stayed at 7:00 past a shortened save threshold and produced no row.

**Human check for Shane.** Is matching a week quicker than entering it by hand? Can you play through it without looking up a track at the kit?

## Build (fixes)

QA found that a recent cache could hide a chart added on another device. The regression test failed against a fresh cached list. Import matching now asks `useSongs` for a background refresh each time `SongStepPicker` opens. Other pickers retain their normal cache policy. While offline or during a pending song edit or play update, cached choices stay available. Cancelling leaves no binding for a later response to change. The picker and song hook suites passed all 27 tests.

## QA recheck

The minor chooser issue is resolved. With Songs already cached, a chart added on another device appeared on the first opening of the [phone](30-shots/phone-chart-recheck.png), [tablet](30-shots/tablet-chart-recheck.png) and [desktop](30-shots/desktop-chart-recheck.png) pickers. The 80-block month also matched without waiting for cache expiry and reopened on a separate phone. All nine browser rechecks passed, including the silent click at each size.

**Verdict.** PASS. No open issues.

## Readability

- Moved the export selection and download controls into `ExportPlans.tsx`. In `PlanTransfer`, `recordProgress` persists the confirmed prefix and `ImportStatus` displays it.
- Named the routine and step indices in both material matching and write preparation. Skipping a routine keeps the original indices for later matches. The preview shares its practice-kind decision between the label and picker.
- `npm run check` passed before and after with 8,670 and 8,672 tests respectively and two skips each. The new component participates in the per-file checks. All 15 portable-plan browser cases passed at phone, tablet and desktop sizes on both runs.

## Review

### Inventory

- `RoutineLibrary` mounts the account's transfer controls. `PlanTransfer` reads the file, switches views, saves through `useSavedRoutines` in order and records the confirmed prefix. `ImportStatus` offers retry or dismissal. `importProgress`, `importOwner` and `AuthProvider` manage recovery across reloads and account changes.
- `ImportPreview`, `MaterialChoice` and `PracticeChoices` own selection and matches. `SongStepPicker` and its source panel use the song, loop and recording queries. `ExportPlans` owns selection and releases its temporary download URL.
- `RoutineDraft` edits instructions and duration. `useRoutine` and `RoutineRunner` keep the block label separate from the live practice. The parser and serializer are pure. Write preparation assigns new IDs. No new database objects, scripts, playback listeners or practice writes.

### Findings

- **Interleavings, cached reads** (`SongStepPicker.tsx:92-93`, `ImportPreview.tsx:251`, `useFreePractices.ts:12`). A fresh chart list could still lead to an old list of loops or recordings. Named practice matching had the same problem. Component tests with a recent empty cache missed all three new choices before the fix. Each matcher now refreshes its own list on opening, retaining cached options and the existing write guards.
- **What is drawn** (`ImportPreview.tsx:74`, `ExportPlans.tsx:53`). The checkbox name omitted the details distinguishing copies. The import test failed at all three sizes before the fix. Both screens now use their native label text. The browser test selects between copies by cue and checks the downloaded file contains only the chosen copy. Added the repeated-name check to the review checklist and the convention to AGENTS.md.

The portable-plan tests cover whole-file refusal, account-safe retry after a lost response, explicit matching, offline export, distinct meters on reopen and zero practice from advancing unplayed steps. No unresolved findings or aged carried-forward items.

### Verification

`npm run check` passed with 8,676 tests and two skips. All 18 portable-plan browser cases passed across phone, tablet and desktop. The 446 database tests passed with `tests/db/seed.test.ts` excluded to preserve the shared stack's users.

## Build (fixes) after Copilot review

- Each Clear match button includes its material key in its accessible name. The focused preview test failed with only the generic name.
- Deleting a loop after matching reproduced the misleading retry after the first save. A foreign key rejection (23503) now retains the confirmed count and the failure kind across reload. Stop importing, reopen the file, select unsaved routines and rematch or leave the slot open. An uncertain network response still uses the same IDs for retry.
- Replace originally opened only the song picker for an unmatched exercise. Click and groove steps now share the preview's named practice picker. Selecting a practice prepares just this occurrence with its planned meter, suggestion or backing. Cancel, Skip or leaving during a practice read cannot bind a late result. No edit to the saved routine or practice record occurs on selection.

## Review before merge (2027-01-01)

- **Invented examples.** The example plan, its tests and the three preview screenshots now use wording made up for them.
- **A retest lost its baseline.** The guide told a coach to share one key between a baseline and its retest. `resolveStep` opens a matched click at the last tempo of that practice, so the retest opened at the newest one. The guide now gives the pair a key of their own, pinned in `planImport.test.ts`. No code change.
- **Ordinary cues were refused** (`portablePlan.ts`, `privateText`). "Mute the drums on YouTube. Play it twice." or a `//` repeat mark refused the whole file, and stopped a saved routine from being exported. The patterns now need an address after the dot, colon or slashes.
- **Open.** An unmatched step can be filled only for one run. The routine editor can't match it, so a chart or loop made after the import means removing the step and typing its instruction again.

### After Copilot's second review

- **Large files.** The preview draws 50 materials and then 50 more a press. A routine's steps open on request, or at once when the file has only one. The whole file is still checked before the preview and every step is saved.
- **A copy edited before its retry.** An import that saved without an answer and was then edited on another device conflicted on every retry. A new copy can only conflict with itself, so it now counts as saved, keeps the edit, and the import goes on.
- **Cancel in a step's Replace picker** hands focus back to Replace, for exercises and for songs.
