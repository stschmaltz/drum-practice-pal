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

- **Data:** `free_sessions.drill` (`20261231000000_free_session_drill.sql`: null or 1 to 64 characters, on the insert grant; additive), `docs/release.md` rows, types, `schema.ts`. It goes out before the build that reads it: the read of every session names the column.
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

Run, Chromium only: my own scripts for all 95 drills at two sizes, the audio, eight odd windows and text sizes, unknown keys and groups, Back, fast next and previous, BPM at both ends and nonsense typed, Hear it twelve times mid-play (playback never stopped), keyboard only, a sessions read that never answers (the list comes in 2.6 s); `drills.spec.ts` (17 passed, 4 skipped by project), "drill" in `design.spec.ts` and `offline.spec.ts` (6 passed), `npm run check`, `tests/db/free-sessions.test.ts`. **Not run:** the whole e2e suite, a real phone, Safari, a page really hidden, tracker interleavings, Stats read against the database. Shots: `docs/units/33-shots/`; the two marked "tried" are the copy with bigger letters.

### Questions for Shane

1. A search field on the drills list? Recommended: yes, beside the filter.
2. On a phone, bigger letters by putting eight notes on a line, so a bar of paradiddles becomes two? Recommended: yes, after trying the 15 px letters on the stand. The click's accent would then come every two beats.
3. **Human check** (plan): are the stickings and rhythms right on the drills you know, is it readable from the throne, which drills are missing or filler. Add: do the flams sound like flams once issue 2 is fixed.

## Build (QA fix round 1): half done, handed over

Stopped part-way through (commit `ed7d50f`). Typecheck is red and 4 unit tests fail. No e2e has been run on this code, nothing has been seen in the app or heard, and nobody has reviewed it.

**In the code, unproven:** the sticking in bold 15 px sans (`STICKING_FONT`), an exercise's notation scaled to its box (`exerciseScale`), paper kept above the playing line, grace notes at `pp`, flams 30 ms wide and buzz strokes written as bounces (`src/features/player/ornaments.ts`), and a lead-in so an opening grace note doesn't put beat one late.

**To do, in order**

1. Make it green: `PlayerService.countIn.test.ts` uses `straightBars` and `LEAD_MS` without having them; `drillTex.test.ts` ("writes accents, rests, flams…") doesn't match what is written now.
2. Prove QA's majors 1 and 2 in the app: taps, highlight, scroll and cursor at each scale and after a rotation; all 95 drills at 390, 820, 844 x 390 and 1440 for overlaps and clipping; the flams', drags' and buzz roll's sound through the offline exporter, every round's first grace included; the click still even at the seam.
3. QA's issues 4 to 8: a line where a drill has never been practised and after a session is logged; the "Two bars in, two bars out" text; the "Drills" link keeping the reader's place; a search field on the list (in the URL); a line saying a flam's or drag's letter is the main stroke's hand. Then the two wording slips, and no "Bar 1 of 1".
4. Test, a second QA pass on those issues, and Review: none has been done. Unit 33 is Full size.

**To settle with Shane first:** whether this goes in before or after Unit 24 (PR #71). The two conflict in nine files (the session tracker, its feed and hook, `freeSessions.ts`, `MetronomePanel.tsx`, `totals.ts`, the seed data and two docs). If Unit 24 goes first, this unit's migration has to be renamed to sort after `20261231212225_free_practices.sql`, and a drill takes Unit 24's rule for the tempo it reopens at (`reopensAtBpm`).

**Before the build is live:** this unit's migration goes to the hosted project by hand first (docs/release.md).
