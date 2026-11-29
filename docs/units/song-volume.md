# Song volume

Shane, 2026-11-28: a slider like the metronome's for the song, loop, band and drums, starting at 100%, to practise with a YouTube video on the side. Scope and acceptance: `docs/plan.md`, "After 20: song volume". Branch `song-volume`, PR 47.

## Build

**Summary**

- A "Song volume" slider in the shared controls bar, 0 to 100% in steps of 5, beside the metronome's volume. It sets the level of every track the tab plays (and the cymbals' own channel), never the metronome's.
- It opens at 100% whenever a player opens and is stored nowhere. Until it is first moved the engine sends nothing it didn't send before.
- The bar folded while playing leaves it out, as it does the metronome's volume.

**Walk-through** (`docs/product.md`)

- Day one with a song: the slider is at 100% and the song plays as it always did. Nothing to set, no order, no chore.
- A song missing a piece: with no drum track the slider still turns the band down (it acts on every track). A song with no tab has no controls bar, so no slider; its video has its own volume.
- Offline: everything is on the device. The slider works as online.

**How the metronome is kept apart**

- alphaTab 1.9's `api.masterVolume` is the synth's global gain (`TinySoundFont.masterVolume` adds the change to every voice's `noteGainDb`), so it would turn the metronome down too. It is not used.
- The engine multiplies channel volumes: one level per channel of every track, times the song's gain, in `applyTrackVolumes` (`alphaTabEngine.ts`), and the cymbals' channel with them. The metronome's channel is only ever written by `createMetronomeTrack`.
- `applyTrackVolumes` already ran on `midiLoaded` and a microtask after `playerReady` (for the drum boost), so the level holds through a metronome sound change and a reload of the sounds.
- Mutes are alphaTab's channel mutes, a separate flag in the synth, so the two don't touch. The cymbals' channel, which has no track to mute it, is held at 0 while the drum track is muted, as before.
- The count-in's clicks play through their own `AudioContext` and follow the metronome's volume only.

**Files**

- `src/features/player/playerEngine.ts`: `setSongVolume(volume)` on `PlayerEngine`.
- `src/features/player/alphaTabEngine.ts`: the gain, and one level per channel.
- `src/features/player/playerOptions.ts`: `SONG_VOLUME_MIN` / `MAX`, `DEFAULT_SONG_VOLUME`, `clampSongVolume`, `songVolumeGain`.
- `src/features/player/PlayerService.ts`: `snapshot.songVolume`, `setSongVolume`.
- `src/features/player/PlayerControls.tsx`: the slider; the two volumes in a row of their own on a phone.
- `src/test/fakePlayerEngine.ts`: `setSongVolume`.
- Tests: `alphaTabEngine.songVolume.test.ts` (new), `PlayerService.test.ts`, `PlayerControls.test.tsx`, `playerOptions.test.ts`, `tests/e2e/player.spec.ts`, `tests/e2e/design.spec.ts`.
- Docs: `docs/plan.md`, `AGENTS.md` (Player), `docs/review-checklist.md` (one row).
- Screenshots: `docs/units/song-volume-shots/`.

**Decisions**

- Taper: the gain is the slider's value squared (`songVolumeGain`), the metronome slider's own taper, so 50% is a quarter of the amplitude and sounds about half as loud. 100% is a gain of 1.
- Icon: on a phone both volumes show only an icon. The metronome keeps its speaker; the song has the music note.
- Phone layout: three sliders don't fit one row of a 390 px phone (the minimum widths add up to 370 px in a 332 px row). The two volumes share a row under the speed, each about 130 px wide, so the open bar is four rows of controls, not three. `design.spec.ts`'s "three rows" test now says four, at every width down to 320 px, and checks the two volumes share a row at 80 px or more each. From 768 px the wrapper is `md:contents` and the sliders sit with the speed; on a laptop that is a column of three.
- Until the slider first moves (`songVolumeUsed`), tracks with no level of their own are sent nothing, so a song it is never used on plays exactly as before this change.
- The service sends the volume only when it is set. The engine keeps it across loads.
- No shortcut key, so nothing was added to the shortcut announcements.

**Copilot review, PR 47 (`alphaTabEngine.ts`): two tracks on one channel. Confirmed.**

- A channel has one volume, and two percussion tracks share channel 9. The first build wrote each track in turn, so once the slider had moved, the second track's default level (1) was written over the drum track's boost (2.5). Back at 100% the drums were at 1 with the cymbals still boosted.
- Test first: "keeps the drum boost when another track shares the drum channel" failed with the drums at 0.5 where 1.25 was expected.
- Fix: `applyTrackVolumes` works out one level per channel (defaults first, then every level asked for a track over them) and writes each channel once.
- Checklist: new row, "Set per item, kept per something items share".

**Async windows and inputs:** none added. The one wait that matters is alphaTab's own: a volume set before the synth has a MIDI is kept by the engine and sent on `midiLoaded` and after `playerReady` (tested: "set before the song has loaded").

**Self-review against `docs/review-checklist.md`**

- Asked before it can be done: kept by the engine, tested. Resumed from a snapshot: a rebuild reads the current volume, not one saved before it.
- Gates: the slider is on `canChangeOptions`, the predicate of the metronome's volume beside it. Nothing opens later and overwrites it (a loop opening sets the speed, not the volume).
- Round trips: the snapshot holds the slider's own value; only the engine gets the squared gain.
- Kept per value on a screen that outlives its item: the volume lives in the `PlayerService`, which is per song.
- What is drawn: both sliders are 44 px tall, measured on the inputs (`player.spec.ts`); the phone row is measured in `design.spec.ts`.
- Hygiene: the e2e's recorder asserts it recorded something before it says a channel was left alone.

**Known gaps**

- No test renders audio. The engine test proves which channels are written and with what; the e2e proves the real synth worker is sent those messages. That the result sounds right is the Human check.
- The cymbals follow the first track on the drum channel (`drums` in `applyTrackVolumes`), as before this change. In a file with two percussion tracks where the song's drum track is the second, the cymbals take the first one's level and mute.
- The volume is per player: back at 100% on a loop's practice screen and on the next song (Carried forward in the plan).
- e2e was run at phone and desktop only (`player.spec.ts`, `design.spec.ts`). The tablet was looked at in a screenshot, not run.
- A boost above 100% is not built. alphaTab takes it (a channel's mix volume is a plain multiplier with no upper limit, and the drum boost already uses 2.5); whether the whole band boosted clips was not checked.

**Manual verify**

1. Open a song with several tracks. "Song volume" reads 100%.
2. Play, "Show controls", drag it to 50%: the song gets quieter, the metronome doesn't, playback carries on.
3. Mute drums, move the slider, unmute: the drums come back at the slider's level.
4. Open "Metronome sounds" and pick another sound while playing: the song stays at the level set.
5. Open another song: 100% again.

**Human check:** by ear at the kit against a YouTube video, at 50% and 100%, metronome unchanged (the row in `docs/plan.md`, Open human checks).

**Verify:** `npm run check` green; `player.spec.ts` and `design.spec.ts` green at phone and desktop.

## Review

Both commits (`7f6a7cf`, the slider, merged unreviewed as PR 47; `04a95cc`, e2e, the phone row, the shared-channel fix and the docs), every line, against `docs/review-checklist.md` and alphaTab 1.9's source (`alphaTab.core.mjs`).

**Inventory**

- `alphaTabEngine.ts`: `applyTrackVolumes` (one level per channel, then the cymbals' channel), `setSongVolume`, the `songVolume` / `songVolumeUsed` state; its two listeners (`midiLoaded`, a microtask after `playerReady`) were there before.
- `PlayerService.setSongVolume`, `snapshot.songVolume`.
- `playerOptions.ts`: `clampSongVolume`, `songVolumeGain` (pure).
- `PlayerControls.tsx`: the second `VolumeSlider`, the wrapper that gives the two volumes a row on a phone.
- Tests: `alphaTabEngine.songVolume.test.ts`, the service, controls and options tests, `player.spec.ts` (the worker-message recorder), `design.spec.ts` (four rows).
- No hook, mutation, migration, script, listener, timer or DOM added.

**Walked, and found right**

- Never the metronome's channel. `freeChannel` picks above every channel with an event in the MIDI, and alphaTab's generator writes set-up events for every track's primary and secondary channel (`generate()` calls `_generateTrack` for each track, used or not), so no track's channel can be the metronome's or the cymbals'. Only `createMetronomeTrack` writes the metronome's. Tested in the engine and against the real worker in e2e.
- Live: `setChannelVolume` only; the synth sets the level on voices already sounding (`channelSetMixVolume`). No stop, play or reload (engine, service, e2e's recorded statuses).
- Kept: every write is an absolute level worked out afresh, so a new MIDI, `playerReady` (alphaTab's own reset of the drawn track comes first, ours a microtask later) and a soundfont reload each end on the right level whatever the synth kept. Set before the load, it is sent with the first MIDI.
- Mutes: alphaTab's channel mute is a separate flag; Mute drums, Drums only, Mute all and the mixer send mutes only. The cymbals' channel is held at 0 while the drum track is muted, at any slider value.
- Shared channel (Copilot, PR 47): the fix is right in either track order (defaults first, then asked-for levels). Its test fails with the rule broken (checked by breaking it).
- Until first moved, the same writes as before the change (`changeTrackVolume` was the same two `setChannelVolume` calls).
- Gate: `canChangeOptions`, the predicate of the slider beside it; off once the player has failed. Nothing opens later and sets the volume over the user's.
- Focus and fold: `useFocusKeptInBar` remembers whatever control of the bar had focus, so the slider folded away hands focus to the fold toggle like the others. A focused range slider keeps its arrow and page keys (`focusKindOf`); Space still plays.
- Drawn: name by words at every size (`max-md:sr-only`), icon `aria-hidden`, 44 px measured on the input, tokens only. `design.spec.ts` is stricter than before, not looser: four rows at most at every width down to 320 px (three was only asserted from 360 px), eleven controls, the two volumes on one row at 80 px or more each. A missing slider fails the width check, not the `toBe` of two undefineds.
- Docs say what the code does (AGENTS.md's Player line, the plan's scope, the checklist row).

**Findings**

1. _Untested branch_ (`alphaTabEngine.ts`, the default level of a drawn track; checklist: a row with no test). Every engine test drew the drum track, whose boost replaces the default, so "a drawn track keeps the file's level" could have been deleted with every test green. A drummer meets it on a song with no drum track: track 0 is drawn at the file's level (often under 16), and without the branch the first touch of the slider would make it louder than before. Added "keeps the level the file gives a drawn track that has no boost"; it fails with the branch replaced by 1. No code change.
2. _Stale comment_ (`PlayerControls.tsx`, `PercentSlider`): "pushes the volume onto a fourth row" from when three rows was the rule. Reworded.
3. _An e2e that could not see the song fail to go down_ (Copilot, PR 48, `tests/e2e/player.spec.ts`; checklist: vacuous tests). Real. At 50% the test asked only for positive levels and at 100% for levels of 1 or more, so the same levels sent at both settings passed. Confirmed by forcing the service's gain to 1: every old assertion passed. Now each channel's last level at 50% must be a quarter of its last level at 100%, over the same set of channels; with the gain forced to 1 it fails on channel 9 (2.5 where 0.625 was expected). The engine and service unit tests already held the levels; this was the e2e's own hole.

**Open issues** (in `docs/plan.md`, "After 20: song volume", Carried forward)

- Two percussion tracks: alphaTab's mute is per channel, so muting the second (mixer, Drums only) mutes the drum track too. Read from alphaTab's source (`changeTrackMute` sets the mute of the track's two channels), not reproduced: no fixture has two percussion tracks. Older than this change and larger than it.
- The cymbals follow the first track on the drum channel (Build's known gap). That is the song's drum track unless an earlier track is on channel 9 without a percussion staff.
- Sound itself is unheard, and the tablet was not run in e2e.

**For Shane:** nothing new to decide beyond the two lines already carried forward (should the level hold for the sitting; a boost above 100%).

**Shane's answers (2026-11-29):** it resets to 100% on each screen, as built, and no boost. Both lines are off the plan's Carried forward list; the scope says so.

**Verify:** `npm run check` green; `player.spec.ts` green at phone and desktop (48 passed, 6 skipped).
