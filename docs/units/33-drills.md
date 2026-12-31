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
