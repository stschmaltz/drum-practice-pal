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

- A file under way: Cancel (aborts it before its insert, else it lands; none of the rest start), a second pick or drop (joins the end of the run since "Build (fixes)"; it was refused), offline (this file ends as it ends, the rest are not tried), Sign out (off), leaving and coming back (the same run), "Sign out anyway" or another tab's sign-out (this file fails or lands, the rest are not tried).
- A read of the list already on its way as a song lands: cancelled, or it would take the song off again until the run's end.
- The report: offline (Try again off, and refuses), a new pick (carries it on while files not added are listed, since Review; it replaced it).

**Checked**

- `npm run check`; `library.spec.ts` and `release-fixes.spec.ts` at the three sizes against the local stack. Eleven rules were each taken out in turn and a test failed for each.
- 67 files in one go in a browser, phone and desktop profiles (fixtures with a few bytes added, so each was its own song): 67 rows, 67 files, one list read, about 6 seconds against the local stack. A throwaway spec, not kept.
- Not run: a real phone's picker, Safari, a phone locked mid-run (Open human checks, row 04), real exports, and the hosted project's speed.

**Known gaps**

- "Reload to update" pressed mid-run reloads the page and the run with it, like closing the app.
- After three failures in a row "Try again" starts from the first of them, so a file that fails every time for a reason of the server's is tried again each time.

**Verify by hand:** select every file in `tests/fixtures/gp/` with a text file renamed `.gp`, and drop them on Songs; again, with DevTools set to Offline half-way.

## QA

**Verdict: FAIL**, for issue 1. Everything else about a run of 65 held.

**Ran** (Chromium only, local stack, phone / tablet / desktop): 65 made-up files of a real export's size (80 bars and up, three tracks, 25 to 50 KB) in one pick; 16 odd files in one pick; a real drop through the browser's own drag (files and a folder), and a second drop mid-run; search, sort, edit and delete mid-run; a song opened and played mid-run (phone at a quarter of the speed); two tabs with the same 20 files; the session ended by the server mid-run, then the code on the same page; a token refused once; 25 KB/s up with 400 ms of delay; a hung upload; a reload mid-run; keyboard only; 320 px at 125%. The specs were throwaway. `library.spec.ts` and `release-fixes.spec.ts` pass at the three sizes, and `npm run check`.

**Acceptance**

