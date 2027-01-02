# Drills

Exercises and rudiments written out and played to the click: `/practice/drills` and `/practice/drills/:drillKey`, in `src/features/drills/`. Free practice's rules ([`free-practice.md`](free-practice.md)) hold on a drill unless a line here says otherwise.

## The catalogue

- A drill is an entry in `catalogue/` and nothing else: write its bars, run `npm run drills`, commit the `.gp`, and add its key to the list in `docs/portable-plan.md`. It needs no migration.
- A key is saved with practice and in routines, so never rename or reuse one. A drill taken out leaves its key in people's sessions: say it with `drillName(key)`.
- `drillScores.ts` holds every Guitar Pro file, some 430 kB: only the lazy `DrillPage` may import it. Stats reads the names, so `catalogue.ts` is in the main bundle: keep it to words.
- A grace note is `dy pp` and its main note `dy f`.

## What is recorded

- A free session with `drill` on it, never a practice's name or a backing: `freeTarget` and `recordOf` are the one place that says so. Read it with `drillKeyOf(session)`, never `session.drill` alone, since a row read without the column has no such field.
- `practiceRows` leaves drills out. The metronome's page, named practices and routines take past sessions from there; totals, today's line and the review count drills.
- A new column on `free_sessions` joins `OPTIONAL_FIELDS` and `FREE_SESSION_SELECT`, with the select before it kept as the next of `FREE_SELECTS`, so a schema without it is still read. A write names it only when it is used.
- `silent` on a drill is the click at 0 with neither the written part nor a band heard (`isDrillSilent`).

## The screen

- A drill opens where it ended (`reopensAtBpm`); every line on show says the BPM most of a session was played at. Both leave out this visit's own sessions (`drillMemoryBefore`), or they would change under someone at the kit.
- A search for an exercise or a drill goes through `exerciseWords` ("doubles" is "double") and `plainestFirst`, a song's through `searchWords` alone. A new drill that is a plain stroke joins `PLAINEST`.
- On a routine's step it opens at the step's suggested BPM when it has no history, and the group's Previous and Next are left out: the routine has its own.
- Share the metronome's presses rather than copy them: `useIdlePause`, `useClickControls`, `useOpeningOptions`.
- The way back is the browser's Back when the drill was opened from the list (`FROM_DRILLS_STATE`), which finds the place in it. The filter and search are in the address, written with `replace`.

## The exercise player

- `usePlayer({ exercise: true })` is for a few bars played round and round. They are put in one long repeat before the MIDI is made (`repeatRounds.ts`), because alphaTab's own loop brings beat one in 11 to 20 ms late. Set no range on such a score.
- After a change to `exerciseScale` or `STICKING_FONT`, look at every drill at 390, 820, 844 x 390 and 1440 for letters that touch.
- Flams and buzz strokes are timed in milliseconds for the BPM the MIDI is made at (`ornaments.ts`). They are placed again after a tempo change only while nothing sounds: a new MIDI under playback is a stop.
- **A backing is notes in the drill's own MIDI** (`PlayerEngine.setBacking`), on channels of its own, for as many rounds as end with its form. So the score, the cursor, taps and the tempo are the drill's alone. Never a second player, and never the band's tracks in the drill's score, which would be drawn and tapped.
- `backingsFor` is the one rule for which bands a drill has, worked out from the drill's own bars. A new drill, or a band in 3/4, needs nothing added there.
- For any claim about timing use `hearClicks` and `clicksHeard` (`tests/e2e/drillsPage.ts`), which hear what the page plays. The player's own position runs evenly through a seam that can be heard.
