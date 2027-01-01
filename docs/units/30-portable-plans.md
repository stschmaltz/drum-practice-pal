# 30 Bring in a coaching plan

## Build

### Walk-through before coding

- Day one with a song, open Routines and match a chart using the existing picker. No named practice, history or loop required. A later retest can use the same key.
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