- Every fixture, a copy and junk leave one song and one file each, one report: pass (65 of 65 in 8 to 9 s; 6 of 16 odd files in, the other 10 each named with why)
- Cancel keeps what is in, no stray file: pass; see 5 for an upload that hangs
- Offline tries nothing more, "Try again" finishes: pass (Build's tests; not walked again)
- Sign out waits, one list read: pass

**Issues**

1. **Major. A second batch dropped while one is going up vanishes without a word.** Songs, drop 10 files, and while it says "Uploading 3 of 10" drop 20 more on the list. Nothing outlines, nothing is said then or after; the report reads "10 added", and the 20 are nowhere. The page still invites the drop ("or drop Guitar Pro files anywhere here") all through the run. Someone exporting 65 songs in batches can do this and believe they are all in. Queue them onto the run, or say in the report that they were not uploaded. (`desktop-w3-second-batch-over.png`, `desktop-w4-second-batch-gone.png`)
2. **Minor. Three files in a row that can't be read on the device stop the rest for good.** Pick 8, then move or delete three neighbours in the folder before their turn (a phone's cloud files that won't come down should do the same; not tried): "3 couldn't be added, 4 not uploaded", each with "Something went wrong. Try again.", and "Try again" starts on the same three and stops there again, so the four good ones never go. The plan's rule is about files the server didn't take. A failed read should count as the file's own, with copy of its own. (`desktop-n1-moved.png`)
3. **Minor. The same song exported twice goes in twice, and the report says only "2 added".** Two exports whose bytes differ ("Song.gp" and "Song (1).gp") give two rows that look the same. Not known whether two Songsterr exports of one tab are byte for byte the same.
4. **Minor. Rows move under the pointer while songs land.** Each new song goes in above every song never practised, 83 px a time, at the top of the page and 300 px down it, so a tap aimed at a row's "More" can hit another's. A Delete still names its song before anything goes.
5. **Minor. Cancel on an upload that hangs says "Stopping…" for as long as the request lasts** (over 8 s seen with a held request; it has no limit of its own), with Upload and Sign out off and only a reload as the way out. The same for one file before this change.
6. **Minor, older than this. A first list read that answers after the run leaves "5 added" over "No songs yet."** until the list is next read. Needs a read slower than the whole run. (`phone-q1-late-read.png`)
7. **Minor, older than this. On a phone the last song's Delete can't be tapped** once the list is longer than the window: its menu opens behind the tab bar and the page scrolls no further. Edit shows as a sliver. Another sort order, or a search, brings it out. (`phone-d2-last-menu-scrolled.png`)
8. **Minor. A .zip of tabs is called a damaged Guitar Pro file** ("try exporting it again"), since a .gp is a zip. "Unzip it and pick the files inside" would help more.
9. **Cosmetic, fixed.** "or drop a Guitar Pro file anywhere here, or many." is now "or drop Guitar Pro files anywhere here."

**Held:** rename and delete mid-run stay as made at the end; two tabs gave 20 songs and 20 files between them, each tab's report right; playback never left "playing" while 10 to 13 songs landed; after a forced sign-out the report was there on signing in with the code, and "Try again" gave 20 added (a link from the email loads the page again, so the run is lost, and picking them all again is safe); the longest block of the page was 142 ms; nothing wider than the page at 320 px and 125%.

**Does it do its job.** Practice starts: yes. One pick, where it was 65 rounds: 8 to 9 s for all of them on the local stack, about 4 s a file at 25 KB/s up; the hosted project wasn't measured. It records no practice, and its counts matched the database in every run except what 1 leaves out. It can't say whether a tab is good, and doesn't claim to.

**Asked of Shane:** with some 70 songs the list has "Recently practised" and "Recently added" and no A to Z, and a folder picked in order comes out reversed; search is the only quick way to a song. Recommendation: a "Title" order, as a small change of its own.

**Human check:** row 04 of Open human checks (a real phone's picker with many files, the phone locked mid-run), and the first real batch on the live app.

## Build (fixes)

**Fixed** (each with its failing test first)

- **1.** Files picked or dropped while a run goes join its end: `joinRun` (`uploadRun.ts`), asked for by `addUploads` (`uploadRunStore.ts`), which replaced `startUploadRun`. The driver already asks for the next queued file each time, so nothing else drives them: one mutation, one report, one "Try again", and Sign out waits for them too. The picker and the outline are off only offline. A single file under way becomes a run of several when more come. The new total is announced once.
  - A run that is stopping lists them as not uploaded with its own reason, and the card says at once how many won't be uploaded.
  - A drop with no connection is listed too, in the report already there if it has files left to act on. Before, it was ignored under the offline note.
  - A sign-in that ran out and three failures in a row end the run at once, so files after either are a new run, which says its own ending.
- **2.** A file the device can't read is a refusal of that file (`readFromDevice` in `songsApi.ts`), with copy of its own. It isn't counted towards three in a row, and isn't in "Try again": the copy says to pick it again.
- **8.** A .zip says "That's a .zip. Unzip it and pick the files inside." It is told by name and signature, and only once it has failed to be read as a tab (or is over 20 MB, by its first four bytes), so a real .gp that something saved as .zip still goes in. A zip of two fixtures through the real alphaTab is refused (`parseScore.test.ts`).
- **7.** `OverflowMenu` takes `aboveTabBar`: a scroll margin, and an empty box under the open menu that makes the page long enough to scroll it clear. Only the Songs list passes it; the loop sheet has no tab bar under it. On a song's overview the last of 14 loops was already reachable.
- **4.** Not fixed, Accepted MU.2 with the measurements. **3, 5, 6:** Accepted MU.1, MU.3, MU.4.
- "Not uploaded: the connection went first." is now "there was no connection.", which is true of a drop made offline as well.
- Tests that said a pick or drop is refused during an upload now say it joins; the last song deleted during an upload hands focus to the picker, which is on.

**Async windows and inputs**

- A join while the current file is past its insert (Cancel comes back on: there is something to cancel), as the run ends (the store is asked at the drop: it joins, or starts a run), while a Cancel waits, offline during and after a run, with the page left and come back to, and in a "Try again".

**Open**

- Not run: Safari, a real phone, a real cloud file that won't come down (the test rejects the read).

**Checked:** `npm run check`; `library`, `release-fixes`, `design` and `journey` specs at the three sizes, against the local stack.

**Verify by hand:** drop ten files, and ten more while they go up; then again with Cancel pressed in between.

## Review

**Inventory:** `uploadRun.ts` (rules), `uploadRunStore.ts` (module store), `driveUploadRun.ts` (loop), `useUploadRun`, `useUploadSongs` (one mutation a run, the list's cache), `uploadSong`'s reading of the file, `UploadPanel` (picker, drop, announcement), `UploadRunReport` (focus hand-over, expand), `OverflowMenu`'s `aboveTabBar`.

**Run again: QA's issue 1 is fixed.** Throwaway spec, three sizes, 8 files and then 6 more dropped mid-run; in the same task as the last insert's answer, a task later and 3 ms after that; and in the moment the report was drawn. Every file was in the database, in Storage and on the page each time. A run that isn't running has no driver left to miss a file: nothing is awaited between a file's outcome and the look for the next.

**Fixed**

1. **A new pick replaced a report that still listed files not added** (`uploadRun.ts` `startRun`; checklist 1, new row). The next pick now carries such a report on until Dismiss; "Try again" covers all of it. The same as when the second batch joins mid-run, so the moment of the drop changes nothing the user reads. A report with nothing left to act on, and a single file's line, are replaced as before.
2. **A file picked again stayed listed as not added once it was in** (`withPicked`; checklist 1). True mid-run already, where the copy itself says "pick it again", and 1 would have made it common: a cancelled folder picked again whole. The new pick takes the old line's place, by name, one for one.
3. **Focus** (`UploadRunReport.tsx`, `useFocusKeptInRun`; checklist 5). A click on empty page after Cancel had focus was read as focus lost to the run, and the report took it at the end. And files dropped offline onto a report draw it anew, which dropped focus from its buttons.

**Held, with a test added:** the picker is one input when the first song turns the big box into "Upload", so a file dialog open at that moment still answers (also run in the browser).

**Looked at, no change:** sign-out and another user on the page (runs are kept by user, `stillCurrent` is asked before each file, and the file under way ends under its own user's id, refused by RLS under another's token; a file it had already stored can then stay in Storage for `db:sweep`, as for one file before); StrictMode; the store's reset in `src/test/setup.ts`; names and errors (a file's name is only ever drawn as its own text, and every reason is `SONG_FILE_MESSAGES`, `NOT_TRIED_BECAUSE` or `failureCopy`, never an error's message); every `error` checked; the final list read is skipped only for another song write that does it.

**Tidied:** `refuseOffline` went (it is `startRun` then `stopRun`); one writer of "more files at the end".

**Break checks:** nine, one per rule above; each failed a test.

**Questions for Shane:** none new (A to Z order, in QA). **Open:** Accepted MU.1 to MU.4 stand; not run in Safari or on a phone. No Carried forward line in the plan has been passed over twice.

**Checked:** `npm run check` (199 files, 8,508 tests), `library` and `release-fixes` at the three sizes (63), the throwaway spec (12).

## Copilot's review (PR #70)

Both real, each fixed with a test that failed first.

1. **Failures in a row were counted from the report's lines** (`uploadRun.ts`; checklist 1, new row). A failed file picked again takes its line out, and its failure with it, so a fourth file could go up after three. The run keeps the count now (`failures`): one more for a failure of the server's, back to none on an answer or a new go, untouched by a file refused on the device.
2. **Cancel's focus was lost when one file became several** (`useFocusKeptInRun.ts`, out of `UploadRunReport.tsx`; checklist 5). The watch was round the card alone, not the single file's lines. It is round both now, so the run's Cancel takes it. The same rule now also hands a single file's Cancel to the picker when that upload ends, where focus fell to the page before.
