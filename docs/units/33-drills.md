# Unit 33: Drills and rudiments

## Build

Two agents: one wrote the content (`catalogue/`, `drillTex.ts`, `scripts/generate-drills.ts`, `scores/*.gp`, `tests/unit/drills.test.ts`), one the app. This section is both halves' record.

### Walk-through as the users in `docs/product.md`

- **Day one, no songs:** Free practice (1), Drills (2), a rudiment (3), Play (4): its notation and a click at its own starting tempo. "Hear it" plays the written part. Nothing asks for a song, a loop or a name.
- **Yesterday's paradiddles:** Free practice, Drills, the first row under "Lately", Play, at the tempo most of yesterday was played at, with "Last time: 92 BPM · 12 min · Yesterday" and, from the second day, "Started at 70 BPM".
- **Ten minutes and no plan:** "Show" narrows the list to one group; the arrows go round that group.
- **Offline at the jam space:** every drill opens and plays, one never opened before included; the time is kept and sent once.
- **Never uses it:** the metronome's page has one more button, and opens where the metronome was left whatever was drilled since.

### What was built

- **Data:** `free_sessions.drill` (`20270101230000_free_session_drill.sql`: null or 1 to 64 characters, on the insert grant; additive), `docs/release.md` rows, types, `schema.ts`. It goes out before the build that reads it: the read of every session names the column.
- **Recording:** the tracker's free target carries the drill, so another drill ends the session. Every guard of Unit 23 is as it was; `silent` on a drill needs the written part unheard too.
- **Screens:** the list (groups, "Lately", a filter in `?group=`), the drill (band with name, tempo and Play; two lines of memory; how to play it; the score; Hear it, Tap, volume, sounds). `useClickControls` and `useOpeningOptions` came out of the metronome's page so both share them.
- **Stats:** a drill counts wherever free practice does; the longest session names it ("Free practice · Single paradiddle").
- **Seed:** four drill sessions for the demo user, on days already practised. The seed was not run (the stack is shared).

### Found on the way

- **alphaTab's loop stumbles at every pass.** Heard with an audio worklet, sample by sample, on a one-bar drill: at 60 BPM the gaps were 999.9, 999.9, 999.9, then 1,011 to 1,020 ms; at 200 BPM 299 to 300.4, then 311 to 319 ms. With the bars written as one long repeat before the MIDI is made, every gap is 999.9 ms, and 299.0 to 300.4 ms. The seam is still there once in at least 480 beats (four minutes at 120). It also settled the flams: a grace note before beat one sounds in every round. Songs' loops still use alphaTab's loop (the "Loop seam" row of Open human checks).
- **`PlayerService.stop()` just after a count-in's downbeat** left a late "playing" to be taken for a new start. Fixed, with a test that failed first; it was there for songs too, where nothing calls `stop()` at that moment.

### Decisions (the other option in brackets)

- Pause goes back to bar 1, as on the metronome's page (stay on the bar, as songs do)
- Previous and next go round, and scroll away with the page (stop at the ends; in the sticky band)
- "Lately" is five drills and only on the whole list (always there)
- The list waits at most two seconds for the sessions, then shows without them for that visit (rows that gain a line under a finger)
- The metronome's volume and sounds changed here are not saved, as on every player screen
- "Before every loop repeat" is ignored: a count-in every bar would be more count-in than drill
- The catalogue's words are in the main bundle (about 11 kB gzipped), because Stats names a drill (load them only when a drill holds the record)
- On a phone the tempo has a row of its own under the name and Play: side by side, "240" ran past a 360 px window

### Async windows and inputs

- **The player loading:** Play and Hear it off, the tempo on (kept and applied). **The sessions late:** the tempo and the lines change only while nothing was touched, and nothing moves. **A count-in:** Pause ends it, before and just after the downbeat. **Playing, then another drill:** the player goes, the session is logged under the drill it was played on. **The connection dropping:** the banner's height is made up for (`useStaysOnScreen`).

