# Songs list

Scope and acceptance: `docs/plan.md`, "After 23: a songs list that holds 66 songs". Size Small: one screen, no migration, nothing recorded.

## Build

- `songTitle.ts` (pure): `cleanSongTitle(title, artist)`, called once by `extractSongMetadata`. It takes off one note at a time from the end, and only a whole bracket, a whole tail after a dash, or a bare "v2". A new kind of note is a line in `NOTES` and a row in its test.
- `foldText.ts`: text as compared (case, accents, hyphens, apostrophes), for the search, the filing and the artist match.
- `songList.ts`: `songSections` is the list as drawn; `sortSongs` has the two new orders. The page says what is started, since it knows the loops.
- The page draws one `<ul>` with the headings as items of it, not a list a section: a row that changes section stays the same element, so an open edit form keeps its draft. A song being edited is filed by what it was when the form opened (`useSongsInEdit`) and moves when it closes; the focus hand-over waits for that (`isHeld`).

**Known:** while the loops are first being read on a device with nothing cached, a song with loops that were never practised is under "Not started yet" and moves up once they are in.

## Song lists (built 2027-01-01)

Scope: `docs/plan.md`, "After 23: song lists". Proposed on 2027-01-01 with two smaller options (one "Learning now" mark a song; live with the sections first); Shane chose the lists.

**Why one thing and not a system.** People group songs by what they are for (the band's set, a lesson), how they feel (funk, shuffles), where they are with them, and whose they are. The last two the app knows and shows. The first two only the drummer knows, and they overlap, so no fixed field covers both. That is a guess, and the plan's bet. Left out: genre looked up from a music service (it would send the library outside the app, and "Rock" would hold most of it), lists that fill themselves, an order within a list (that is a setlist, the natural next step).

**How it is built** (`src/features/lists/`)

- `listForm.ts` (pure): a form holds only the ticks that differ from the saved list (`Ticks`, `tickChanges`), never a copy of it, so another device's changes show while it is open and survive the save
- `listsApi.ts`: two flat paged reads, not the songs embedded in the lists (an embed is cut at the server's row limit in silence). A save is the list's row, then songs out, then songs in; each step can be sent again. A 23505 on insert is either this form's own id (a lost answer: carry on) or a name taken
- `useLists.ts`: online only, not optimistic; the cache takes the change on the answer, then reads again
- `LibraryPage` swaps the songs for `ListEditor`; a song's row held open (`useSongsInEdit`) stays in a list it is being ticked out of until the save lands

**Tested:** `LibraryLists.test.tsx` over `src/test/listTable.ts` (both tables in memory; `failNext`, `loseNext`, `holdNext`, `setLists`), `tests/db/song-lists.test.ts`, `tests/e2e/song-lists.spec.ts` at three sizes and 320 px.

**Found by running it, and fixed:** Edit and Delete as a row of their own pushed a phone's first song two thirds down the window (now in the More menu); a row's Lists form opened with Save behind the tab bar; a list saved while a search was on opened nearly empty.

**Known:** a save whose screen is left before it fails says nothing; the lists on show are then the truth. A failed first read of the lists is said over the songs, which still work.

**Order of release:** the migration first (`docs/release.md`).
