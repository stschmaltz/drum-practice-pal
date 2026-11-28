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