### Known gaps

- Only Chromium was run. By ear, on a phone or at a kit: nothing.
- The notation is the size songs have. Whether it reads from the throne is a Human check.
- In a phone on its side the score's lower half is under the window's edge at the top of the page; its first line and Play are on show.

### How to verify

`npm run check`; `npm run test:db -- tests/db/free-sessions.test.ts`; `drills.spec.ts`, and "drill" in `design.spec.ts` and `offline.spec.ts`. By hand: open Single paradiddle, 200 BPM, and listen for the bar line; then All fifteen at 240 on a phone and watch the bar being played.

## QA

**Verdict: FAIL.** Nothing is lost, miscounted or broken, but two majors go to what the unit is for: the sticking can't be read at the kit, and "Hear it" plays 21 of the 40 rudiments wrong. Scope of this round: screens, notation, content, and the basics of recording. The tracker is left to Test.

### Criteria

| Criterion                                    | Result                                                                                                                                                                               |
| -------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Every drill loads, shows its sticking        | Pass at 390 and 1440 px: all 95 opened; every letter is the catalogue's, in order; none overlaps or is clipped; no sideways scroll; right text and BPM; no page error. Size: issue 1 |
| Loops with no stray bar, 30 to 240 BPM       | Pass on the drills played (both ends on one drill, the seam by `drills.spec.ts`); not all 95                                                                                         |
| The 40 rudiments: names, stickings, bars     | Pass as I know the list (below)                                                                                                                                                      |
| Notation, BPM and Play in the window, 44 px  | Pass at the four sizes; no target under 44 px, at 125% text too                                                                                                                      |
| A minute is one row; it reopens there        | Pass at three sizes: 20 s then 40.5 s gave no row, then one of 61 s, `flam-tap`, 56 BPM (from 50); reopens at 56; metronome still 120                                                |
| Offline                                      | Pass (`offline.spec.ts`, a drill never opened before)                                                                                                                                |
| Stats totals; older rows; additive migration | Not walked here: unit and database tests only                                                                                                                                        |

### Issues

**Major**

1. **The sticking is too small for a phone on a stand.** Open Single paradiddle. The letters are 12 px Georgia italic at every size, capitals about 8 px tall: some 1.3 mm on a phone, or 7 minutes of arc at 65 cm, where 5 is the limit of good sight and 16 to 20 is comfortable (from memory). On a laptop they are the same 8 px, and the bar takes 390 px of a 1,152 px box. _Fix, tried in a copy of the build:_ upright bold sans letters (`resources.elementFonts`, `NotationElement.EffectLyrics`), 15 px on a phone (nothing collides, the least gap is 4.3 px), and `display.scale` for exercises only, 1.5 on a tablet and up to 2 on a laptop. A scale does nothing for a phone: at 1.3 a bar of 16 notes runs together. Going further there takes eight notes a line, so 4/4 bars of sixteenths written as two of 2/4, as other drills already are (not tried). `NOTATION_SCALE`'s warning didn't show here: a tap **does** act on a drill (it moves playback to that bar), and on a paused drill a tap on line 3 landed on bar 3 at scales 1.15 to 2. Horizontal layout and the loop highlight were not tried, so keep the scale to exercises.
2. **"Hear it" plays flams, drags and the buzz roll wrong.** Open Flam, turn the click to 0, Hear it, Play. Measured from the page's audio at 60 BPM: the grace note comes 125 ms before the main note and just as loud (peaks 0.88 and 0.90), so it is a thirty-second pickup, under a text that says it "stays quiet"; at Pataflafla's own 45 BPM it would be 167 ms. A flam is nearer 30 ms (from memory). Drags are 62 ms apart, which is fair, at full volume. The multiple bounce roll is eight equal hits an eighth note, 53 ms apart: a machine gun, not a buzz. That is all 11 flams, 9 of the 10 drags (not the dragadiddle), and the buzz roll, for the user this unit names ("never seen a ratamacue: Hear it"). _Fix:_ softness is one word in `GRACE` (`dy pp` came out at velocity 31 against 95). The gap is alphaTab's, 120 ticks whatever the grace's note value (16, 32 and 64 all tried), so it is moved on `midiLoad`, as the cymbals are. On paper the buzz is three slashes on eighths, which also reads as measured notes; the sheet has a "z" as I remember it. alphaTab can draw one (`buzzRoll`), but the style is lost in the Guitar Pro export, so it would be set after loading.

