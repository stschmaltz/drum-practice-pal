# Song library and files

Lists and paging, upload and parsing, client ids, inline deletes. Part of [AGENTS.md](../../AGENTS.md), whose conventions hold here too.

## Lists, files and ids (from Unit 04)

- A list the app needs in full reads every page: wrap the `.range(from, to)` query in `fetchAllPages` (`src/lib/fetchAllPages.ts`, pages of 500, under `max_rows`) and give it a total order (`.order('created_at').order('id')`). See `fetchSongs`. A list that is added up passes its pages through `uniqueById` from the same file (a row added between two page reads repeats one); every read of sessions and outside practice does.
- Client-chosen ids use `randomUuid()` (`src/lib/randomUuid.ts`) and hashes use `sha256Hex()` (`src/lib/sha256.ts`), never `crypto.randomUUID` or `crypto.subtle` directly: both are missing outside secure contexts, which includes a phone on the LAN dev server.
- Reading a user's Guitar Pro file goes through `parseScore` (`src/features/library/parseScore.ts`), loaded with `import()`. It runs only alphaTab's Guitar Pro importers, because `ScoreLoader.loadScoreFromBytes` falls back to alphaTex and turns junk into a one-bar score. Check bytes with `checkSongFile` first, and map problems to the fixed copy in `SONG_FILE_MESSAGES`. Refuse on `file.size` before `file.arrayBuffer()`, so an oversized pick is never read into memory.
- File plus row writes (`uploadSong`, `deleteSong` in `songsApi.ts`): upload the file, insert the row, and remove the file again if the insert fails (and say so if that removal fails too). Delete the file first, then the row, so a failure leaves the song listed and retryable rather than an unreachable file. A cancel is honoured only before the insert starts.
- The library's upload is the compact button unless the list is known to be empty (`songs.data?.length === 0`), so while the songs load too: a layout that depends on a list's contents takes the common case while it loads, or the page jumps once it is in (20 batch 8).
- A drop target for files reacts only to a drag that carries files (`event.dataTransfer.types` includes `Files`, `carriesFiles` in `UploadPanel.tsx`): once the library has songs the whole list takes a dropped file, and a song card's link or selected text dragged across it must not draw "Drop the file to upload it". Component tests fire `dragOver` with `{ dataTransfer: { types: ['Files'] } }`.
- Destructive actions confirm inline in the item (`SongListItem`'s `ConfirmDelete`), with no modal, and aren't optimistic.
- Search and sort that should survive going back live in the URL (`useSearchParams`, `replace: true`), validated against a known list (`isLibrarySort`, `statsRangeFrom`). Never echo the query back as a message.
- Keep list search and sort in their own pure module (songList.ts: searchSongs, sortSongs), separate from the form module's columns and edit validation.
- Build in-app links that take a parameter with the helpers in src/lib/routes.ts (songPath(id)), not template strings. UI copy shared by two components (NO_DRUM_TRACK_NOTE) lives in a pure module, not exported from a component file.
- `tests/fixtures/gp/no-drums.gp` is a guitar-only fixture for the null `drum_track_index` path; `repeats.gp` (Unit 08) has a repeat, so two of its bars play twice.
