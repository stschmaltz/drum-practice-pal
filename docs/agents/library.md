# Song library and files

- A list needed in full goes through `fetchAllPages` with a total order (`.order('created_at').order('id')`). One that is added up also passes through `uniqueById`.
- Ids come from `randomUuid()` and hashes from `sha256Hex()`: `crypto.randomUUID` and `crypto.subtle` are missing on a phone using the LAN dev server.
- Guitar Pro files are read only through `parseScore`, loaded with `import()`. alphaTab's own loader falls back to alphaTex and turns junk into a one-bar score. Refuse by `file.size` before reading the bytes.
- Which track is the drums is `drumTrackIndexOf` (`drumTrack.ts`): the percussion track with the most kick and snare notes, never simply the first one or the busiest, and a click track's notes don't count. The engine takes the service's answer and never works it out again. It is stored on the song at upload and clients can't change it, so a new rule doesn't reach songs already there.
- File and row: upload the file, insert the row, remove the file if the insert was refused. An insert whose answer was lost may still land, so the file then stays. Deleting goes file first, so a failure leaves a song that can be retried.
- Destructive actions confirm inline in the item, with no modal, and aren't optimistic.
- Search and sort live in the URL, checked against a known list. A layout that depends on a list's contents draws the common case while it loads.
- The Songs list is drawn from `songSections` (`songList.ts`) as one `<ul>` with the headings as items of it, so a row that changes section keeps its element and whatever is open in it. A song with a form open stays where it was until the form closes (`useSongsInEdit`).
- Names are compared with `foldText`, never `toLowerCase` alone: tab files use typographic hyphens and apostrophes. An article ("The") is ignored for filing, never for saying two artists are one.
- A tab's own notes leave a title once, at upload (`cleanSongTitle`). A title the user typed is never rewritten.
- Song lists (`src/features/lists/`) are a name and some songs, chosen with `?list=`, and every change is online only. Read apart from the songs, so the page works without them. Their two tables are read flat and joined in `joinLists`: songs embedded in a list would stop at the server's row limit in silence.
- A form of ticks over a saved set holds only the ticks that differ (`Ticks`, `tickChanges`), so what another device changed meanwhile shows and survives the save. Tests use `src/test/listTable.ts`.
- User text can be one unbroken word of the longest length allowed. See `wrap-anywhere` in `visual-design.md`.

## Several files at once

- Files picked together are one run (`uploadRun.ts`, pure), kept outside the page (`uploadRunStore.ts`) and uploaded one after another (`driveUploadRun.ts`). Files picked or dropped meanwhile join its end, and one that can't is listed with the reason: nothing the user hands over disappears.
- The run is one mutation from first file to last, so Sign out waits for it and the list is read again once. Between two files it asks again whether the device is online and still signed in as the same user.
- One file's own failure stops no other. What would fail every file after it does: Cancel, offline, a sign-in that has run out, `FAILURES_IN_A_ROW` refusals by the server. The rest are said as not tried.
- Progress stays out of every live region. One region says the start, every tenth file and the ending.
