# Several files at once

Shane, 2026-12-31: "I want you to go and collect every guitar pro file… attach these songs to my profile". Scope and acceptance: `docs/plan.md`, "After 23: several files at once". Branch `multi-upload`. Size: Standard (no migration, nothing newly recorded).

## Build

**Summary**

- `uploadRun.ts` (pure): a run of files and every rule about it. `uploadRunStore.ts`: the run per user, in memory, outside the page. `driveUploadRun.ts`: the loop, one file at a time over the unchanged `uploadSong`. `useUploadRun.ts`: the page's handle on both. `UploadRunReport.tsx`: the progress and the report.
- `useUploadSong` became `useUploadSongs`: one mutation for a whole run. One file goes through the same run and is drawn as before.

**Walk-through** (`docs/product.md`)

- Day one, one tab: nothing new but "Several at once is fine" in the drop box.
- A playlist of 68: export them, select all, one press. The report then says what went in and names what didn't.
- A mixed folder: the files that are no tab each say so and stop nothing.
- Offline: the upload is off, as before. The connection dropping mid-run leaves a report with "Try again", which comes on with the connection.

**Decisions**

1. Leaving Songs carries on, as it does for one file. Stopping would leave most of a playlist out with nobody told; so would carrying on with the state in the page. A report with files not added stays until Dismiss; one where all went in goes with the page.
2. One mutation a run, not one a file: between two files nothing would be pending, and Sign out would come on for a moment. It also gives one list read at the end; each song is put in the cache as it lands.
3. `FAILURES_IN_A_ROW` is 3. A file refused on the device neither counts nor resets it.
4. A folder is refused, not read.
5. The run stops on a sign-out (`stillCurrent`): the next file would go as nobody, or under whoever signed in since. Its report waits for that user on the same page.

**Async windows and inputs**

- A file under way: Cancel (aborts it before its insert, else it lands; none of the rest start), a second pick or drop (refused, asked of the store at the press), offline (this file ends as it ends, the rest are not tried), Sign out (off), leaving and coming back (the same run), "Sign out anyway" or another tab's sign-out (this file fails or lands, the rest are not tried).
- A read of the list already on its way as a song lands: cancelled, or it would take the song off again until the run's end.
- The report: offline (Try again off, and refuses), a new pick (replaces the report).

**Checked**

- `npm run check`; `library.spec.ts` and `release-fixes.spec.ts` at the three sizes against the local stack. Eleven rules were each taken out in turn and a test failed for each.
- 67 files in one go in a browser, phone and desktop profiles (fixtures with a few bytes added, so each was its own song): 67 rows, 67 files, one list read, about 6 seconds against the local stack. A throwaway spec, not kept.
- Not run: a real phone's picker, Safari, a phone locked mid-run (Open human checks, row 04), real exports, and the hosted project's speed.

**Known gaps**

- "Reload to update" pressed mid-run reloads the page and the run with it, like closing the app.
- Picking new files while a report still lists files not added replaces that report.
- After three failures in a row "Try again" starts from the first of them, so a file that fails every time for a reason of the server's is tried again each time.

**Verify by hand:** select every file in `tests/fixtures/gp/` with a text file renamed `.gp`, and drop them on Songs; again, with DevTools set to Offline half-way.
