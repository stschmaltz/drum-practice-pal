# 26 First listen in Jam

## Build

### Walk-through

- Day one, open a song, First listen, Play. The drummer listens for a change before reading the answer. Reveal pauses at that bar. Replay with drums checks the part and the regular loop editor can keep the missed transition.
- With only a drum chart, a silent backing or no kit, First listen explains why it needs a band. Open normal tab remains an explicit choice. No song or recording is required to start Free practice.
- Offline, a cached chart and sounds use the same three taps. The usual file gate explains a missing download and offers Songs. No video is substituted.

### Decisions for Shane

- The overview opens the existing whole-song route with `?listen=1` (`routes.ts`, `SongOverviewPage`). The visit is tab-only, even if a link also requests a recording or loop edit. Untrusted hints cannot open a second player. `SongPage` keeps alphaTab mounted at a measurable width behind an invisible, inert viewport. The rest of Jam, including keyboard and drag paths, waits for Reveal. The drummer decides when to inspect the score (principle 2).
- `firstListen.ts` checks the generated MIDI before the click is added (`alphaTabEngine`, `PlayerService`). At least one audible pitched part is required. `useFirstListen` mutes percussion before Play, preserves individual mutes and only lifts a global mute with explicit consent. Reveal restores the prior mix. Replay with drums starts from the revealed bar, with the kit on, including the final played bar after a natural ending. The temporary mix never writes preferences.
- The existing Unit 21 tracker remains the only clock. No migration. Playback can show that a drummer tried this exercise, never whether the band played through every bar or whether the drummer caught a cue.

### Async windows and inputs

- While file, settings, MIDI or sounds load the chart stays hidden. Play and Reveal wait. Cancel or a route change disposes the engine. A late recording response cannot change the tab. An error offers no substitute playback.
- The Play action rechecks the mix synchronously. Count-in, a pending synth start or playing can be interrupted by Reveal or exit. `pauseForReveal` prevents late playing and position events from moving the revealed bar before the next start. StrictMode cleanup restores the temporary mix and unregisters the end listener.
- A natural finish leaves the score concealed. Reveal focuses Replay and brings the bar into view. The sticky bar starts measuring when mounted. Editing or playing a loop puts replay away. Replay checks the current range and ready state before seeking. Previous sessions keep their own source and id.

### Verification

The player tests use generated MIDI and fake late worker events. The browser tests probe worker mute commands, pre-Reveal frames, delayed loads, cached playback, rejection of a drum-only tab, natural end and a saved loop. The multitrack fixture lasts 19.2 seconds, so the automated split uses two short plays around a paused reveal with a lowered session threshold. Verify the full 45-second play, ten-second reveal and 45-second replay separately on a longer chart.

**Human check for Shane.** Try an unfamiliar rock chart. Can you hear a cue you missed and loop the transition without losing the spot?

## Test

### Bugs found and fixed

- Accepting a temporary mix removed the focused control. Focus now moves to Play once the mix makes it available.
- Starting Replay with drums removed that button and left keyboard focus on the document. A successful replay now focuses the sticky transport without scrolling, so Enter can cancel its count-in. A refused replay leaves focus alone.

### Verification

Both focus losses failed component tests before the fixes. Chromium also reproduced the lost focus on replay. The new browser case interrupts both the concealed count-in and the replay count-in. It waits beyond each downbeat, checks that the synth never started and verifies no whole-song session was recorded.

Removing the relevant guards made three additional tests fail. These cover a player error followed by late MIDI and readiness, a complete hidden drag followed by a late playback event, and a stale Play or Replay after the only backing is muted or a loop is selected. A second percussion part stays silent while listening and returns on Reveal.

Full check passed 8,548 tests with two skips. All 18 First listen Playwright cases passed on phone, tablet and desktop. The longer 45-second split remains for QA.