**Minor**

3. The line being played sits flush with the box's top edge on a phone and a tablet, its beams under the rounded corner (box and bar both at y 334). 22 drills also open on a phone with up to 20 px of their top margin scrolled away. A scroll offset for exercises would do.
4. A drill never practised has an empty 64 px under the band (44 on a laptop): the two rows kept for "Last time" and "Started at". They stay empty after a minute is played and paused, so nothing on the screen says it counted. The first row could say so.
5. "Two bars in, two bars out" says "For a harder test, turn the click down." At 0, the real test, the page answers "Volume is at 0, so this time isn't counted."
6. The "Drills" link goes back to the top of the list. From Flam tap, 5,890 px down on a phone, the place is lost; the browser's Back keeps it.
7. The list is 9 phone windows long; the rudiments start 5 down. With the filter Flam tap is six taps to sound, if you know its family: "paradiddle" is in the name of 12 drills over 6 groups. The filter is enough for "ten minutes and no plan", not for "that rudiment". A search field beside it would be (question 1). The order is good: "Lately", then what a warm-up uses.
8. A flam's or drag's letter is the main stroke's hand, and no text says so; the grace is always the other hand. A line in Flam and in Drag would do.

**Cosmetic, left:** two names are cut short on a 390 px phone ("Sixteen on a hand, acc…"), and at 844 x 390 with 125% text the name is "One…"; "Bar 1 of 1", and the whole bar shaded, on one-bar drills; the resting cursor covers the first letter; "One sixteenth at a time" says "the two after the click are the hard ones" where it means the "e" and the "a"; "Six stroke roll round the kit" adds a kick its text doesn't mention.

### Content, as a drummer

From memory; I have not seen the sheet. All 40 names are the Percussive Arts Society's, in its four families (15, 4, 11, 10), and I would write every sticking the same way. The 7, 11 and 15 stroke rolls start late so the accent lands on a click, and their texts say where, rightly; that is one usual placing. The six stroke roll as one beat (sixteenth, four thirty-seconds, sixteenth) is the common modern reading, and the triplet one is there too. **Unsure:** whether the sheet's double paradiddle has one accent or two (one is musical and matches its text); the sheet's own note values for the six stroke roll and the ratamacues. Drag paradiddle no. 1 and the flam drag, which I know in 6/8, are the same rhythm in triplets. The other 55 texts match their bars but for the cosmetic lines above; the starting tempos are sensible for a learner.

### Does it do its job

**Starts** and **deliberate**: yes. Four taps to sound, yesterday's drill on top at yesterday's tempo. **Seen to work**: from the second day. What it adds over a rudiment chart and a phone's metronome is the memory of a tempo per exercise, and notation that follows the click; that second half is what issue 1 costs. **Are the numbers true:** I couldn't fake any: 20 s gave no row, the click at 0 none, a click left alone stopped itself and logged only its time, and Next pressed nine times mid-play logged only the drill that sounded.

### Run, and not run

Run, Chromium only: my own scripts for all 95 drills at two sizes, the audio, eight odd windows and text sizes, unknown keys and groups, Back, fast next and previous, BPM at both ends and nonsense typed, Hear it twelve times mid-play (playback never stopped), keyboard only, a sessions read that never answers (the list comes in 2.6 s); `drills.spec.ts` (17 passed, 4 skipped by project), "drill" in `design.spec.ts` and `offline.spec.ts` (6 passed), `npm run check`, `tests/db/free-sessions.test.ts`. **Not run:** the whole e2e suite, a real phone, Safari, a page really hidden, tracker interleavings, Stats read against the database.

