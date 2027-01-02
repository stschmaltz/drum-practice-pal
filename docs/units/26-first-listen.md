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

## QA

**Pass.** Chromium at 390×844, 820×1180 and 1440×900. All 18 First listen cases and 12 extra QA runs passed. [Screenshots](26-shots/) show the song overview, concealed player and revealed bar on each device. No open QA issues.

- **First visit and concealment passed.** On a song with no links or loops, Tab, speed, BPM and count-in were visible before Play. Frame checks saw no notation before Reveal, including on a delayed load, through the ending and after cancellation. Bar hints, mixer and loop controls stayed out of the accessibility tree. Keyboard attempts and conflicting recording and loop query parameters could not open another source or the editor. A cached chart also played offline.
- **Backing and mix passed.** The synth received its drum mute before Play and started with the kit audible on replay. Drum-only and guitar-only files and a fully muted backing blocked First listen. Normal playback needed an explicit choice. Drums only and Mute all each required consent. Reveal restored each setting and kept an individually muted bass muted.
- **Reveal and timing passed.** Repeat each track of the synthetic Multi Track fixture ten times for 80 bars at 100 BPM. With the normal session threshold, play 45 seconds, Reveal, wait ten seconds, then replay for 45 seconds. Each size revealed bar 19 and stored exactly two whole-tab rows of 45 seconds apiece. Saving a loop added no time. Simulated hidden playback, interrupted count-ins and leaving during loading saved nothing. Reopening First listen started paused and concealed.

### Does it do its job?

Yes. From Songs, choose a song, First listen, Play. Reveal and Replay with drums take one tap each. A drummer can try the change by ear, hear the kit at that same bar and save the passage without finding it again in another player. Without a suitable tab the exercise needs a band. Free practice remains available without a song. The 90 seconds measure playback only. The drummer judges the cue.

**Human check for Shane.** Try an unfamiliar rock chart. Can you hear a missed cue and loop the transition without losing the spot?

## Readability

Named the kit and backing checks in `firstListen.ts`. Mix preparation now says which gate it expects. The temporary mix and replay buttons each have a named handler for the keyboard focus handoff. The sticky controls and score positioning use the same visible playback check. The natural ending still reveals the last played bar even when the cursor has already returned to bar one.

Before and after these changes, `npm run check` passed 8,548 tests with two skips and all 18 First listen browser cases passed at phone, tablet and desktop sizes.

## Review

**Inventory.** The overview and route select a keyed Jam visit. SongScreen and useSongSources choose the tab. SongPlayer gates loop links, shortcuts, drag, seek, mixer and score visibility. FirstListenControls and useFirstListen hold consent, the temporary mix, end listener, revealed bar and keyboard handoffs. useHeightOf observes the sticky transport after Reveal. PlayerService holds the paused worker gate and generated track facts. The alphaTab engine publishes those facts before transforming MIDI. The browser probe watches frames and worker commands. No new mutations, persistence, scripts or migrations.

**Gates, src/features/song/firstListen.ts:14 and src/features/player/alphaTabEngine.ts:668.** A kit containing only rests passed the track check, offering a replay with no drum notes. The gate now checks for positive-velocity notes on the selected kit independently of its mute. This keeps an explicitly muted guide available for replay. The gate and generated MIDI regressions failed before the change and passed after it. Existing checklist coverage is “Enabled when the action would refuse”.

**Behaviour and hygiene.** Reviewed the complete parent diff, including conditional controls, late worker replies through count-in, focus replacement, subscriptions, StrictMode cleanup, route hints, 1-based reveal and natural ending, and the existing whole-song clock. No outstanding code findings or aged carried items. The listening check stays open.

**Verification.** Full check passed 8,549 tests with two skips. First listen, Jam, drum mix and shortcut browser suites passed 118 cases across three sizes with 11 skips.

## Build (fixes) · Copilot #73

Both reports reproduced before the fixes. The installed alphaTab 1.9.0 generator writes volume to MIDI controller 7 and ignores the file's mute and solo flags. First listen now uses generated notes and positive file volume for both the backing and the replay kit. User-muted backing stays excluded. A muted kit with gain remains eligible because Replay explicitly unmutes it. A kit with zero file volume cannot be replayed and gets the normal tab choice. Added a checklist row covering the engine's actual gain and mute behavior.

## Review (2027-01-01)

Two defects, each reproduced by a failing test in `SongPage.test.tsx` and fixed.

- **Replay ignored the bar chosen after Reveal** (`useFirstListen.ts`, `replay`). Reveal at bar 9, tap bar 4, and the cursor and status line said bar 4 while "Replay with drums" played bar 9. After a whole pass the revealed bar is the song's last, so this was the usual way to replay an earlier change. Replay now goes by the last bar chosen (see "Build (replay with a lead-in)" below).
- **Drums came back with the drums muted by default** (`restoreMix`; `PlayerService.applyMutes`). On a tab with a second percussion track after the kit, Reveal restored the kit's mute and then that track's "on". Percussion shares one synth channel and the last mute sent wins (Accepted SV.1), so Play sounded the kit with "Mute drums" showing on. Mutes are now sent after unmutes, there and when every mute is sent for a new MIDI, so a track that is off stays off whichever it is. Muting the second track on its own, and Drums only, still behave as SV.1 says.

A third new test pins what was already right: a pass left by Cancel logs one session of its sounding time, and none of the wait before the sound began. In Chromium at all three sizes, a tab with two percussion tracks and a named section showed no notation, section or bar before Reveal through two turns of the screen and a reload, and the drum channel was muted at the first start.

## Build (replay with a lead-in)

Shane's plan replays the first change to hear what gave it away. Replay started on the change, after its cue, and left after one press.

- **Two bars early.** `replayStart` and `replayLeadIn` (`firstListen.ts`): "Starts at bar 7, two bars before bar 9" is under the button and is its description. Bar 1 is the floor.
- **The button stays.** It is off while the song plays. A pause brings it back for the same bar.
- **Which bar.** The one revealed, until the drummer taps a bar or steps to one with a key or pedal, playing or paused. Playing on, pausing, the lead-in itself and a loop's seeks don't move it. `PlayerService` emits `barSought` from `seekToBar`, and `useFirstListen` listens once revealed.
- **Time.** Only what sounds counts, lead-in included, as for any whole-song play. The tracker is untouched.

**Known.** In a song with repeats the lead-in is by bar number, from that bar's first playthrough, as every seek is. Just after a repeat it can therefore play more than two bars. "Back to start" doesn't change the bar to replay; the line under the button says which it is.

**Verified.** The First listen, Jam, drum mix and shortcut specs at three sizes. Merged with `practice-flow`, whose routines step into First listen, this spec, the mixed-routine spec and the routine component tests pass.
