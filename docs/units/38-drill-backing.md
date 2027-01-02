# Unit 38: A backing under a drill

## Build

**What it does for a drummer, and what it can't** (the plan's section had no such paragraph). Practice is fun and starts sooner: rudiments and doubles over a band in two taps, with the sticking still on screen. Over the metronome's page it adds the notation; over a phone's metronome, a band that follows the drill's BPM. It can't hear whether the strokes sat with the band, and nothing on screen says so: the record is the drill, its time and its BPM, as before.

### Walk-through

- **Day one, no song:** open a drill, Backing, Rock, Play. Two taps more than without, and nothing plays until Play.
- **A piece missing** (a drill in 3/4): no band fits, so there is no picker, and the drill is as it was.
- **Offline at the jam space:** the bands are in the app's own files. A drill never opened before plays with one.
- **Never uses it:** one button above the score, None.

### How the two scores are joined

The band's notes are written into the drill's own MIDI, on channels of their own, just before the click's (`writeBacking`, `alphaTabEngine.ts`). One file, one synth, one clock, so drill, band and click can't part. The drill's rounds (`repeatRounds.ts`) go on until the band's form ends with them, still at least 480 beats.

Not chosen: **one score with both their tracks.** The drill's bars would have to be written out 8 to 240 times, and the cursor, taps, highlight and "Bar 1 of 2" mapped back to the one round drawn. **Two players:** two audio clocks, never sample-tight. Nothing was added to the download: a band is read from the catalogue's alphaTex, and a test compares it note for note with the metronome page's file.

### Measured (Chromium, from the page's own audio)

- The click into and out of every band's seam, at 30, home and 240 BPM, seven bands: within 4 ms of even (1.4 ms in a closer look at Rock).
- The band's kick and snare within 12 ms of the click's beats, through its seam and after a live change from 100 to 130 BPM. The ear in the test hears a kick a little after it starts.
- alphaTab's own loop, once in at least 480 beats (four minutes at 120), comes late, with a band and without, and the same on main: 0 to 25 ms on Single paradiddle, and 29 to 42 ms on Flam accent at 137 BPM (QA; about 50 ms in a run of four and a half minutes). That fits the 30 ms of its grace note, which plays again before beat one.
- A band chosen while playing: the gap in the click there is 7 to 260 ms longer than a beat (four changes at 240 BPM). Making the notes takes the page 6 ms, and 50 ms on a processor six times slower.
- The levels are the metronome page's, to 1%.

### Decisions (the other option in brackets)

- **Which bands.** The drill's bar goes into the band's evenly (2/4 and 4/4 under 4/4), and the band's offbeat is a place the drill divides its beats at. So sixteenths have Rock, Funk, Pop, Reggae and Bossa; triplets have the shuffle and the swing; sextuplets and plain quarters have all seven. 87 of 95 drills have a band. Without: the six in 3/4 and 5/4, and the two that go between twos and threes (every band everywhere, and let the drummer choose)
- **Never the 12/8 blues:** its BPM counts eighths (read the drill's BPM as its dotted quarter: triplets would fit)
- **The band's drums are off** until asked for, as on the metronome's page: the drummer is the drums, and a snare on two and four covers uneven strokes (on, since a pad player isn't playing the beat)
- **The full 30 to 240 BPM**, whatever the band's own tempo (the metronome page's narrower range, which would move a drill's BPM when a band is chosen)
- **The last band, its drums and its volume are on the next drill, until the app is loaded again** (kept on the device: the next day would open with a band on)
- **The click can't be switched off**, only turned to 0, and M stays the browser's
- **A band chosen while playing starts both from bar one.** At rest, a bar tapped is kept
- A volume for the band, under the score (none: nobody could balance it with the click)

### Found on the way

Pause, then another band within a moment, started playing again: alphaTab says "playing" until its worker answers the stop. Fixed where the MIDI is made again, so the metronome's sounds on a song have it too. Test first.

QA caught the first form of that fix on songs: it remembered a stop for too long, so a loop left after Back to start put the next Play on bar 1 once a metronome sound was changed. Where a stop goes back to is now kept only until alphaTab answers that stop; after that its own position is the truth. QA also found the band's volume going back to full on each drill.

### Async windows and inputs

- **The player loading:** the picker is off until there is a player, then a band goes into the first MIDI or the next. **A new MIDI on its way:** Play, Pause, another band or another sound are all taken (the last band wins, Pause stays a pause). **A count-in:** it starts again. **Just past its downbeat:** both start from bar one, once. **Playing, and the BPM changed:** live, no new MIDI. **Another drill opened:** the player goes with its band, the session is logged, and the next is silent.

### Open

- **Nobody has heard it.** For Shane: does a band help or get in the way of doubles; are the drums right to be off; is a band at full volume too loud for the click; does the gap at a change of band bother you; does any pair feel wrong, Bossa and Reggae under fast sixteenths first.
- **The band's drums clip.** At the volumes a drill opens with (QA's figures, where 1 is the limit): with the drums off, peaks of 0.93 to 1.36 and at most 0.005% of samples over; with them on, 3.22 to 3.69 and 0.6 to 4.7%. The metronome's page with its drums on, and a song as it opens, are alike (3.26, 4.1%): it is the app's drum gain of 2.5, left for a change of its own.
- No band in 3/4 (five drills). A waltz would be one more groove.
- The picker moves the score down by 56 px on a phone and a tablet, 24 on a laptop, and not at all on a phone on its side. All 95 drills still open with their first line in the window, but for the 29 whose foot was already under the edge of a phone on its side.
- Run, Chromium only: the unit checks, and the browser specs for the player, loops, count-in, First listen, free practice, drills and every way of practising after the fix round; offline, design and settings before it. Not run here: the recordings, song list and routines specs, Safari, a real phone.

### How to verify

`npm run check`; `drill-backing.spec.ts`, `drills.spec.ts`, `every-mode-counts.spec.ts`, and "drill" in `design.spec.ts` and `offline.spec.ts`. By hand: Single paradiddle, Backing, Rock, Play, and listen through eight bars; then Flam with Band drums on; then change the band while it plays.