### Questions for Shane

1. A search field on the drills list: built as the default, beside the filter. Keep it?
2. Eight notes a line on a phone, so a bar of paradiddles becomes two and the letters can grow again? Not built: to be judged once you have tried the bigger letters on a stand. The click's accent would then come every two beats.
3. **Human check** (plan): are the stickings and rhythms right on the drills you know, is it readable from the throne, which drills are missing or filler. Add: do the flams, drags and the buzz roll sound right with "Hear it"?

## Build (QA fix round 1)

Every item is fixed, with tests, except the wording. The numbers are QA's issues.

1. **Sticking.** Letters are bold upright sans, 15 / 22.5 / 18.75 / 30 px at 390 / 820 / 844 x 390 / 1440 (12 px serif italic before). The scale comes from the box (`exerciseScale`: 1, 1.5, 1.25, 2); a phone on its side stops at 1.25, or a two-line drill shows one line. All 95 drills at the four sizes, and again in 7,000 px windows at the three widths so every line is drawn: no letters touching (least gap 3.3 / 6.4 / 4.9 / 8.5 px), none cut, no sideways scroll, and the music fills 96 to 99% of the box. In page layout alphaTab's bounds are page pixels at every scale, so nothing needed dividing: taps, highlight, cursor and scroll were checked at each size, resting, and the cursor and scroll playing, and after turns.
2. **Hear it.** Flam at 60 BPM, from the app's own sound: the grace comes 28 to 30 ms before the main note at 0.24 against 0.93 (125 ms and 0.88 against 0.90 before). 30 ms is the middle of 20 to 40, and is kept in time, not ticks. A tempo changed mid-play leaves the gap until the next start (20 to 22 ms at 200 BPM, placed at 120). Drags keep their 62 ms, now soft. The buzz roll is a soft first bounce and a run that fades, 30 ms apart closing to 14, and is drawn with a "z". Offline, every round's first grace and the repeat seam are there. Flams move in the score before the MIDI is made, not on `midiLoad`, so the cursor and the grace before beat one stay right.
3. 20 px of paper stays above the playing line, and every drill opens unscrolled with its first line whole.
4. "No practice logged yet", then "Today: 2 min on this drill"; with a past, "Last time: …" and "Today: 6 min · Started at 55 BPM". "Logged" because practice waiting on the device isn't counted in it.
5. to 8. The text no longer sends the click down. "Drills" goes back to the same place, filter and search. The list has a search by name. A drill with flams or drags says "Letter: the main stroke's hand. Grace: the other hand." Also the two wording slips, and no "Bar 1 of 1".

**Beat one after a count-in** came 105 to 139 ms late on a flam at 120 BPM, its grace note first. Now a flam's comes 27 to 73 ms after its place over 60, 120 and 240 BPM, mostly near 45, a drag's 28 to 72, and a plain drill's 32 to 68 in the same measurement (44 to 66 before this round). What all of them share was there before, and was not looked into. The click through the seam is even: 300.4 ms at every beat of the bar at 200 BPM.

### Async windows and inputs

- **A count-in running, BPM changed:** the MIDI is made again under it, and beat one still lands (heard, 60 to 100). **Playing, BPM changed:** no rebuild until Pause. **Sound changed:** the flams are placed in the same rebuild (heard at rest, not while playing). **The device turned while playing:** redrawn, playback goes on; for a moment the cursor can be off the line (1 sample of 24, 150 ms apart). **Back asked for, pressed again:** one step only. **Sessions not read:** both lines stay empty.

### Run, and not run

Chromium only. Green: `drills.spec.ts` (30, 4 of them skipped by project), "drill" in `design.spec.ts` and `offline.spec.ts` (6). `free-practice.spec.ts`: one test ("real practice is not lost") failed now and then. It does so on the code before this round too (2 of 18): it read the first report of sound before there was one. The test now waits for it. `npm run check` is green; a Stats test in it broke on 1 January whatever the code (two days ago was last year, and its date has a comma), and was corrected. Break checks: 12 rules broken one at a time; 11 caught, the twelfth has a test now.

