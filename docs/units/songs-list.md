# Songs list

Scope and acceptance: `docs/plan.md`, "After 23: a songs list that holds 66 songs". Size Small: one screen, no migration, nothing recorded.

## Build

- `songTitle.ts` (pure): `cleanSongTitle(title, artist)`, called once by `extractSongMetadata`. It takes off one note at a time from the end, and only a whole bracket, a whole tail after a dash, or a bare "v2". A new kind of note is a line in `NOTES` and a row in its test.
- `foldText.ts`: text as compared (case, accents, hyphens, apostrophes), for the search, the filing and the artist match.
- `songList.ts`: `songSections` is the list as drawn; `sortSongs` has the two new orders. The page says what is started, since it knows the loops.
- The page draws one `<ul>` with the headings as items of it, not a list a section: a row that changes section stays the same element, so an open edit form keeps its draft. A song being edited is filed by what it was when the form opened (`useSongsInEdit`) and moves when it closes; the focus hand-over waits for that (`isHeld`).

**Known:** while the loops are first being read on a device with nothing cached, a song with loops that were never practised is under "Not started yet" and moves up once they are in.

## Proposal: lists you name (not built, Shane to decide)

Shane, 2027-01-01: "How might people want to organize their practice songs… group by band or group by genre or something like that? I don't want to build something too rigid though so let's be clever about what it would look like."

**What people group songs by** (a guess from the jobs in `docs/product.md`, not seen in use): what it is for (the band's set, a lesson, "want to learn"), how it feels (funk, shuffles, fast ones), where they are with it, whose song it is. The last two the app knows and now shows. The first two only the drummer knows, they overlap, and no fixed field covers both.

**So one thing, not a system:** a list is a name and some songs. A song is in any number of lists, or none. "Funk" and "Band set" are both just lists; there is no genre field, no folder a song must live in, and nothing to fill in at upload.

- **On Songs:** a row of chips over the list, All and then each list. A tap shows only its songs, with the same sections, orders and search. With no lists there is no row, only a quiet "New list"
- **Filling one:** "New list" asks for a name (with a few to tap: "Learning now", "Want to learn", "Band set") and then puts a tick box on every row. In the Artist order a heading has one too, which takes all of that artist. Twelve songs are twelve taps, not twelve menus
- **One song:** More, then "Lists", ticks it in or out
- **Deleting a list** keeps its songs
- **Uploading while a list is open** adds the song to it

**Trade-offs:** a list is upkeep, against "seen over asked" (4); "the drummer's plan" (2) wins because nothing asks for one and the page is whole without. A chip filters in one tap, where a page a list would be calmer and slower (3).

**Left out:** genre looked up from a music service (it would send the library's artists outside the app, and "Rock" would hold most of it); rules that fill a list by themselves; an order within a list, which makes it a setlist and is the natural next step; lists in Stats. A routine (the open PRs for units 28 to 32) is a timed sitting, not a shelf of songs; "practise this list" could start one later.

**Cost:** two tables (`song_lists`, `song_list_items`), additive, owner-only, so size Full and a push to the hosted project.

**Bet:** that someone with 60 songs keeps two or three lists up. Wrong if, a month on, none has changed since the day it was made.