**Not run:** the rest of the e2e suite (after the merge with the practice stack), Safari, a real phone, and nobody has heard it by ear.

### Open

- In a tall drill the score box scrolls inside itself: 22 of 95 on a phone, 6 on a tablet, 64 on a phone on its side, 14 on a laptop.
- Done since: the merge with units 24 to 32 (below).

## Merged with the practice stack

Units 24 to 32 (`practice-flow` at a213f41) merged in on 2027-01-01. Its last migration is `20270101032212_saved_routines.sql`; this unit's was renamed to sort after it. Where both sides had changed what the app does:

- **What a free session is of.** A practice, a drill or neither: `freeTarget(practiceId, drill)`, where a drill wins. `recordOf` leaves the backing off a drill and keeps its last sounding click, as for a practice. "New" gives its name in place only to practice with no name and no drill.
- **Where a drill opens.** At the last BPM that sounded in its last session; the BPM most of it was played at for a session without one. `reopensAtBpm` alone decides. "Last time" still says the most-played BPM.
- **Whose sessions.** `practiceRows` leaves drills out, which covers the metronome's opening, names, backings, history and routine steps. Stats' totals and "Where the time went" count drills under Free practice as before. The private review has one more source, "Free practice on drills", so its sources add up; it names no drill and has no row for one.
- **The column missing.** The stack's ladder of selects has one more rung, so a project without `drill` still reads names, endings and backings, and still offers backings. Writes off the drills don't name the column. A drill's session stays in the outbox and is tried again until the column is there.
- **The presses.** The metronome's panel took the stack's page with this unit's `useClickControls`, which now knows a backing's tempo limits, M, and a routine's blocked step. The idle stop moved out to `useIdlePause`, because the tracker needs it before the routine exists.
- **The way in.** "Drills" is a button beside Routines in every window, in one row with "Just practising" and "New". It adds no height. Not on show during a routine.

Open:

- A drill's screen reads sessions from the server only, not the outbox. Offline, or while the column is missing, a drill opens where its last sent session ended.

## Review

One pass over the diff against `practice-flow`, mainly what records practice time. No defect found, so no code changed in it.

- **What is recorded.** A drill's session has its key and never a practice's name or a backing, from the tracker through the row to both ways of sending it. Another drill ends the session. Retries keep the drill. Only a missing column (42703, PGRST204) counts as one.
- **Who reads it.** The metronome's opening, names, History (the newer "where a day ended" included) and routines go through `practiceRows`, which leaves drills out. Totals, streak and today's minutes count them as free practice.
- **Play pressed right after Pause on a drill with flams**, when the sound is made again for a new tempo, looked like a press that could be lost. Tried in the browser at 0, 20 and 150 ms: it plays, with an even click (499 to 501 ms at 120 BPM).
- **`practice-flow` merged again** (1e1f7e8). Its one-time review link stays on the metronome's page, and the settings wait stays in `useOpeningOptions`.
- **Browser tests here** (Chromium; drills, free practice, named practices, routines, the private review and Stats). All pass but the Stats test that needs the seeded demo user, which this machine's database doesn't have; CI seeds it.
- **`practice-flow` merged a third time** (61fffc6), after it moved "One riff" into Routines: that left room for Drills beside Routines in every window, where it had been beside the beat's number in short ones. Under 640 px wide the row's buttons are as compact in a tall window as in a short one, so New stays on it. Drills' rules for agents are in `docs/agents/drills.md`, and the QA screenshots are out, as for every finished unit.
- **Found by CI, fixed:** on a tablet "Last time: …" had half the width, and in a slightly wider font it took two lines and moved the score 20 px as it arrived. The two lines are now one over the other below 1024 px. The test uses the longest line, in text spread a little.
